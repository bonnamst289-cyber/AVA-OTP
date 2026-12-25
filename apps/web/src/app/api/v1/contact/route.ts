import { submitContactMessage } from "@ava-otp/core";
import { assertSameOrigin, clientMeta, handleError, json, readJson } from "@/lib/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const body = await readJson(request);
    const meta = clientMeta(request);
    const result = await submitContactMessage({
      name: String(body.name ?? ""),
      email: String(body.email ?? ""),
      phone: body.phone === undefined || body.phone === null || body.phone === "" ? null : String(body.phone),
      subject: String(body.subject ?? ""),
      message: String(body.message ?? ""),
      ip: meta.ip,
    });
    return json({ ok: true, id: result.id }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
