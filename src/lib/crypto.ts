import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Application-level encryption for sensitive fields (IC/passport/bank/tax numbers)
 * and uploaded files. AES-256-GCM with a random 96-bit IV per value.
 * Format for strings: "v1:<iv b64>:<tag b64>:<ciphertext b64>".
 */
const VERSION = "v1";

function key(): Buffer {
  const raw = process.env.DATA_ENCRYPTION_KEY;
  if (!raw) throw new Error("DATA_ENCRYPTION_KEY is not configured");
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must decode to 32 bytes");
  return buf;
}

function hashKey(): Buffer {
  const raw = process.env.DATA_HASH_KEY;
  if (!raw) throw new Error("DATA_HASH_KEY is not configured");
  return Buffer.from(raw, "base64");
}

export function encryptString(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
}

export function decryptString(payload: string): string {
  const [version, ivB64, tagB64, ctB64] = payload.split(":");
  if (version !== VERSION || !ivB64 || !tagB64 || ctB64 === undefined) throw new Error("Unsupported ciphertext format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]).toString("utf8");
}

/** Encrypt binary content (files). Layout: [12-byte IV][16-byte tag][ciphertext]. */
export function encryptBuffer(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

export function decryptBuffer(payload: Buffer): Buffer {
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ct = payload.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

/** Deterministic keyed hash (blind index) for uniqueness checks on encrypted values. */
export function blindIndex(value: string): string {
  return createHmac("sha256", hashKey()).update(normalizeIdentifier(value)).digest("hex");
}

export function normalizeIdentifier(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

export function last4(value: string): string {
  const n = normalizeIdentifier(value);
  return n.slice(-4);
}

export function mask(last: string | null | undefined, length = 8): string {
  if (!last) return "—";
  return `${"•".repeat(Math.max(0, length - last.length))}${last}`;
}

export function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
