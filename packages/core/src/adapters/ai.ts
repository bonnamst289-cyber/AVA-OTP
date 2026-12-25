import { ConfigurationError } from "../env";
import { getProviderDefinition, getProviderRuntimeConfig, missingRequiredFields, resolveActiveAiProvider } from "../providers";

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface AiCompletionInput {
  messages: AiMessage[];
  preferredProvider?: string;
  maxOutputTokens?: number;
  temperature?: number;
}

export interface AiCompletionResult {
  provider: string;
  model: string;
  content: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
}

export class AiProviderError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AiProviderError";
    this.code = code;
  }
}

function estimateTokens(text: string): number {
  // Rough token estimate used only by the deterministic test provider.
  return Math.max(1, Math.ceil(text.length / 4));
}

function mockCompletion(messages: AiMessage[], maxTokens: number): AiCompletionResult {
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const hasBangla = /[\u0980-\u09FF]/.test(lastUser);
  const snippet = lastUser.replace(/\s+/g, " ").trim().slice(0, 180);
  const content = hasBangla
    ? `[পরীক্ষামূলক AI উত্তর] এটি AVA OTP-এর ডেভেলপমেন্ট মক প্রকল্প। বাস্তব উত্তর পেতে সুপার অ্যাডমিনকে একটি বৈধ AI প্রোভাইডার কনফিগার করতে হবে। আপনি লিখেছেন: "${snippet}"`
    : `[Test AI response] This is AVA OTP's deterministic development mock provider. Configure a real AI provider with valid credentials for production answers. You wrote: "${snippet}"`;
  const promptTokens = Math.min(8000, messages.reduce((sum, m) => sum + estimateTokens(m.content), 0));
  const completionTokens = Math.min(maxTokens, estimateTokens(content));
  return {
    provider: "mock",
    model: "mock-ai",
    content,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    costUsd: 0,
  };
}

function safeProviderError(provider: string, status: number, bodyText: string): AiProviderError {
  let detail = bodyText.slice(0, 300);
  try {
    const parsed = JSON.parse(bodyText) as any;
    detail = String(parsed?.error?.message ?? parsed?.message ?? detail).slice(0, 300);
  } catch {
    // keep snippet
  }
  detail = detail.replace(/(key|token|secret)\s*[=:]\s*\S+/gi, "$1=[redacted]");
  return new AiProviderError("AI_PROVIDER_ERROR", `${provider} request failed (HTTP ${status}): ${detail}`);
}

function computeCost(config: Record<string, any>, promptTokens: number, completionTokens: number): number {
  const input = Number(config.inputCostPer1M || 0);
  const output = Number(config.outputCostPer1M || 0);
  return Math.round(((promptTokens / 1_000_000) * input + (completionTokens / 1_000_000) * output) * 1_000_000) / 1_000_000;
}

async function openAiCompletion(messages: AiMessage[], config: Record<string, any>, maxTokens: number, temperature: number): Promise<AiCompletionResult> {
  const base = String(config.baseUrl).replace(/\/+$/, "");
  let response: Response;
  try {
    response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        max_tokens: maxTokens,
        temperature,
      }),
      signal: AbortSignal.timeout(Number(config.timeoutMs) || 30_000),
    });
  } catch (error) {
    throw new AiProviderError("AI_PROVIDER_UNREACHABLE", `OpenAI-compatible request failed: ${error instanceof Error ? error.message : "network error"}`);
  }
  const bodyText = await response.text();
  if (!response.ok) throw safeProviderError("openai", response.status, bodyText);
  let data: any;
  try {
    data = JSON.parse(bodyText);
  } catch {
    throw new AiProviderError("AI_PROVIDER_BAD_RESPONSE", "OpenAI-compatible provider returned an unreadable response.");
  }
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new AiProviderError("AI_PROVIDER_BAD_RESPONSE", "OpenAI-compatible provider returned an empty response.");
  const promptTokens = Number(data?.usage?.prompt_tokens ?? 0);
  const completionTokens = Number(data?.usage?.completion_tokens ?? 0);
  return {
    provider: "openai",
    model: String(data?.model || config.model),
    content: content.trim(),
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    costUsd: computeCost(config, promptTokens, completionTokens),
  };
}

async function geminiCompletion(messages: AiMessage[], config: Record<string, any>, maxTokens: number, temperature: number): Promise<AiCompletionResult> {
  const base = String(config.baseUrl).replace(/\/+$/, "");
  const systemText = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
  const body: Record<string, unknown> = {
    contents,
    generationConfig: { maxOutputTokens: maxTokens, temperature },
  };
  if (systemText) body.system_instruction = { parts: [{ text: systemText }] };
  let response: Response;
  try {
    response = await fetch(`${base}/models/${encodeURIComponent(String(config.model))}:generateContent?key=${encodeURIComponent(String(config.apiKey))}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(Number(config.timeoutMs) || 30_000),
    });
  } catch (error) {
    throw new AiProviderError("AI_PROVIDER_UNREACHABLE", `Gemini request failed: ${error instanceof Error ? error.message : "network error"}`);
  }
  const bodyText = await response.text();
  if (!response.ok) throw safeProviderError("gemini", response.status, bodyText);
  let data: any;
  try {
    data = JSON.parse(bodyText);
  } catch {
    throw new AiProviderError("AI_PROVIDER_BAD_RESPONSE", "Gemini returned an unreadable response.");
  }
  const parts = data?.candidates?.[0]?.content?.parts;
  const content = Array.isArray(parts) ? parts.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("").trim() : "";
  if (!content) throw new AiProviderError("AI_PROVIDER_BAD_RESPONSE", "Gemini returned an empty response.");
  const promptTokens = Number(data?.usageMetadata?.promptTokenCount ?? 0);
  const completionTokens = Number(data?.usageMetadata?.candidatesTokenCount ?? 0);
  return {
    provider: "gemini",
    model: String(config.model),
    content,
    promptTokens,
    completionTokens,
    totalTokens: Number(data?.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens),
    costUsd: computeCost(config, promptTokens, completionTokens),
  };
}

async function anthropicCompletion(messages: AiMessage[], config: Record<string, any>, maxTokens: number, temperature: number): Promise<AiCompletionResult> {
  const base = String(config.baseUrl).replace(/\/+$/, "");
  const systemText = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const chatMessages = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content }));
  const body: Record<string, unknown> = {
    model: config.model,
    max_tokens: maxTokens,
    temperature,
    messages: chatMessages,
  };
  if (systemText) body.system = systemText;
  let response: Response;
  try {
    response = await fetch(`${base}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-api-key": String(config.apiKey),
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(Number(config.timeoutMs) || 30_000),
    });
  } catch (error) {
    throw new AiProviderError("AI_PROVIDER_UNREACHABLE", `Anthropic request failed: ${error instanceof Error ? error.message : "network error"}`);
  }
  const bodyText = await response.text();
  if (!response.ok) throw safeProviderError("anthropic", response.status, bodyText);
  let data: any;
  try {
    data = JSON.parse(bodyText);
  } catch {
    throw new AiProviderError("AI_PROVIDER_BAD_RESPONSE", "Anthropic returned an unreadable response.");
  }
  const content = Array.isArray(data?.content)
    ? data.content
        .filter((block: any) => block?.type === "text" && typeof block.text === "string")
        .map((block: any) => block.text)
        .join("")
        .trim()
    : "";
  if (!content) throw new AiProviderError("AI_PROVIDER_BAD_RESPONSE", "Anthropic returned an empty response.");
  const promptTokens = Number(data?.usage?.input_tokens ?? 0);
  const completionTokens = Number(data?.usage?.output_tokens ?? 0);
  return {
    provider: "anthropic",
    model: String(data?.model || config.model),
    content,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    costUsd: computeCost(config, promptTokens, completionTokens),
  };
}

export async function completeChat(input: AiCompletionInput): Promise<AiCompletionResult> {
  const providerKey = await resolveActiveAiProvider(input.preferredProvider);
  const messages = input.messages.filter((m) => m.content && m.content.trim().length > 0);
  if (messages.length === 0) throw new AiProviderError("AI_INVALID_INPUT", "At least one message is required.");

  if (providerKey === "mock_ai" || providerKey === "mock") {
    return mockCompletion(messages, Math.min(input.maxOutputTokens ?? 400, 800));
  }

  const def = getProviderDefinition(providerKey);
  const config = await getProviderRuntimeConfig(providerKey);
  const missing = missingRequiredFields(def, config);
  if (missing.length > 0) throw new ConfigurationError(`${def.name} is not configured. Missing: ${missing.join(", ")}`);

  const configMax = Math.max(64, Number(config.maxOutputTokens) || 600);
  const maxTokens = Math.max(32, Math.min(configMax, input.maxOutputTokens ?? configMax));
  const temperature = Math.min(1, Math.max(0, input.temperature ?? 0.3));

  if (providerKey === "openai") return openAiCompletion(messages, config, maxTokens, temperature);
  if (providerKey === "gemini") return geminiCompletion(messages, config, maxTokens, temperature);
  if (providerKey === "anthropic") return anthropicCompletion(messages, config, maxTokens, temperature);
  throw new ConfigurationError(`Unsupported AI provider: ${providerKey}`);
}
