import {
  assertPermission,
  assertStaff,
  listJobs,
  queueStats,
  recoverStaleJobs,
  rerunDeadJob,
  writeAudit,
} from "@ava-otp/core";
import { ApiError, assertSameOrigin, handleError, json, queryInt, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "system.view");
    const url = new URL(request.url);
    const [stats, jobs] = await Promise.all([
      queueStats(),
      listJobs({
        status: url.searchParams.get("status") || undefined,
        queue: url.searchParams.get("queue") || undefined,
        limit: queryInt(url, "limit", 50, 200),
      }),
    ]);
    return json({ stats, jobs });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    assertPermission(user, "system.manage");
    const body = await readJson(request);
    if (body.action === "recover") {
      const timeoutSeconds = Number(body.lockTimeoutSeconds ?? 300);
      const recovered = await recoverStaleJobs(Number.isFinite(timeoutSeconds) ? timeoutSeconds : 300);
      await writeAudit({ actor: user, action: "queue.recovered", entityType: "queue_jobs", metadata: { recovered } });
      return json({ ok: true, recovered });
    }
    if (body.action === "rerun") {
      const jobId = Number(body.jobId);
      if (!Number.isInteger(jobId) || jobId <= 0) throw new ApiError(400, "INVALID_JOB_ID", "Valid jobId is required.");
      const ok = await rerunDeadJob(jobId);
      if (ok) await writeAudit({ actor: user, action: "queue.rerun", entityType: "queue_job", entityId: String(jobId) });
      return json({ ok });
    }
    throw new ApiError(400, "INVALID_ACTION", "action must be 'recover' or 'rerun'.");
  } catch (error) {
    return handleError(error);
  }
}
