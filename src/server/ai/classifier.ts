import type { Classification } from "./schema";

/** Minimal context sent to the model (D-T11): no creator name/email, no max fee, no other creators. */
export interface ClassifyContext {
  inviteCode: string;
  campaign: string;
  deliverables: string;
  offeredFee: number;
  currency: string | null;
  lastSystemAsk: string;
  subject: string;
  creatorText: string;
}

export type ClassifyResult =
  | { ok: true; value: Classification; provider: string; model: string | null; attempts: number; latencyMs: number }
  | { ok: false; error: string; retryable: boolean; provider: string; model: string | null; attempts: number; latencyMs: number };

export interface Classifier {
  readonly provider: "gemini" | "mock";
  readonly model: string | null;
  classify(ctx: ClassifyContext): Promise<ClassifyResult>;
}
