import { addSuppressionNumber, listSuppressionNumbers } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    const rows = await listSuppressionNumbers(user.id);
    return json({
      entries: rows.map((r: any) => ({ id: r.id, phone: r.phone, reason: r.reason, source: r.source, createdAt: r.created_at })),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const entry = await addSuppressionNumber(user, {
      phone: String(body.phone ?? ""),
      reason: typeof body.reason === "string" ? body.reason : undefined,
      source: typeof body.source === "string" ? body.source : "manual",
    });
    return json({ entry }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
