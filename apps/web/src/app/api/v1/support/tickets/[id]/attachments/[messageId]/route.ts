import { getSupportAttachment } from "@ava-otp/core";
import { ApiError, handleError } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string; messageId: string }> }) {
  try {
    const user = await requireApiUser();
    const { id, messageId } = await ctx.params;
    const numeric = Number.parseInt(messageId, 10);
    if (!Number.isFinite(numeric) || numeric <= 0) throw new ApiError(400, "INVALID_MESSAGE", "Invalid attachment reference.");
    const file = await getSupportAttachment(user, id, numeric);
    const safeName = file.fileName.replace(/[^A-Za-z0-9._ -]/g, "_").slice(0, 150) || "attachment";
    return new Response(new Uint8Array(file.data), {
      status: 200,
      headers: {
        "Content-Type": /^[\w.+-]+\/[\w.+-]+$/.test(file.mimeType) ? file.mimeType : "application/octet-stream",
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Content-Length": String(file.data.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
