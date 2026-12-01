"use client";

import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Gavel, Loader2 } from "lucide-react";
import { managerDecisionAction, type ActionState } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { FieldHint, Input, Label, Select, Textarea } from "@/components/ui/input";

const DECISIONS = {
  APPROVE_TERMS: "Approve the requested term (exact terms below)",
  REJECT_TERMS: "Reject the term — proceed without it",
  ALTERNATIVE: "Offer an alternative (exact terms below)",
  DECLINE_COLLABORATION: "Decline the whole collaboration",
} as const;

export function DecisionForm({ escalationId, maxFee, standardFee, suggestedFee, currency }: { escalationId: string; maxFee: number; standardFee: number; suggestedFee: number; currency: string | null }) {
  const schema = z
    .object({
      decision: z.enum(["APPROVE_TERMS", "REJECT_TERMS", "ALTERNATIVE", "DECLINE_COLLABORATION"]),
      fee: z.string(),
      terms: z.string().max(2000),
      notes: z.string().max(4000),
    })
    .superRefine((v, ctx) => {
      if (v.decision !== "DECLINE_COLLABORATION") {
        const n = Number(v.fee.replace(/,/g, ""));
        if (!v.fee.trim() || !Number.isFinite(n) || n < 0) ctx.addIssue({ code: "custom", path: ["fee"], message: "Enter the exact fee." });
        else if (n > maxFee) ctx.addIssue({ code: "custom", path: ["fee"], message: `Cannot exceed the approved maximum (${maxFee}).` });
      }
      if ((v.decision === "APPROVE_TERMS" || v.decision === "ALTERNATIVE") && v.terms.trim().length < 5) {
        ctx.addIssue({ code: "custom", path: ["terms"], message: "Write the exact terms being approved or proposed — the agent will not infer them." });
      }
    });
  type Values = z.infer<typeof schema>;
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { decision: "REJECT_TERMS", fee: String(suggestedFee), terms: "", notes: "" } });
  const [state, setState] = useState<ActionState>({ ok: true });
  const [pending, start] = useTransition();
  const decision = useWatch({ control: form.control, name: "decision" });

  const submit = form.handleSubmit((v) => {
    const fd = new FormData();
    fd.set("escalationId", escalationId);
    fd.set("decision", v.decision);
    if (v.decision !== "DECLINE_COLLABORATION") fd.set("fee", v.fee);
    if (v.terms) fd.set("terms", v.terms);
    if (v.notes) fd.set("notes", v.notes);
    // Toast from the handler: the card unmounts once the escalation is resolved.
    start(async () => {
      const r = await managerDecisionAction({ ok: true }, fd);
      setState(r);
      if (r.ok && r.message) toast.success(r.message);
      if (r.errors?.length) toast.error(r.errors[0]);
    });
  });
  const err = form.formState.errors;

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <Label htmlFor={`d-${escalationId}`}>Decision</Label>
        <Select id={`d-${escalationId}`} {...form.register("decision")}>
          {Object.entries(DECISIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </div>
      {decision !== "DECLINE_COLLABORATION" && (
        <div>
          <Label htmlFor={`f-${escalationId}`}>Fee to proceed at{currency ? ` (${currency})` : ""}</Label>
          <Input id={`f-${escalationId}`} inputMode="decimal" {...form.register("fee")} />
          <FieldHint>Standard {standardFee} · approved maximum {maxFee} (hard limit)</FieldHint>
          {err.fee && <p className="mt-1 text-xs text-danger">{err.fee.message}</p>}
        </div>
      )}
      {(decision === "APPROVE_TERMS" || decision === "ALTERNATIVE") && (
        <div>
          <Label htmlFor={`t-${escalationId}`}>{decision === "APPROVE_TERMS" ? "Exact approved terms" : "Exact alternative terms"}</Label>
          <Textarea id={`t-${escalationId}`} placeholder="e.g. Paid usage of the Reel on Meta ads for 30 days from posting; no exclusivity." {...form.register("terms")} />
          {err.terms && <p className="mt-1 text-xs text-danger">{err.terms.message}</p>}
        </div>
      )}
      <div>
        <Label htmlFor={`n-${escalationId}`}>Internal note (optional, never sent)</Label>
        <Textarea id={`n-${escalationId}`} className="min-h-16" {...form.register("notes")} />
      </div>
      {state.errors?.length ? <p className="text-sm text-danger" role="alert">{state.errors.join(" ")}</p> : null}
      <Button type="submit" variant="primary" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Gavel />} Record decision</Button>
    </form>
  );
}
