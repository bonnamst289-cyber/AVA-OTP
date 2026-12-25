import { processPaymentVerification, setMockGatewayOutcome } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const invoiceId = typeof body.invoiceId === "string" ? body.invoiceId.trim() : "";
    const outcome = body.outcome;
    if (!invoiceId) throw new ApiError(400, "INVALID_INVOICE", "Missing mock invoice reference.");
    if (outcome !== "approved" && outcome !== "cancelled" && outcome !== "failed") {
      throw new ApiError(400, "INVALID_OUTCOME", "Outcome must be approved, cancelled or failed.");
    }
    await setMockGatewayOutcome(user, invoiceId, outcome);
    const verification = await processPaymentVerification({ provider: "mock", invoiceId, source: "mock" });
    const success = verification.status === "completed" || verification.status === "already_completed";
    return json({
      status: verification.status,
      message: verification.message,
      redirectTo: `/dashboard/billing?payment=${success ? "success" : verification.status === "pending" ? "pending" : "failed"}`,
    });
  } catch (error) {
    return handleError(error);
  }
}
