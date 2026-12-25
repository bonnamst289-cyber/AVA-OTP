import { listChatbotProjects, listProjects } from "@ava-otp/core";
import { ChatbotManager } from "@/components/chatbot-manager";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI Chatbot" };

export default async function ChatbotPage() {
  const user = await requireUser();
  const [bots, projects] = await Promise.all([listChatbotProjects(user.id), listProjects(user.id)]);
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-teal-700">AI Chatbot</p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Chatbots &amp; live conversations</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">Build a domain-locked AI assistant with FAQ knowledge, document ingestion, human handover, and an embeddable widget.</p>
      </div>
      <ChatbotManager
        initialChatbots={bots as any[]}
        projects={projects.map((p: any) => ({ id: p.id, name: p.name }))}
      />
    </div>
  );
}
