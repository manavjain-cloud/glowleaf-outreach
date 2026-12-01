"use client";

import { addNoteAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "./action-form";
import { Textarea } from "@/components/ui/input";

export function NoteForm({ escalationId }: { escalationId: string }) {
  return (
    <ActionForm action={addNoteAction} resetOnSuccess className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <input type="hidden" name="escalationId" value={escalationId} />
      <Textarea name="note" className="min-h-11 flex-1" placeholder="Add an internal note…" aria-label="Internal note" required />
      <SubmitButton size="sm">Add note</SubmitButton>
    </ActionForm>
  );
}
