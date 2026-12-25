import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <p className="text-6xl font-black text-teal-700">404</p>
      <h1 className="mt-3 text-2xl font-bold text-slate-900">Page not found</h1>
      <p className="mt-2 max-w-md text-sm text-slate-600">The page you are looking for does not exist or may have moved.</p>
      <div className="mt-6 flex gap-3">
        <Link href="/" className="btn-primary">Back to home</Link>
        <Link href="/dashboard" className="btn-ghost">Dashboard</Link>
      </div>
    </div>
  );
}
