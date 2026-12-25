import { redirect } from "next/navigation";
import { Suspense } from "react";
import Link from "next/link";
import { isGoogleConfigured } from "@ava-otp/core";
import { LoginForm } from "@/components/login-form";
import { getSessionUser } from "@/lib/session";
import { Brand } from "@/components/site-chrome";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const user = await getSessionUser().catch(() => null);
  if (user) redirect("/dashboard");
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-ink-950 px-4 py-12">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(20,184,166,0.28),transparent_50%)]" />
      <div className="relative mb-8">
        <Brand dark />
      </div>
      <div className="relative w-full max-w-md">
        <Suspense fallback={<div className="card p-7 text-center text-sm text-slate-500">Loading sign-in…</div>}>
          <LoginForm googleEnabled={isGoogleConfigured()} />
        </Suspense>
        <p className="mt-5 text-center text-sm text-slate-400">
          <Link href="/" className="hover:text-white">← Back to website</Link>
        </p>
      </div>
    </div>
  );
}
