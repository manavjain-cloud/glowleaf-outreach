/** Starts `next dev` on port 3100 with a fresh embedded database and the TEST-ONLY manager account (e2e/test-env.ts). */
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { hashPassword } from "../src/server/auth/password";
import { E2E_AUTH_SECRET, E2E_CRON_SECRET, E2E_EMAIL, E2E_PASSWORD, E2E_PORT } from "../e2e/test-env";

async function main() {
  const dir = "./.data/e2e";
  if (!process.argv.includes("--keep")) rmSync(dir, { recursive: true, force: true });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    APP_URL: `http://localhost:${E2E_PORT}`,
    AUTH_SECRET: E2E_AUTH_SECRET,
    ADMIN_EMAIL: process.env.E2E_ADMIN_EMAIL ?? E2E_EMAIL,
    ADMIN_PASSWORD_HASH: await hashPassword(E2E_PASSWORD),
    CRON_SECRET: E2E_CRON_SECRET,
    DATABASE_URL: `pglite:${dir}`,
    REQUIRE_LOGIN: process.env.E2E_REQUIRE_LOGIN ?? "true", // e2e keeps exercising the optional login
    DEMO_MODE: "true",
    LIVE_EMAIL_ENABLED: "false",
    GEMINI_API_KEY: "",
    GEMINI_MODEL: "",
    RESEND_API_KEY: "",
    RESEND_WEBHOOK_SECRET: "",
    FEE_CURRENCY: "",
  };
  const child = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["next", process.argv.includes("--prod") ? "start" : "dev", "--port", String(E2E_PORT)], { env, stdio: "inherit", shell: process.platform === "win32" });
  child.on("exit", (code) => process.exit(code ?? 0));
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => child.kill(sig));
}
main();
