"use client";
import { useActionState } from "react";
import { signIn, type SignInState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";

export function LoginForm() {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, {});
  return (
    <form action={action} className="mt-6">
      <Label htmlFor="username">Username</Label>
      <Input id="username" name="username" defaultValue={state.username} key={state.username} autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus={!state.username} />
      <Label htmlFor="password">Password</Label>
      <Input id="password" name="password" type="password" autoComplete="current-password" required autoFocus={!!state.username} />
      {state.error && <p role="alert" className="mt-3 font-bold text-bad">{state.error}</p>}
      <Button type="submit" size="lg" className="mt-5 w-full" disabled={pending}>
        {pending ? "Signing in…" : "SIGN IN"}
      </Button>
    </form>
  );
}
