import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import { withWorkflow } from "workflow/next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  // This is an operational, database-driven app: every page is rendered per request.
  // Cache Components is intentionally left off (see DECISIONS.md D-T1).
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite", "exceljs", "pg"],
  // The template download route reads the supplied sample workbook at runtime.
  outputFileTracingIncludes: { "/api/template": ["./fixtures/Glowleaf_Input_Template.xlsx"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

// The Workflow plugin rewrites its generated routes continuously under `next dev` (endless reloads), and the
// timer only runs on Vercel, so it is applied to builds only.
export default async function config(phase: string, context: { defaultConfig: NextConfig }) {
  if (phase === PHASE_DEVELOPMENT_SERVER) return nextConfig;
  return withWorkflow(nextConfig)(phase, context);
}
