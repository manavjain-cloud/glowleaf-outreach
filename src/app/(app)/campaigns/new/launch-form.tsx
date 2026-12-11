"use client";

import { useState } from "react";
import { Rocket } from "lucide-react";
import { launchCampaignAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { Input, Label } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface Readiness {
  ok: boolean;
  reasons: string[];
}

export function LaunchForm({ uploadId, invitationCount, demo, live, envDemo }: { uploadId: string; invitationCount: number; demo: Readiness; live: Readiness; envDemo: boolean }) {
  // A live server defaults to Live (still guarded by the typed "SEND n" confirmation).
  const [mode, setMode] = useState<"DEMO" | "LIVE">(envDemo ? "DEMO" : "LIVE");
  const ready = mode === "DEMO" ? demo : live;
  return (
    <ActionForm action={launchCampaignAction}>
      <input type="hidden" name="uploadId" value={uploadId} />
      <input type="hidden" name="mode" value={mode} />
      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Sending mode">
        {(["DEMO", "LIVE"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => setMode(m)}
            className={cn("rounded-2xl border p-4 text-left transition-all duration-200", mode === m ? "border-accent/70 bg-accent/[0.07]" : "border-line hover:border-line-strong")}
          >
            <div className="gl-label text-fg">{m === "DEMO" ? "Demo mode" : "Live mode"}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              {m === "DEMO"
                ? "No real email. Invitations go to a simulated inbox; you trigger creator replies from the campaign page. Same rules engine."
                : envDemo
                  ? "Locked: the server runs with DEMO_MODE=true."
                  : "Sends real emails through Resend and processes real replies with Gemini."}
            </p>
          </button>
        ))}
      </div>
      {!ready.ok && (
        <ul className="mt-4 space-y-1.5 rounded-xl border border-amber/40 bg-amber/5 p-4 text-sm text-amber">
          {ready.reasons.map((r) => <li key={r}>• {r}</li>)}
        </ul>
      )}
      {mode === "LIVE" && live.ok && (
        <div className="mt-4 max-w-sm">
          <Label htmlFor="confirmation">Type SEND {invitationCount} to confirm real emails</Label>
          <Input id="confirmation" name="confirmation" autoComplete="off" placeholder={`SEND ${invitationCount}`} />
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <SubmitButton variant="primary" size="lg" disabled={!ready.ok} pendingLabel="Launching…">
          <Rocket /> Launch {mode === "DEMO" ? "demo" : "live"} campaign
        </SubmitButton>
        <span className="text-xs text-muted">{invitationCount} invitation(s) will be created, each offered exactly its standard fee.</span>
      </div>
    </ActionForm>
  );
}
