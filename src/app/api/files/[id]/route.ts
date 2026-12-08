import { getCurrentAuth } from "@/server/auth/current";
import { assertCanReadFile } from "@/server/services/employees";
import { readStoredFile } from "@/server/services/files";
import { audit } from "@/server/audit";
import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError } from "@/lib/errors";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Authorised, audited download of an encrypted stored file. */
export async function GET(_req: Request, { params }: RouteContext<"/api/files/[id]">) {
  const { id } = await params;
  const ctx = await getCurrentAuth();
  if (!ctx) return new Response("Unauthorised", { status: 401 });
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  try {
    await assertCanReadFile(ctx, id);
    const { meta, bytes } = await readStoredFile(id);
    await audit(db, ctx, { category: "SECURITY", action: "FILE_DOWNLOADED", entityType: "File", entityId: id, summary: `Downloaded ${meta.purpose.toLowerCase().replace(/_/g, " ")} "${meta.originalName}"` });
    const inline = meta.mimeType === "application/pdf" || meta.mimeType.startsWith("image/");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": meta.mimeType,
        "Content-Length": String(bytes.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(meta.originalName)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch (err) {
    if (err instanceof ForbiddenError) return new Response("Forbidden", { status: 403 });
    if (err instanceof NotFoundError) return new Response("Not found", { status: 404 });
    console.error("[files] download failed", (err as Error)?.message);
    return new Response("Unable to download file", { status: 500 });
  }
}
