import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { NextResponse } from "next/server";
import {
  getSessionCookieName,
  getSessionTtlDays,
  isStaffRole,
  resolveSession,
  type SessionUser,
} from "@ava-otp/core";

import { ApiError } from "@/lib/http";

export type WebUser = SessionUser & { sessionId: string };

export async function requireApiUser(): Promise<WebUser> {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "AUTHENTICATION_REQUIRED", "Sign in to continue.");
  return user;
}

export const getSessionUser = cache(async (): Promise<WebUser | null> => {
  const store = await cookies();
  const token = store.get(getSessionCookieName())?.value;
  if (!token) return null;
  try {
    return await resolveSession(token);
  } catch (error) {
    console.error("[session] resolve failed:", error instanceof Error ? error.message : error);
    return null;
  }
});

export async function getSessionToken(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(getSessionCookieName())?.value;
}

export async function requireUser(): Promise<WebUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export function hasAnyPermission(user: Pick<SessionUser, "permissions">, permissions: string[]): boolean {
  return permissions.some((permission) => user.permissions.includes(permission) || user.permissions.includes("*"));
}

export async function requireStaff(permissions: string[] = []): Promise<WebUser> {
  const user = await requireUser();
  if (!isStaffRole(user.roleId)) redirect("/dashboard");
  if (permissions.length > 0 && !hasAnyPermission(user, permissions)) redirect("/staff?denied=1");
  return user;
}

export function sessionCookieOptions(expiresAt?: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt ?? new Date(Date.now() + getSessionTtlDays() * 86400_000),
  };
}

export function withSessionCookie(response: NextResponse, token: string, expiresAt: Date): NextResponse {
  response.cookies.set(getSessionCookieName(), token, sessionCookieOptions(expiresAt));
  return response;
}

export function clearSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(getSessionCookieName(), "", { ...sessionCookieOptions(new Date(0)), expires: new Date(0), maxAge: 0 });
  return response;
}

export function isStaffUser(user: Pick<SessionUser, "roleId">): boolean {
  return isStaffRole(user.roleId);
}
