import { listProjects, listSupportTickets } from "@ava-otp/core";
import { SupportCenter } from "@/components/support-center";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Support" };

export default async function SupportPage() {
  const user = await requireUser();
  const [tickets, projects] = await Promise.all([
    listSupportTickets(user, { limit: 50 }),
    listProjects(user.id),
  ]);
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-700">Help center</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Support tickets</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Report delivery issues, billing questions or technical problems. Tickets are triaged automatically and reviewed by our support team.
        </p>
      </div>
      <SupportCenter
        initialTickets={tickets.rows.map((t: any) => ({
          id: t.id,
          ticketNumber: t.ticketNumber,
          subject: t.subject,
          category: t.category,
          priority: t.priority,
          status: t.status,
          createdAt: t.createdAt instanceof Date ? t.createdAt.toISOString() : String(t.createdAt),
          updatedAt: t.updatedAt instanceof Date ? t.updatedAt.toISOString() : String(t.updatedAt),
          messageCount: t.messageCount,
        }))}
        projects={projects.filter((p: any) => p.status === "active").map((p: any) => ({ id: p.id, name: p.name }))}
      />
    </div>
  );
}
