"use client";

import { useState } from "react";
import { FlaskConical, Send } from "lucide-react";
import { simulateReplyAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "./action-form";
import { Label, Select, Textarea } from "@/components/ui/input";

export interface SimTarget { id: string; inviteCode: string; creatorName: string; status: string }

export function SimulatorPanel({ targets, scenarios, fixedInvitationId }: { targets: SimTarget[]; scenarios: { id: string; label: string }[]; fixedInvitationId?: string }) {
  const [invitationId, setInvitationId] = useState(fixedInvitationId ?? targets[0]?.id ?? "");
  const [scenario, setScenario] = useState(scenarios[0]?.id ?? "custom");
  if (!targets.length && !fixedInvitationId) return <p className="text-sm text-muted">No invitation can receive a reply yet.</p>;
  return (
    <ActionForm action={simulateReplyAction} resetOnSuccess>
      <input type="hidden" name="invitationId" value={invitationId} />
      <input type="hidden" name="scenario" value={scenario} />
      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        {!fixedInvitationId && (
          <div>
            <Label htmlFor="sim-inv">Creator</Label>
            <Select id="sim-inv" value={invitationId} onChange={(e) => setInvitationId(e.target.value)}>
              {targets.map((t) => <option key={t.id} value={t.id}>{t.inviteCode} · {t.creatorName} ({t.status.toLowerCase().replace(/_/g, " ")})</option>)}
            </Select>
          </div>
        )}
        <div className={fixedInvitationId ? "md:col-span-2" : ""}>
          <Label>Scenario</Label>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Scenario">
            {[...scenarios, { id: "custom", label: "Write my own" }].map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={scenario === s.id} onClick={() => setScenario(s.id)}
                className={`rounded-full border px-3 py-1.5 text-xs transition-colors duration-200 ${scenario === s.id ? "border-accent/70 bg-accent/10 text-lime" : "border-line text-muted hover:text-fg"}`}>
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {scenario === "custom" && (
        <div className="mt-4">
          <Label htmlFor="sim-text">Creator&apos;s reply (any wording)</Label>
          <Textarea id="sim-text" name="text" placeholder="e.g. Happy to work on this for 12k, but can I reuse the content in ads?" maxLength={4000} required />
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <SubmitButton variant="primary" pendingLabel="Processing reply…"><Send /> Send simulated reply</SubmitButton>
        <span className="flex items-center gap-1.5 text-xs text-muted"><FlaskConical className="h-3.5 w-3.5" /> Clearly labelled simulated message · same AI + rules pipeline as live</span>
      </div>
    </ActionForm>
  );
}
