import type { Db } from "./db/adapter";
import type { EnvConfig } from "./config/env";
import type { Transport } from "./email/transport";
import type { Classifier } from "./ai/classifier";

/** Everything a service needs, injected so tests can swap the clock, transports and classifiers. */
export interface Deps {
  db: Db;
  env: EnvConfig;
  now: () => Date;
  transports: { DEMO: Transport; LIVE: Transport | null };
  classifiers: { gemini: Classifier | null; mock: Classifier };
}
