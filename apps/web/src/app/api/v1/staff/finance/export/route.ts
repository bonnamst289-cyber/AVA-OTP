import { NextResponse } from "next/server";
import {
  assertPermission,
  assertStaff,
  exportFinanceCsv,
  type FinanceCsvReport,
} from "@ava-otp/core";
import { ApiError, handleError } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

const ALLOWED: FinanceCsvReport[] = ["payments", "refunds", "expenses", "invoices", "subscriptions", "usage"];

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "finance.view");
    const url = new URL(request.url);
    const report = url.searchParams.get("report") as FinanceCsvReport;
    if (!ALLOWED.includes(report)) {
      throw new ApiError(400, "INVALID_REPORT", `report must be one of: ${ALLOWED.join(", ")}.`);
    }
    const { filename, content } = await exportFinanceCsv(user, report, {
      from: url.searchParams.get("from") || undefined,
      to: url.searchParams.get("to") || undefined,
      status: url.searchParams.get("status") || undefined,
    });
    return new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}
