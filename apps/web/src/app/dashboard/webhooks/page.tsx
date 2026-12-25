import { listProjects, listWebhookDeliveries, listWebhookEndpoints } from "@ava-otp/core";
import { WebhookManager } from "@/components/webhook-manager";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Webhooks" };

export default async function WebhooksPage() {
  const user = await requireUser();
  const [endpoints, deliveries, projects] = await Promise.all([
    listWebhookEndpoints(user.id),
    listWebhookDeliveries(user.id, { limit: 30 }),
    listProjects(user.id),
  ]);
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-700">Event delivery</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Webhooks</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Receive signed HTTP callbacks for OTP delivery, verification, payments, campaigns and support events. Deliveries are
          queued with retries and signed using HMAC-SHA256.
        </p>
      </div>
      <WebhookManager
        endpoints={endpoints.map((e: any) => ({
          id: e.id,
          url: e.url,
          description: e.description,
          events: e.events,
          status: e.status,
          secret_last_four: e.secret_last_four,
          created_at: e.created_at instanceof Date ? e.created_at.toISOString() : String(e.created_at),
          last_success_at: e.last_success_at ? (e.last_success_at instanceof Date ? e.last_success_at.toISOString() : String(e.last_success_at)) : null,
        }))}
        deliveries={deliveries.map((d: any) => ({
          id: d.id,
          endpoint_id: d.endpoint_id,
          event_type: d.event_type,
          status: d.status,
          attempts: Number(d.attempts),
          response_status: d.response_status ?? null,
          last_error: d.last_error ?? null,
          created_at: d.created_at instanceof Date ? d.created_at.toISOString() : String(d.created_at),
          url: d.url,
        }))}
        projects={projects.filter((p: any) => p.status === "active").map((p: any) => ({ id: p.id, name: p.name }))}
      />
    </div>
  );
}
