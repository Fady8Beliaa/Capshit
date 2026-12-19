"use client";
import { useActionState, useRef } from "react";
import Link from "next/link";
import { setupAdmin, type SetupState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";

export function SetupForm({ titles }: { titles: string[] }) {
  const [state, action, pending] = useActionState<SetupState, FormData>(setupAdmin, {});
  const formRef = useRef<HTMLFormElement>(null);
  const doneCount = state.done?.length ?? 0;
  const v = state.error ? state.values : undefined;   // keep what was typed after an error (never passwords)
  const k = JSON.stringify(v ?? doneCount);
  return (
    <form ref={formRef} action={action} className="mt-2">
      {!!doneCount && <p className="mt-3 rounded-xl bg-good/15 p-3 font-bold text-good">✓ Created: {state.done!.join(", ")}. <Link className="underline" href="/login">Sign in</Link> or add the next admin.</p>}
      <Label htmlFor="code">Setup code (from Vercel settings)</Label>
      <Input id="code" name="code" type="password" required />
      <Label htmlFor="username">Username</Label>
      <Input id="username" name="username" key={"u" + k} defaultValue={v?.username} placeholder="fady" autoCapitalize="none" required />
      <Label htmlFor="display_name">Display name</Label>
      <Input id="display_name" name="display_name" key={"d" + k} defaultValue={v?.display_name} placeholder="Fady" required />
      <Label>Titles</Label>
      <div className="flex flex-wrap gap-2">
        {titles.map((t) => (
          <label key={t} className="flex cursor-pointer items-center gap-2 rounded-full border-2 border-line bg-panel-2 px-3 py-1.5 text-sm font-bold has-[:checked]:border-yellow has-[:checked]:bg-yellow has-[:checked]:text-ink">
            <input type="checkbox" name="titles" value={t} key={t + k} defaultChecked={v?.titles.includes(t)} className="sr-only" /> {t}
          </label>
        ))}
      </div>
      <Label htmlFor="password">Password (8+ characters)</Label>
      <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
      {state.error && <p role="alert" className="mt-3 font-bold text-bad">{state.error}</p>}
      <Button type="submit" size="lg" className="mt-5 w-full" disabled={pending}>{pending ? "Creating…" : "CREATE ADMIN"}</Button>
    </form>
  );
}
