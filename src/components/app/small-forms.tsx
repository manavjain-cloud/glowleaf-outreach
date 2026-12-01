"use client";

import { FastForward, RefreshCw, RotateCcw, ShieldAlert } from "lucide-react";
import { escalateManuallyAction, fastForwardAction, processNowAction, retryOutboxAction, type ActionState } from "@/app/actions";
import { ActionForm, SubmitButton } from "./action-form";

const wrap = (fn: () => Promise<ActionState>) => async () => fn();

export function ProcessNowButton() {
  return (
    <ActionForm action={wrap(processNowAction)} inline={false}>
      <SubmitButton size="sm" pendingLabel="Processing…"><RefreshCw /> Process due actions</SubmitButton>
    </ActionForm>
  );
}

export function FastForwardButton({ campaignId }: { campaignId: string }) {
  return (
    <ActionForm action={fastForwardAction} inline={false}>
      <input type="hidden" name="campaignId" value={campaignId} />
      <SubmitButton size="sm" variant="secondary" pendingLabel="Fast-forwarding…"><FastForward /> Demo: skip waiting time</SubmitButton>
    </ActionForm>
  );
}

export function RetryEmailButton({ outboxId }: { outboxId: string }) {
  return (
    <ActionForm action={retryOutboxAction} inline={false}>
      <input type="hidden" name="outboxId" value={outboxId} />
      <SubmitButton size="sm" pendingLabel="Retrying…"><RotateCcw /> Retry</SubmitButton>
    </ActionForm>
  );
}

export function EscalateButton({ invitationId }: { invitationId: string }) {
  return (
    <ActionForm action={escalateManuallyAction} inline={false}>
      <input type="hidden" name="invitationId" value={invitationId} />
      <input type="hidden" name="reason" value="Email could not be delivered; manager to handle manually." />
      <SubmitButton size="sm" variant="amber" pendingLabel="Escalating…"><ShieldAlert /> Escalate for manual handling</SubmitButton>
    </ActionForm>
  );
}
