import type { NextConfig } from "next";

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

export default nextConfig;
