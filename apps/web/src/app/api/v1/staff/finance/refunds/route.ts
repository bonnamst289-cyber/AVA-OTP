import {
  assertPermission,
  assertStaff,
  createRefund,
  updateRefundStatus,
} from "@ava-otp/core";
import { ApiError, assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "finance.manage");
    const body = await readJson(request);
    const paymentId = typeof body.paymentId === "string" ? body.paymentId.trim() : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const amount = Number(body.amount);
    if (!paymentId || !reason || !Number.isFinite(amount) || amount <= 0) {
      throw new ApiError(400, "INVALID_INPUT", "paymentId, positive amount, and reason are required.");
    }
    const status = body.status === "processed" ? "processed" : "pending";
    const refund = await createRefund(user, { paymentId, amount, reason, status });
    return json({ refund }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "finance.manage");
    const body = await readJson(request);
    const refundId = typeof body.refundId === "string" ? body.refundId.trim() : "";
    const status =
      body.status === "pending" || body.status === "processed" || body.status === "failed"
        ? body.status
        : null;
    if (!refundId || !status) {
      throw new ApiError(400, "INVALID_INPUT", "refundId and valid status are required.");
    }
    const refund = await updateRefundStatus(user, refundId, status, {
      providerRefundId: typeof body.providerRefundId === "string" ? body.providerRefundId : null,
      failureReason: typeof body.failureReason === "string" ? body.failureReason : null,
    });
    return json({ refund });
  } catch (error) {
    return handleError(error);
  }
}
