import {
  EXPENSE_CATEGORY_OPTIONS,
  getFinanceSummary,
  listExpensesAdmin,
  listInvoicesAdmin,
  listRefundsAdmin,
} from "@ava-otp/core";
import { hasAnyPermission, requireStaff } from "@/lib/session";
import { StaffFinanceClient } from "@/components/staff-finance-client";

export const dynamic = "force-dynamic";

export default async function StaffFinancePage() {
  const user = await requireStaff(["finance.view"]);
  const [summary, invoices, refunds, expenses] = await Promise.all([
    getFinanceSummary(),
    listInvoicesAdmin({ limit: 50 }),
    listRefundsAdmin({ limit: 50 }),
    listExpensesAdmin({ limit: 50 }),
  ]);
  return (
    <StaffFinanceClient
      initialSummary={summary}
      initialInvoices={invoices.rows}
      initialRefunds={refunds.rows}
      initialExpenses={expenses.rows}
      expenseCategories={EXPENSE_CATEGORY_OPTIONS}
      canManage={hasAnyPermission(user, ["finance.manage"])}
    />
  );
}
