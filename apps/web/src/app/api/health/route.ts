import { NextResponse } from "next/server";
import { dbHealth, providerRuntimeModeInfo } from "@ava-otp/core";

export const dynamic = "force-dynamic";

export async function GET() {
  let health: { ok: boolean; latencyMs: number } = { ok: false, latencyMs: 0 };
  try {
    health = await dbHealth();
  } catch {
    health = { ok: false, latencyMs: 0 };
  }

  return NextResponse.json(
    {
      ok: health.ok,
      service: "ava-otp-web",
      timestamp: new Date().toISOString(),
      environment: process.env.APP_ENV || process.env.NODE_ENV || "development",
      database: { ok: health.ok, latencyMs: health.latencyMs },
      providers: providerRuntimeModeInfo(),
    },
    { status: health.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
