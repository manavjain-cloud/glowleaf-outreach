"use client";

import { useActionState, useEffect, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2, PlugZap, Save } from "lucide-react";
import {
  acknowledgeGeminiAction, saveGeneralSettingsAction, saveTimingAction, setLiveSendingAction, testGeminiAction, testGmailAction, testResendAction, type ActionState,
} from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { Button } from "@/components/ui/button";
import { FieldHint, Input, Label, Select } from "@/components/ui/input";

const TimingSchema = z.object({
  initialWaitMinutes: z.coerce.number().int().min(1, "At least 1 minute").max(20160),
  postReminderWaitMinutes: z.coerce.number().int().min(1, "At least 1 minute").max(20160),
  summaryTargetMinutes: z.coerce.number().int().min(1).max(10080),
  dealTargetMinutes: z.coerce.number().int().min(1).max(43200),
  timezone: z.string().min(1),
});
type TimingValues = z.input<typeof TimingSchema>;

export function TimingForm({ initial }: { initial: { initialWaitMinutes: number | null; postReminderWaitMinutes: number | null; summaryTargetMinutes: number; dealTargetMinutes: number; timezone: string } }) {
  const form = useForm<TimingValues>({
    resolver: zodResolver(TimingSchema),
    defaultValues: {
      initialWaitMinutes: initial.initialWaitMinutes ?? ("" as unknown as number),
      postReminderWaitMinutes: initial.postReminderWaitMinutes ?? ("" as unknown as number),
      summaryTargetMinutes: initial.summaryTargetMinutes,
      dealTargetMinutes: initial.dealTargetMinutes,
      timezone: initial.timezone,
    },
  });
  const [state, action] = useActionState(saveTimingAction, { ok: true } as ActionState);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (state.message) toast.success(state.message);
    if (state.errors?.length) toast.error(state.errors[0]);
  }, [state]);
  const w = useWatch({ control: form.control });
  const total = Number(w.initialWaitMinutes || 0) + Number(w.postReminderWaitMinutes || 0);
  const e = form.formState.errors;
  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((v) => {
        const fd = new FormData();
        Object.entries(v).forEach(([k, val]) => fd.set(k, String(val)));
        start(() => action(fd));
      })}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="iw">Wait before the one reminder (minutes)</Label>
          <Input id="iw" inputMode="numeric" {...form.register("initialWaitMinutes")} />
          {e.initialWaitMinutes && <p className="mt-1 text-xs text-danger">{e.initialWaitMinutes.message}</p>}
        </div>
        <div>
          <Label htmlFor="pw">Wait after the reminder before NO_RESPONSE (minutes)</Label>
          <Input id="pw" inputMode="numeric" {...form.register("postReminderWaitMinutes")} />
          {e.postReminderWaitMinutes && <p className="mt-1 text-xs text-danger">{e.postReminderWaitMinutes.message}</p>}
        </div>
        <div>
          <Label htmlFor="st">Summary target (minutes after upload)</Label>
          <Input id="st" inputMode="numeric" {...form.register("summaryTargetMinutes")} />
          <FieldHint>Brief: within two hours (120).</FieldHint>
        </div>
        <div>
          <Label htmlFor="dt">Deal-closure target (minutes)</Label>
          <Input id="dt" inputMode="numeric" {...form.register("dealTargetMinutes")} />
          <FieldHint>Brief: deals close in a day (1440).</FieldHint>
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="tz">Time zone</Label>
          <Input id="tz" {...form.register("timezone")} />
          <FieldHint>IANA name, used for display. Glowleaf is based in Mumbai (Asia/Kolkata).</FieldHint>
        </div>
      </div>
      {total > 0 && (
        <p className={`rounded-xl border px-4 py-3 text-xs ${total > Number(w.summaryTargetMinutes) ? "border-amber/40 bg-amber/5 text-amber" : "border-accent/30 bg-accent/5 text-lime"}`}>
          A creator who never replies reaches NO_RESPONSE after {total} minutes{total > Number(w.summaryTargetMinutes) ? ` — longer than the ${w.summaryTargetMinutes}-minute summary target` : ", inside the summary target"}. Creators who are mid-negotiation can take longer.
        </p>
      )}
      <Button type="submit" variant="primary" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />} Save timing policy</Button>
    </form>
  );
}

export function GeneralForm({ s }: { s: { feeCurrency: string | null; fromName: string; fromEmail: string | null; inboundDomain: string | null; dailySendCap: number; escalationSubjectPolicy: string; lowerFeePolicy: string; confidenceThreshold: number; aiWording: boolean } }) {
  return (
    <ActionForm action={saveGeneralSettingsAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="cur">Fee currency (ISO code)</Label>
          <Input id="cur" name="feeCurrency" defaultValue={s.feeCurrency ?? ""} placeholder="e.g. INR" maxLength={3} />
          <FieldHint>The workbook has no currency column. Required before live sending; shown as a code, never a symbol.</FieldHint>
        </div>
        <div>
          <Label htmlFor="cap">Daily send cap</Label>
          <Input id="cap" name="dailySendCap" inputMode="numeric" defaultValue={s.dailySendCap} />
          <FieldHint>Live sends + received replies per UTC day. Resend Free allows 100/day including inbound.</FieldHint>
        </div>
        <div>
          <Label htmlFor="fn">Sender name</Label>
          <Input id="fn" name="fromName" defaultValue={s.fromName} />
        </div>
        <div>
          <Label htmlFor="fe">Sender address (verified Resend domain)</Label>
          <Input id="fe" name="fromEmail" type="email" defaultValue={s.fromEmail ?? ""} placeholder="team@mail.yourdomain.com" />
        </div>
        <div>
          <Label htmlFor="ib">Inbound reply domain</Label>
          <Input id="ib" name="inboundDomain" defaultValue={s.inboundDomain ?? ""} placeholder="reply.yourdomain.com" />
          <FieldHint>Replies go to reply+&lt;token&gt;@this-domain. Use a dedicated subdomain.</FieldHint>
        </div>
        <div>
          <Label htmlFor="esp">Escalation subject policy</Label>
          <Select id="esp" name="escalationSubjectPolicy" defaultValue={s.escalationSubjectPolicy}>
            <option value="ID_FIRST">[INV-004] ESCALATION — every subject starts with the ID (default)</option>
            <option value="PDF_LITERAL">ESCALATION [INV-004] — literal form from the brief</option>
          </Select>
        </div>
        <div>
          <Label htmlFor="lfp">Fee below standard</Label>
          <Select id="lfp" name="lowerFeePolicy" defaultValue={s.lowerFeePolicy}>
            <option value="ESCALATE">Escalate to the manager (default — brief is silent)</option>
            <option value="ACCEPT_REQUESTED">Agent may confirm a clear yes at the lower fee</option>
          </Select>
        </div>
        <div>
          <Label htmlFor="ct">AI confidence threshold</Label>
          <Input id="ct" name="confidenceThreshold" inputMode="decimal" defaultValue={s.confidenceThreshold} />
          <FieldHint>Interpretations below this are treated as unclear, never as acceptance.</FieldHint>
        </div>
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="aiWording" defaultChecked={s.aiWording} className="mt-1 accent-[var(--accent)]" />
        <span>Allow a one-sentence AI-drafted opening line in replies. <span className="text-muted">Filtered: no numbers, fees, terms or commitments. All facts come from templates.</span></span>
      </label>
      <SubmitButton variant="primary"><Save /> Save settings</SubmitButton>
    </ActionForm>
  );
}

export function LiveSendingForm({ enabled, locked }: { enabled: boolean; locked: boolean }) {
  return (
    <ActionForm action={setLiveSendingAction} className="space-y-3">
      <input type="hidden" name="enable" value={enabled ? "false" : "true"} />
      {!enabled && (
        <div className="max-w-sm">
          <Label htmlFor="lc">Type ENABLE LIVE SENDING</Label>
          <Input id="lc" name="confirmation" autoComplete="off" disabled={locked} />
        </div>
      )}
      <SubmitButton variant={enabled ? "danger" : "primary"} disabled={!enabled && locked}>{enabled ? "Switch live sending off" : "Approve live sending"}</SubmitButton>
      {locked && !enabled && <p className="text-xs text-muted">Locked by the server environment: requires DEMO_MODE=false and LIVE_EMAIL_ENABLED=true.</p>}
    </ActionForm>
  );
}

export function GeminiAckForm({ acknowledged }: { acknowledged: boolean }) {
  return (
    <ActionForm action={acknowledgeGeminiAction} className="space-y-3">
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="ack" defaultChecked={acknowledged} className="mt-1 accent-[var(--accent)]" />
        <span>I understand that on the Gemini free tier, content sent to the API may be used by Google to improve its products. Only the creator&apos;s reply text, invite ID, campaign, deliverables and current offer are sent — never names, emails or the approved maximum.</span>
      </label>
      <SubmitButton size="sm">Save acknowledgement</SubmitButton>
    </ActionForm>
  );
}

const wrap = (fn: () => Promise<ActionState>) => async () => fn();
export function IntegrationTests() {
  return (
    <div className="flex flex-wrap gap-2">
      <ActionForm action={wrap(testGeminiAction)}><SubmitButton size="sm" pendingLabel="Calling Gemini…"><PlugZap /> Test Gemini (synthetic text)</SubmitButton></ActionForm>
      <ActionForm action={wrap(testGmailAction)}><SubmitButton size="sm" pendingLabel="Checking Gmail…"><PlugZap /> Test Gmail (emails yourself)</SubmitButton></ActionForm>
      <ActionForm action={wrap(testResendAction)}><SubmitButton size="sm" pendingLabel="Checking Resend…"><PlugZap /> Check Resend domains</SubmitButton></ActionForm>
    </div>
  );
}
