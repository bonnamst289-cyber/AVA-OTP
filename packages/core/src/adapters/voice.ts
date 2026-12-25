import { randomInt } from "node:crypto";
import { ConfigurationError } from "../env";
import { newId } from "../crypto";
import { voiceTransportMode } from "../providers";

export type VoiceCallType = "calling_otp" | "bulk_campaign" | "support";
export type VoiceCallStatus = "completed" | "initiated" | "ringing" | "failed" | "no_answer" | "busy" | "rejected" | "cancelled";

export interface VoiceCallInput {
  to: string;
  callType: VoiceCallType;
  otpCode?: string;
  script?: string;
  language?: "en" | "bn";
  audioAssetId?: string | null;
  audioUrl?: string | null;
  referenceId?: string;
}

export interface VoiceCallResult {
  provider: "mock" | "agni";
  providerCallId: string | null;
  status: VoiceCallStatus;
  billable: boolean;
  durationSeconds: number;
  errorCode?: string;
  errorMessage?: string;
  rawStatus?: string;
}

export async function initiateVoiceCall(input: VoiceCallInput): Promise<VoiceCallResult> {
  const mode = voiceTransportMode();
  if (mode === "agni") {
    // Live Agni Systems adapter is intentionally blocked: official API documentation
    // (call initiation, status, CDR, webhooks) and resale authorization are required.
    throw new ConfigurationError(
      "Agni Systems live calling is blocked. Official API documentation, credentials, CDR details and resale authorization must be verified before activation.",
    );
  }
  if (mode !== "mock") {
    throw new ConfigurationError("No authorized voice provider is configured.");
  }
  // Simulated completed call for development and automated tests only.
  // The provider field is always 'mock' so logs and billing never present it as a real call.
  const durationSeconds = input.callType === "calling_otp" ? randomInt(18, 28) : randomInt(10, 45);
  return {
    provider: "mock",
    providerCallId: `mock_call_${newId()}`,
    status: "completed",
    billable: true,
    durationSeconds,
    rawStatus: "simulated_test_completion",
  };
}

export async function fetchVoiceCallStatus(
  provider: string,
  providerCallId: string,
): Promise<{ status: VoiceCallStatus; durationSeconds: number; billable: boolean }> {
  if (provider === "mock") {
    void providerCallId;
    return { status: "completed", durationSeconds: 20, billable: true };
  }
  if (provider === "agni") {
    throw new ConfigurationError("Agni Systems call status/CDR API is not available. Live calling remains blocked.");
  }
  return { status: "failed", durationSeconds: 0, billable: false };
}
