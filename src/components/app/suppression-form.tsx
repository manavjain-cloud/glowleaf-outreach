"use client";

import { Ban } from "lucide-react";
import { addSuppressionAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "./action-form";
import { Input } from "@/components/ui/input";

export function SuppressionForm() {
  return (
    <ActionForm action={addSuppressionAction} resetOnSuccess className="flex flex-col gap-2 sm:flex-row">
      <Input name="email" type="email" placeholder="creator@domain.com" required aria-label="Email to suppress" />
      <SubmitButton variant="danger" pendingLabel="Saving…"><Ban /> Never email</SubmitButton>
    </ActionForm>
  );
}
