"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { ActionState } from "@/app/actions";

export function SubmitButton({ children, pendingLabel, ...props }: ButtonProps & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} {...props}>
      {pending ? <Loader2 className="animate-spin" /> : null}
      {pending ? pendingLabel ?? "Working…" : children}
    </Button>
  );
}

/** Generic form bound to a server action; shows the result as a toast and inline. */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = false,
  inline = true,
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  inline?: boolean;
}) {
  const [state, formAction] = useActionState(action, { ok: true } as ActionState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.message) toast.success(state.message);
    if (state.errors?.length) toast.error(state.errors[0]);
    if (state.ok && state.message && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {inline && state.errors && state.errors.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-xl border border-danger/30 bg-danger/5 p-3 text-xs text-danger" role="alert">
          {state.errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
    </form>
  );
}
