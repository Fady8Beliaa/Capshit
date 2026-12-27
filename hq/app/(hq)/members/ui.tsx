"use client";
import { useActionState, useState } from "react";
import { UserPlus } from "lucide-react";
import { addMember, saveMember, type MemberState } from "./actions";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/field";
import { cn } from "@/lib/utils";

type M = { id: string; username: string; display_name: string; role: "admin" | "staff" | "courier"; titles: string[]; active: boolean; must_change_password: boolean };

function TitlePicker({ titles, value = [], k = "" }: { titles: string[]; value?: string[]; k?: string }) {
  const all = [...new Set([...titles, ...value])];
  return (
    <div className="flex flex-wrap gap-2">
      {all.map((t) => (
        <label key={t} className="flex cursor-pointer items-center rounded-full border-2 border-line bg-panel-2 px-3 py-1.5 text-sm font-bold has-[:checked]:border-yellow has-[:checked]:bg-yellow has-[:checked]:text-ink">
          <input type="checkbox" name="titles" value={t} key={t + k} defaultChecked={value.includes(t)} className="sr-only" /> {t}
        </label>
      ))}
    </div>
  );
}

const Msg = ({ s }: { s: MemberState }) => (s.error ? <p role="alert" className="mt-3 font-bold text-bad">{s.error}</p> : s.ok ? <p className="mt-3 font-bold text-good">✓ {s.ok}</p> : null);

export function AddMember({ titles }: { titles: string[] }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<MemberState, FormData>(addMember, {});
  const v = (state.error ? state.values : undefined) ?? {};
  const k = JSON.stringify(v);
  if (!open) return <Button onClick={() => setOpen(true)}><UserPlus size={18} /> New member</Button>;
  return (
    <Card className="border-yellow/60">
      <form action={action}>
        <h2 className="font-head text-xl">➕ New member</h2>
        <div className="grid gap-x-3 sm:grid-cols-2">
          <div><Label htmlFor="nu">Username</Label><Input id="nu" name="username" key={"u" + k} defaultValue={v.username as string} placeholder="e.g. sami" autoCapitalize="none" minLength={3} required /></div>
          <div><Label htmlFor="nd">Display name</Label><Input id="nd" name="display_name" key={"d" + k} defaultValue={v.display_name as string} placeholder="Sami" required /></div>
          <div><Label htmlFor="nr">Role</Label><Select id="nr" name="role" key={"r" + k} defaultValue={(v.role as string) ?? "staff"}><option value="staff">Staff: Cashier + small dashboard</option><option value="courier">Courier: only their delivery runs</option><option value="admin">Admin: everything</option></Select></div>
          <div><Label htmlFor="np">Temporary password (8+)</Label><Input id="np" name="password" type="text" minLength={8} autoComplete="off" required /></div>
        </div>
        <Label>Titles <span className="text-muted">(labels; &quot;Partner&quot; puts them in partner balances)</span></Label>
        <TitlePicker titles={titles} value={(v.titles as string[]) ?? []} k={k} />
        <Msg s={state} />
        <div className="mt-4 flex gap-2"><Button type="submit" disabled={pending}>{pending ? "Adding…" : "ADD MEMBER"}</Button><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
      </form>
    </Card>
  );
}

export function MemberRow({ m, isMe, titles }: { m: M; isMe: boolean; titles: string[] }) {
  const [mode, setMode] = useState<"" | "edit" | "reset">("");
  const [state, action, pending] = useActionState<MemberState, FormData>(saveMember, {});
  return (
    <Card className={cn(!m.active && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-blue font-head ring-2 ring-light">{m.display_name.slice(0, 1).toUpperCase()}</span>
        <div className="min-w-0">
          <div className="font-extrabold">{m.display_name} {isMe && <span className="text-muted">(you)</span>}</div>
          <div className="text-sm text-muted">@{m.username}</div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge color={m.role === "admin" ? "#FCFC62" : m.role === "courier" ? "#338ced" : "#A6CFD5"}>{m.role === "admin" ? "Admin" : m.role === "courier" ? "Courier" : "Staff"}</Badge>
          {m.titles.map((t) => <Badge key={t} color={t === "Partner" ? "#2E8B57" : "#8A8D91"}>{t}</Badge>)}
          {!m.active && <Badge color="#FF6B6B">Deactivated</Badge>}
          {m.active && m.must_change_password && <Badge color="#FF7900">Temp password</Badge>}
        </div>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setMode(mode === "edit" ? "" : "edit")}>Edit</Button>
          <Button size="sm" variant="outline" onClick={() => setMode(mode === "reset" ? "" : "reset")}>Reset password</Button>
          {!isMe && (
            <form action={action}>
              <input type="hidden" name="id" value={m.id} />
              <input type="hidden" name="intent" value={m.active ? "deactivate" : "reactivate"} />
              <Button size="sm" variant={m.active ? "ghost" : "blue"} disabled={pending}
                onClick={(e) => { if (m.active && !confirm(`Deactivate ${m.display_name}? They can't sign in anymore; their sales stay.`)) e.preventDefault(); }}>
                {m.active ? "Deactivate" : "Reactivate"}
              </Button>
            </form>
          )}
        </div>
      </div>

      {mode === "edit" && (
        <form action={action} className="mt-3 border-t-2 border-line pt-2">
          <input type="hidden" name="id" value={m.id} /><input type="hidden" name="intent" value="save" />
          <div className="grid gap-x-3 sm:grid-cols-2">
            <div><Label>Display name</Label><Input name="display_name" defaultValue={m.display_name} required /></div>
            <div><Label>Role</Label><Select name="role" defaultValue={m.role} disabled={isMe}><option value="staff">Staff</option><option value="courier">Courier</option><option value="admin">Admin</option></Select>
              {isMe && <input type="hidden" name="role" value={m.role} />}</div>
          </div>
          <Label>Titles</Label>
          <TitlePicker titles={titles} value={m.titles} />
          <Button type="submit" className="mt-4" disabled={pending}>{pending ? "Saving…" : "SAVE"}</Button>
        </form>
      )}
      {mode === "reset" && (
        <form action={action} className="mt-3 flex flex-wrap items-end gap-2 border-t-2 border-line pt-2">
          <input type="hidden" name="id" value={m.id} /><input type="hidden" name="intent" value="reset" />
          <div className="flex-1"><Label>New temporary password (8+)</Label><Input name="password" type="text" minLength={8} autoComplete="off" required /></div>
          <Button type="submit" disabled={pending}>{pending ? "Saving…" : "SET"}</Button>
        </form>
      )}
      <Msg s={state} />
    </Card>
  );
}
