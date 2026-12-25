import { addChatbotDocument, listChatbotDocuments } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const rows = await listChatbotDocuments(user.id, id);
    return json({
      documents: rows.map((d: any) => ({
        id: d.id,
        fileName: d.file_name,
        mimeType: d.mime_type,
        sizeBytes: Number(d.size_bytes),
        characters: Number(d.characters ?? 0),
        status: d.status,
        createdAt: d.created_at,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request, 5 * 1024 * 1024);
    const data = typeof body.data === "string" ? Buffer.from(body.data, "base64") : Buffer.alloc(0);
    const document = await addChatbotDocument(user, id, {
      fileName: String(body.fileName ?? ""),
      mimeType: String(body.mimeType ?? "text/plain"),
      data,
    });
    return json({ document }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
