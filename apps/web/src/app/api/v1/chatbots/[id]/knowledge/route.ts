import { addChatbotKnowledge, listChatbotKnowledge } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    return json({ entries: await listChatbotKnowledge(user.id, id) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const body = await readJson(request);
    const entry = await addChatbotKnowledge(user, id, {
      question: String(body.question ?? ""),
      answer: String(body.answer ?? ""),
      language: body.language as string | undefined,
      status: body.status as string | undefined,
      sortOrder: body.sortOrder === undefined ? undefined : Number(body.sortOrder),
    });
    return json({ entry }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
