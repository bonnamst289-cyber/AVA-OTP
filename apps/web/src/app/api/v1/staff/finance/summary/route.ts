import {
  assertPermission,
  assertStaff,
  getFinanceSummary,
  listExpensesAdmin,
  listInvoicesAdmin,
  listRefundsAdmin,
  EXPENSE_CATEGORY_OPTIONS,
} from "@ava-otp/core";
import { handleError, json } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "finance.view");
    const url = new URL(request.url);
    const from = url.searchParams.get("from") || undefined;
    const to = url.searchParams.get("to") || undefined;
    const [summary, invoices, refunds, expenses] = await Promise.all([
      getFinanceSummary({ from, to }),
      listInvoicesAdmin({ limit: 50 }),
      listRefundsAdmin({ limit: 50 }),
      listExpensesAdmin({ from, to, limit: 50 }),
    ]);
    return json({ summary, invoices, refunds, expenses, expenseCategories: EXPENSE_CATEGORY_OPTIONS });
  } catch (error) {
    return handleError(error);
  }
}
