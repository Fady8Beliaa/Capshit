"use client";
import { useCallback, useEffect, useState } from "react";
import { Archive, ArchiveRestore, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";

type Table = "sources" | "events" | "payment_methods" | "tags";
type Row = { id: number; name: string; archived_at?: string | null; [k: string]: unknown };
type Lists = Record<Table, Row[]>;

const SECTIONS: { table: Table; title: string; hint: string }[] = [
  { table: "sources", title: "Sources", hint: "Where a sale came from. One is required on every sale. \"Needs event\" makes the Cashier ask which event." },
  { table: "events", title: "Events", hint: "One event can be Active; it's pre-selected in the Cashier. Set it to Done when it's over." },
  { table: "payment_methods", title: "Payment methods", hint: "Required on every sale. Opening balance = what was in it on the day HQ started (for cash balances)." },
  { table: "tags", title: "Tags", hint: "Optional labels on sales and keeps. Staff can pick, only admins create." },
];

async function loadLists(): Promise<Lists> {
  const sb = createClient();
  const [s, e, p, t] = await Promise.all([
    sb.from("sources").select("id,name,needs_event,sort,archived_at").order("sort").order("id"),
    sb.from("events").select("id,name,starts_on,ends_on,location,status").order("starts_on", { ascending: false, nullsFirst: false }).order("id"),
    sb.from("payment_methods").select("id,name,opening_balance,sort,archived_at").order("sort").order("id"),
    sb.from("tags").select("id,name,color,archived_at").order("name"),
  ]);
  const err = s.error || e.error || p.error || t.error;
  if (err) throw new Error(err.message);
  return { sources: s.data as Row[], events: e.data as Row[], payment_methods: p.data as Row[], tags: t.data as Row[] };
}

const errText = (e: { code?: string; message: string }) =>
  e.code === "23505" ? (e.message.includes("one_active") ? "Only one event can be Active." : "That name already exists.") : e.code === "23514" ? "Check the values." : e.message;

function RowEditor({ table, row, onSaved }: { table: Table; row: Row; onSaved: (msg?: string) => void }) {
  const [r, setR] = useState<Row>(row);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(r) !== JSON.stringify(row);
  const archived = !!row.archived_at;

  async function save(patch?: Partial<Row>) {
    setBusy(true);
    const sb = createClient();
    const { id, ...fields } = { ...r, ...patch };
    if (table === "events" && fields.status === "active" && row.status !== "active") {
      await sb.from("events").update({ status: "done" }).eq("status", "active").neq("id", id); // only one Active
    }
    if (table === "payment_methods") fields.opening_balance = Number(fields.opening_balance) || 0;
    const { error } = await sb.from(table).update(fields).eq("id", id);
    setBusy(false);
    onSaved(error ? errText(error) : undefined);
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-2 border-b border-line py-2.5 last:border-b-0", archived && "opacity-50")}>
      {table === "tags" && (
        <input type="color" value={(r.color as string) ?? "#8A8D91"} onChange={(e) => setR({ ...r, color: e.target.value.toUpperCase() })} className="h-10 w-11 cursor-pointer rounded-lg border-2 border-line bg-panel-2" aria-label={`${row.name} color`} disabled={archived} />
      )}
      <Input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} maxLength={table === "events" ? 80 : 40} className="h-10 min-w-36 flex-1" disabled={archived} aria-label="Name" />
      {table === "sources" && (
        <label className="flex items-center gap-1.5 text-sm font-bold text-muted"><input type="checkbox" checked={!!r.needs_event} onChange={(e) => setR({ ...r, needs_event: e.target.checked })} className="accent-yellow" disabled={archived} /> needs event</label>
      )}
      {table === "payment_methods" && (
        <label className="flex items-center gap-1.5 text-sm font-bold text-muted">Opening
          <Input type="number" step="0.01" value={String(r.opening_balance ?? 0)} onChange={(e) => setR({ ...r, opening_balance: e.target.value })} className="h-10 w-28" disabled={archived} aria-label="Opening balance" /> EGP</label>
      )}
      {table === "events" && (
        <>
          <Input type="date" value={(r.starts_on as string) ?? ""} onChange={(e) => setR({ ...r, starts_on: e.target.value || null })} className="h-10 w-40" aria-label="Starts" />
          <Input type="date" value={(r.ends_on as string) ?? ""} onChange={(e) => setR({ ...r, ends_on: e.target.value || null })} className="h-10 w-40" aria-label="Ends" />
          <Input value={(r.location as string) ?? ""} onChange={(e) => setR({ ...r, location: e.target.value || null })} placeholder="Location" className="h-10 w-40" />
          <Select value={r.status as string} onChange={(e) => setR({ ...r, status: e.target.value })} className="h-10 w-32" aria-label="Status">
            <option value="upcoming">Upcoming</option><option value="active">Active</option><option value="done">Done</option>
          </Select>
        </>
      )}
      <div className="ml-auto flex gap-1.5">
        {dirty && !archived && <Button size="sm" onClick={() => save()} disabled={busy}>Save</Button>}
        {table !== "events" && (
          <Button size="sm" variant="ghost" onClick={() => save({ archived_at: archived ? null : new Date().toISOString() })} disabled={busy} title={archived ? "Bring back" : "Archive: stays on old entries, can't be picked anymore"}>
            {archived ? <><ArchiveRestore size={16} /> Restore</> : <><Archive size={16} /> Archive</>}
          </Button>
        )}
      </div>
    </div>
  );
}

export function SettingsLists() {
  const [lists, setLists] = useState<Lists | null>(null);
  const [msg, setMsg] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(() => loadLists().then(setLists).catch((e) => setMsg(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function add(table: Table) {
    const name = (names[table] ?? "").trim();
    if (!name) return;
    const { error } = await createClient().from(table).insert({ name });
    if (error) return setMsg(errText(error));
    setNames({ ...names, [table]: "" }); setMsg(""); load();
  }

  if (!lists) return <p className="text-muted">{msg || "Loading…"}</p>;
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm font-bold text-muted"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-yellow" /> Show archived</label>
      {msg && <p className="rounded-xl bg-bad/15 p-3 font-bold text-bad">{msg}</p>}
      {SECTIONS.map((s) => {
        const rows = lists[s.table].filter((r) => showArchived || !r.archived_at);
        return (
          <Card key={s.table}>
            <h2 className="font-head text-xl">{s.title}</h2>
            <p className="mb-2 text-sm text-muted">{s.hint}</p>
            {rows.map((r) => <RowEditor key={`${r.id}:${JSON.stringify(r)}`} table={s.table} row={r} onSaved={(m) => { setMsg(m ?? ""); load(); }} />)}
            <form onSubmit={(e) => { e.preventDefault(); add(s.table); }} className="mt-3 flex gap-2">
              <Input value={names[s.table] ?? ""} onChange={(e) => setNames({ ...names, [s.table]: e.target.value })} placeholder={`New ${s.title.toLowerCase().replace(/s$/, "")}…`} maxLength={s.table === "events" ? 80 : 40} className="h-10" />
              <Button size="sm" type="submit" className="h-10"><Plus size={16} /> Add</Button>
            </form>
          </Card>
        );
      })}
    </div>
  );
}
