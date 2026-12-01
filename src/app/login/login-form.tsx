"use client";

import { useActionState, useSyncExternalStore } from "react";
import { useFormStatus } from "react-dom";
import { ArrowRight, Loader2 } from "lucide-react";
import { loginAction, type ActionState } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button variant="primary" size="lg" className="w-full" disabled={pending}>
      {pending ? <Loader2 className="animate-spin" /> : null} Sign in {pending ? null : <ArrowRight />}
    </Button>
  );
}

const noop = () => () => {};

export function LoginForm() {
  const [state, action] = useActionState(loginAction, { ok: true } as ActionState);
  // true only after hydration (used by automated tests; no effect/state needed)
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  return (
    <form action={action} className="gl-glass gl-glow space-y-4 rounded-3xl p-6" data-hydrated={hydrated}>
      <div>
        <Label htmlFor="email">Manager email</Label>
        {/* Uncontrolled: early typing survives hydration; after a failed attempt the action returns the email
            so React 19's automatic form reset restores it instead of clearing it. */}
        <Input id="email" name="email" type="email" autoComplete="username" required defaultValue={state.email ?? ""} key={state.email ?? "initial"} />
      </div>
      <div>
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      {state.errors?.length ? <p className="text-sm text-danger" role="alert">{state.errors[0]}</p> : null}
      <Submit />
      <p className="text-center text-xs text-muted">No public registration. Access is limited to the configured brand manager.</p>
    </form>
  );
}
