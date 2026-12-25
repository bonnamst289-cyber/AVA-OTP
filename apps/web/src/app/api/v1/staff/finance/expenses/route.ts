import {
  assertPermission,
  assertStaff,
  deleteExpense,
  recordExpense,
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
    const category = typeof body.category === "string" ? body.category.trim() : "";
    const amount = Number(body.amount);
    if (!category || !Number.isFinite(amount) || amount <= 0) {
      throw new ApiError(400, "INVALID_INPUT", "Category and positive amount are required.");
    }
    const expense = await recordExpense(user, {
      category,
      provider: typeof body.provider === "string" ? body.provider : null,
      amount,
      currency: typeof body.currency === "string" ? body.currency : "BDT",
      description: typeof body.description === "string" ? body.description : null,
      incurredAt: typeof body.incurredAt === "string" ? body.incurredAt : null,
    });
    return json({ expense }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "finance.manage");
    const url = new URL(request.url);
    const id = url.searchParams.get("id") || "";
    if (!id) throw new ApiError(400, "INVALID_ID", "Expense id is required.");
    await deleteExpense(user, id);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
