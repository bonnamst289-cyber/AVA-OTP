import { getProjectForUser, listProjects } from "@ava-otp/core";
import { ProjectsManager } from "@/components/projects-manager";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Projects & API Keys" };

export default async function ProjectsPage() {
  const user = await requireUser();
  const projects = await listProjects(user.id);
  const details = await Promise.all(projects.slice(0, 50).map((project) => getProjectForUser(user.id, project.id)));
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-700">Developer tools</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Projects &amp; API keys</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Group your messaging usage by application. Add domains to verify ownership, create scoped API keys, and rotate or revoke
          them at any time. Secret keys are only displayed once.
        </p>
      </div>
      <ProjectsManager initial={details} />
    </div>
  );
}
