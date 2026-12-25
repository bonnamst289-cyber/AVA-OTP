import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  exchangeGoogleCode,
  isGoogleConfigured,
  isStaffRole,
  loginWithGoogleProfile,
  safeEqualString,
} from "@ava-otp/core";
import { appOrigin, clientMeta } from "@/lib/http";
import { sessionCookieOptions, withSessionCookie } from "@/lib/session";

function loginError(request: Request, code: string): NextResponse {
  const response = NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(code)}`, appOrigin(request)));
  response.cookies.set("ava_oauth_state", "", { ...sessionCookieOptions(new Date(0)), maxAge: 0 });
  return response;
}

export async function GET(request: Request) {
  try {
    if (!isGoogleConfigured()) return loginError(request, "google_unconfigured");
    const url = new URL(request.url);
    const error = url.searchParams.get("error");
    if (error) return loginError(request, "google_denied");
    const code = url.searchParams.get("code") ?? "";
    const state = url.searchParams.get("state") ?? "";
    const expected = (await cookies()).get("ava_oauth_state")?.value ?? "";
    if (!code || !state || !expected || !safeEqualString(state, expected)) {
      return loginError(request, "oauth_state");
    }
    const profile = await exchangeGoogleCode(code);
    const result = await loginWithGoogleProfile(profile, clientMeta(request));
    const destination = isStaffRole(result.user.roleId) ? "/staff" : "/dashboard";
    const response = NextResponse.redirect(new URL(destination, appOrigin(request)));
    response.cookies.set("ava_oauth_state", "", { ...sessionCookieOptions(new Date(0)), maxAge: 0 });
    return withSessionCookie(response, result.token, result.expiresAt);
  } catch (err) {
    console.error("[auth] google callback failed:", err instanceof Error ? err.message : err);
    return loginError(request, "google_failed");
  }
}
