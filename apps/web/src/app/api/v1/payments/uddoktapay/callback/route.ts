import { NextResponse } from "next/server";
import { processPaymentVerification } from "@ava-otp/core";
import { appOrigin } from "@/lib/http";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const invoiceId = url.searchParams.get("invoice_id") ?? url.searchParams.get("invoiceId") ?? "";
  if (!invoiceId) return NextResponse.redirect(new URL("/dashboard/billing?payment=failed", appOrigin(request)));
  try {
    const verification = await processPaymentVerification({ provider: "uddoktapay", invoiceId, source: "callback" });
    const success = verification.status === "completed" || verification.status === "already_completed";
    return NextResponse.redirect(new URL(`/dashboard/billing?payment=${success ? "success" : verification.status === "pending" ? "pending" : "failed"}`, appOrigin(request)));
  } catch (error) {
    console.error("[payments] uddoktapay callback verification failed:", error instanceof Error ? error.message : error);
    return NextResponse.redirect(new URL("/dashboard/billing?payment=verification_failed", appOrigin(request)));
  }
}
