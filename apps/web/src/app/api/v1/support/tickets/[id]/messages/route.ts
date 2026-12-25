import { addSupportMessage } from "@ava-otp/core";
import { decodeAttachment } from "@/lib/upload";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const text = typeof body.body === "string" ? body.body : "";
    const attachment = decodeAttachment(body.attachment, 2 * 1024 * 1024);
    if (!text.trim() && !attachment) return json({ error: { code: "EMPTY_MESSAGE", message: "Write a message or attach a file." } }, { status: 400 });
    const result = await addSupportMessage(user, id, {
      body: text,
      internal: Boolean(body.internal),
      attachment,
    });
    return json(result, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
