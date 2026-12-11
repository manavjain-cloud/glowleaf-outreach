import "server-only";
import { getDb } from "./db";
import { gmailConfigured, readEnv } from "./config/env";
import { GmailTransport, ResendTransport, SimulatedTransport } from "./email/transport";
import { GeminiClassifier } from "./ai/gemini";
import { MockClassifier } from "./ai/mock";
import type { Deps } from "./deps-types";

export type { Deps };

const g = globalThis as unknown as { __glowleafDeps?: Promise<Deps> };

export function getDeps(): Promise<Deps> {
  if (!g.__glowleafDeps) {
    g.__glowleafDeps = (async () => {
      const env = readEnv();
      return {
        db: await getDb(),
        env,
        now: () => new Date(),
        transports: {
          DEMO: new SimulatedTransport(),
          LIVE: gmailConfigured(env) ? new GmailTransport(env.gmailUser!, env.gmailAppPassword!) : env.resendApiKey ? new ResendTransport(env.resendApiKey) : null,
        },
        classifiers: {
          gemini: env.geminiApiKey && env.geminiModel ? new GeminiClassifier(env.geminiApiKey, env.geminiModel) : null,
          mock: new MockClassifier(),
        },
      } satisfies Deps;
    })().catch((e) => {
      g.__glowleafDeps = undefined;
      throw e;
    });
  }
  return g.__glowleafDeps;
}
