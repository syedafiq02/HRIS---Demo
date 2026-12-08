import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { db, onWorkers, type DbOrTx } from "@/lib/db";
import { decryptBuffer, encryptBuffer, sha256 } from "@/lib/crypto";
import { DomainError, NotFoundError } from "@/lib/errors";

/**
 * Secure file storage: content is validated by magic bytes (not just the client-declared
 * MIME type), size-limited, encrypted with AES-256-GCM and stored under a random key outside
 * the web root. Files are only ever served through authorised route handlers.
 */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const SIGNATURES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: "application/pdf", ext: "pdf", test: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  { mime: "image/png", ext: "png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/webp", ext: "webp", test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  // DOCX/XLSX are ZIP containers
  { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx", test: (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04 },
];

export function detectFileType(buf: Buffer, declaredName: string) {
  const sig = SIGNATURES.find((s) => s.test(buf));
  if (!sig) return null;
  // Disambiguate ZIP-based formats by extension; only DOCX is accepted.
  if (sig.ext === "docx" && !declaredName.toLowerCase().endsWith(".docx")) return null;
  return sig;
}

function storageRoot() {
  return path.resolve(/*turbopackIgnore: true*/ process.env.FILE_STORAGE_DIR ?? "./storage/uploads");
}

/** Minimal shape of the R2 bucket binding (see wrangler.jsonc, binding "FILES"). */
interface R2Bucket {
  put(key: string, value: Uint8Array): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
}

/**
 * Where encrypted blobs live: a Cloudflare R2 bucket on Workers (no persistent disk),
 * otherwise FILE_STORAGE_DIR on the local file system. Keys are the same in both.
 */
const blobStore = {
  bucket(): R2Bucket {
    const bucket = (getCloudflareContext().env as { FILES?: R2Bucket }).FILES;
    if (!bucket) throw new Error("R2 bucket binding FILES is not configured (wrangler.jsonc).");
    return bucket;
  },
  async put(key: string, bytes: Buffer) {
    if (onWorkers) return void (await this.bucket().put(key, bytes));
    const full = path.join(storageRoot(), key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, bytes, { mode: 0o600 });
  },
  async get(key: string): Promise<Buffer> {
    if (onWorkers) {
      const obj = await this.bucket().get(key);
      if (!obj) throw new NotFoundError("File");
      return Buffer.from(await obj.arrayBuffer());
    }
    const full = path.join(storageRoot(), key);
    if (!full.startsWith(storageRoot())) throw new NotFoundError("File");
    return readFile(full);
  },
};

export function sanitizeFileName(name: string) {
  const base = path.basename(name).replace(/[^\w.\- ()]/g, "_").slice(0, 120);
  return base || "file";
}

export type StoredFile = { id: string; originalName: string; mimeType: string; sizeBytes: number };

export async function storeFile(
  file: { name: string; bytes: Buffer },
  meta: { purpose: string; ownerEmployeeId?: string | null; uploadedById?: string | null; allowedMimes?: string[] },
  client: DbOrTx = db,
): Promise<StoredFile> {
  if (file.bytes.length === 0) throw new DomainError("The uploaded file is empty.");
  if (file.bytes.length > MAX_FILE_BYTES) throw new DomainError("Files must be 10 MB or smaller.");
  const type = detectFileType(file.bytes, file.name);
  if (!type) throw new DomainError("Unsupported file type. Upload a PDF, PNG, JPG, WEBP or DOCX file.");
  if (meta.allowedMimes && !meta.allowedMimes.includes(type.mime)) throw new DomainError("This file type is not allowed here.");

  const now = new Date();
  const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}.bin`;
  await blobStore.put(key, encryptBuffer(file.bytes));

  const rec = await client.fileMetadata.create({
    data: {
      storageKey: key,
      originalName: sanitizeFileName(file.name),
      mimeType: type.mime,
      sizeBytes: file.bytes.length,
      sha256: sha256(file.bytes),
      encrypted: true,
      purpose: meta.purpose,
      ownerEmployeeId: meta.ownerEmployeeId ?? null,
      uploadedById: meta.uploadedById ?? null,
    },
  });
  return { id: rec.id, originalName: rec.originalName, mimeType: rec.mimeType, sizeBytes: rec.sizeBytes };
}

export async function readStoredFile(fileId: string) {
  const rec = await db.fileMetadata.findFirst({ where: { id: fileId, deletedAt: null } });
  if (!rec) throw new NotFoundError("File");
  const raw = await blobStore.get(rec.storageKey);
  const bytes = rec.encrypted ? decryptBuffer(raw) : raw;
  return { meta: rec, bytes };
}

/** Convert a browser File (from FormData) into our upload shape. */
export async function fromFormFile(f: unknown): Promise<{ name: string; bytes: Buffer } | null> {
  if (!f || typeof f !== "object" || !("arrayBuffer" in f) || !("name" in f)) return null;
  const file = f as File;
  if (file.size === 0) return null;
  if (file.size > MAX_FILE_BYTES) throw new DomainError("Files must be 10 MB or smaller.");
  return { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) };
}
