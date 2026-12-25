import { NextResponse } from "next/server";
import { buildGoogleAuthUrl, generateToken, isGoogleConfigured } from "@ava-otp/core";
import { appOrigin } from "@/lib/http";
import { sessionCookieOptions } from "@/lib/session";

export async function GET(request: Request) {
  if (!isGoogleConfigured()) {
    return NextResponse.redirect(new URL("/login?error=google_unconfigured", appOrigin(request)));
  }
  const state = generateToken(24);
  const url = buildGoogleAuthUrl(state);
  const response = NextResponse.redirect(url);
  response.cookies.set("ava_oauth_state", state, { ...sessionCookieOptions(new Date(Date.now() + 600_000)), maxAge: 600 });
  return response;
}
