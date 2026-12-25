import { createWebhookEndpoint, listWebhookDeliveries, listWebhookEndpoints } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    const [endpoints, deliveries] = await Promise.all([
      listWebhookEndpoints(user.id),
      listWebhookDeliveries(user.id, { limit: 50 }),
    ]);
    return json({ endpoints, deliveries });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const url = typeof body.url === "string" ? body.url : "";
    if (!url.trim()) throw new ApiError(400, "INVALID_URL", "Webhook URL is required.");
    if (!Array.isArray(body.events)) throw new ApiError(400, "INVALID_EVENTS", "Choose at least one event.");
    const result = await createWebhookEndpoint(user, {
      url,
      description: typeof body.description === "string" ? body.description : null,
      events: body.events,
      projectId: typeof body.projectId === "string" && body.projectId ? body.projectId : null,
    });
    return json(result, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}
