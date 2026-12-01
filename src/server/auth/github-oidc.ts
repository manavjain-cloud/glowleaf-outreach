/**
 * Verifies a GitHub Actions OIDC token so the scheduled workflow can call /api/jobs/tick without any
 * stored secret. Accepted only when issued by GitHub for TICK_GITHUB_REPO (default the project repo) on
 * the main branch, with audience "glowleaf-tick".
 */
import { createRemoteJWKSet, jwtVerify } from "jose";

const ISSUER = "https://token.actions.githubusercontent.com";
const jwks = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks`));

export async function verifyGithubTickToken(token: string): Promise<boolean> {
  const repo = (process.env.TICK_GITHUB_REPO ?? "manavjain-cloud/glowleaf-outreach").toLowerCase();
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: ISSUER, audience: "glowleaf-tick" });
    return String(payload.repository ?? "").toLowerCase() === repo && payload.ref === "refs/heads/main";
  } catch {
    return false;
  }
}
