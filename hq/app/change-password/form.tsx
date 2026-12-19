"use client";
import { useActionState } from "react";
import { changePassword, type PwState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState<PwState, FormData>(changePassword, {});
  return (
    <form action={action} className="mt-3">
      <Label htmlFor="password">New password (8+ characters)</Label>
      <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required autoFocus />
      <Label htmlFor="again">Type it again</Label>
      <Input id="again" name="again" type="password" autoComplete="new-password" minLength={8} required />
      {state.error && <p role="alert" className="mt-3 font-bold text-bad">{state.error}</p>}
      <Button type="submit" size="lg" className="mt-5 w-full" disabled={pending}>{pending ? "Saving…" : "SAVE PASSWORD"}</Button>
    </form>
  );
}
