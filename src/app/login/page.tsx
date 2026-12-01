import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import { authMode } from "@/server/auth/mode";
import { getGoogleUser } from "@/server/auth/neon";
import { GoogleSignIn } from "./google-sign-in";
import { Prism } from "@/components/app/prism-hero";
import { Wordmark } from "@/components/app/logo";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const mode = authMode();
  if (mode === "none" || (await getSession())) redirect("/");
  const deniedEmail = mode === "google" ? (await getGoogleUser())?.email ?? null : null;
  return (
    <div className="relative min-h-dvh overflow-hidden">
      {/* massive background typography */}
      <div className="pointer-events-none absolute inset-0 flex select-none items-center justify-center" aria-hidden>
        <span className="gl-display whitespace-nowrap text-[26vw] text-white/[0.035] lg:text-[19vw]">Glowleaf</span>
      </div>
      <div className="pointer-events-none absolute -left-40 top-1/3 h-[480px] w-[480px] rounded-full bg-leaf/25 blur-[140px]" aria-hidden />
      <header className="relative z-10 flex items-center justify-between px-4 py-5 sm:px-8">
        <Wordmark />
        <span className="flex items-center gap-2 rounded-full border border-line px-3 py-1.5">
          <span className="h-2 w-2 animate-pulse-dot rounded-full bg-accent" />
          <span className="text-[10px] font-bold uppercase tracking-[0.2em]">Manager access</span>
        </span>
      </header>
      <div className="relative z-10 mx-auto grid min-h-[calc(100dvh-80px)] max-w-[1400px] items-center gap-10 px-4 pb-12 sm:px-8 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="gl-label text-accent">Glowleaf · Creator partnerships</div>
          <h1 className="gl-display mt-4 text-[13vw] sm:text-7xl lg:text-[86px]">
            Close creator<br />deals in a day.
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
            Upload one workbook. The agent invites every creator, negotiates within the fees you approved, escalates what only you can decide and reports back once.
          </p>
          <div className="mt-10 max-w-md">
            {mode === "google" ? <GoogleSignIn deniedEmail={deniedEmail} /> : <LoginForm />}
          </div>
        </div>
        <div className="hidden h-[70vh] items-center justify-center lg:flex">
          <Prism />
        </div>
      </div>
    </div>
  );
}
