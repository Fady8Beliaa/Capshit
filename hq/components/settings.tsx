"use client";
import { useCallback, useEffect, useState } from "react";
import { Archive, ArchiveRestore, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loadLists, type Lists } from "@/lib/data";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import type { EventRow } from "@/lib/types";

type Table = "sources" | "events" | "payment_methods" | "tags";
type Row = { id: number; name: string; color: string; archived_at: string | null; [k: string]: unknown };

const SECTIONS: { table: Table; key: keyof Lists; title: string; hint: string }[] = [
  { table: "sources", key: "sources", title: "Sources", hint: "Where a sale came from. One is required on every sale." },
  { table: "events", key: "events", title: "Events", hint: "One event can be Active; it's pre-selected in the Cashier." },
  { table: "payment_methods", key: "pays", title: "Payment methods", hint: "Required on every sale. Visa is only a label; HQ never touches cards." },
  { table: "tags", key: "tags", title: "Tags", hint: "Optional labels on sales and keeps. Staff can pick, only admins create." },
];

function RowEditor({ table, row, onSaved }: { table: Table; row: Row; onSaved: (msg?: string) => void }) {
  const [r, setR] = useState<Row>(row);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(r) !== JSON.stringify(row);

  async function save(patch?: Partial<Row>) {
    setBusy(true);
    const sb = createClient();
    const next = { ...r, ...patch };
    const { id, ...fields } = next;
    delete (fields as Record<string, unknown>).created_at;
    if (table === "events" && next.status === "active" && (row as unknown as EventRow).status !== "active") {
      await sb.from("events").update({ status: "done" }).eq("status", "active").neq("id", id);   // only one Active
    }
    const { error } = await sb.from(table).update(fields).eq("id", id);
    setBusy(false);
    onSaved(error ? (error.code === "23505" ? "That name already exists." : error.message) : undefined);
  }

  const archived = !!row.archived_at;
  return (
    <div className={cn("flex flex-wrap items-center gap-2 border-b border-line py-2.5 last:border-b-0", archived && "opacity-50")}>
      <input type="color" value={r.color} onChange={(e) => setR({ ...r, color: e.target.value.toUpperCase() })} className="h-10 w-11 cursor-pointer rounded-lg border-2 border-line bg-panel-2" aria-label={`${row.name} color`} disabled={archived} />
      <Input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} maxLength={80} className="h-10 min-w-36 flex-1" disabled={archived} aria-label="Name" />
      {table === "sources" && (
        <label className="flex items-center gap-1.5 text-sm font-bold text-muted"><input type="checkbox" checked={!!r.requires_event} onChange={(e) => setR({ ...r, requires_event: e.target.checked })} className="accent-yellow" disabled={archived} /> needs event</label>
      )}
      {table === "events" && (
        <>
          <Input type="date" value={(r.starts_on as string) ?? ""} onChange={(e) => setR({ ...r, starts_on: e.target.value || null })} className="h-10 w-40" disabled={archived} aria-label="Starts" />
          <Input type="date" value={(r.ends_on as string) ?? ""} onChange={(e) => setR({ ...r, ends_on: e.target.value || null })} className="h-10 w-40" disabled={archived} aria-label="Ends" />
          <Input value={(r.location as string) ?? ""} onChange={(e) => setR({ ...r, location: e.target.value || null })} placeholder="Location" className="h-10 w-40" disabled={archived} />
          <Select value={r.status as string} onChange={(e) => setR({ ...r, status: e.target.value })} className="h-10 w-32" disabled={archived} aria-label="Status">
            <option value="upcoming">Upcoming</option><option value="active">Active</option><option value="done">Done</option>
          </Select>
        </>
      )}
      <div className="ml-auto flex gap-1.5">
        {dirty && !archived && <Button size="sm" onClick={() => save()} disabled={busy}>Save</Button>}
        <Button size="sm" variant="ghost" onClick={() => save({ archived_at: archived ? null : new Date().toISOString() })} disabled={busy} title={archived ? "Bring back" : "Archive: stays on old entries, can't be picked anymore"}>
          {archived ? <><ArchiveRestore size={16} /> Restore</> : <><Archive size={16} /> Archive</>}
        </Button>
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
    if (error) return setMsg(error.code === "23505" ? "That name already exists." : error.message);
    setNames({ ...names, [table]: "" }); setMsg(""); load();
  }

  if (!lists) return <p className="text-muted">{msg || "Loading…"}</p>;
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm font-bold text-muted"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-yellow" /> Show archived</label>
      {msg && <p className="rounded-xl bg-bad/15 p-3 font-bold text-bad">{msg}</p>}
      {SECTIONS.map((s) => {
        const rows = (lists[s.key] as unknown as Row[]).filter((r) => showArchived || !r.archived_at);
        return (
          <Card key={s.table}>
            <h2 className="font-head text-xl">{s.title}</h2>
            <p className="mb-2 text-sm text-muted">{s.hint}</p>
            {rows.map((r) => <RowEditor key={`${r.id}:${JSON.stringify(r)}`} table={s.table} row={r} onSaved={(m) => { setMsg(m ?? ""); load(); }} />)}
            <form onSubmit={(e) => { e.preventDefault(); add(s.table); }} className="mt-3 flex gap-2">
              <Input value={names[s.table] ?? ""} onChange={(e) => setNames({ ...names, [s.table]: e.target.value })} placeholder={`New ${s.title.toLowerCase().replace(/s$/, "")}…`} maxLength={80} className="h-10" />
              <Button size="sm" type="submit" className="h-10"><Plus size={16} /> Add</Button>
            </form>
          </Card>
        );
      })}
    </div>
  );
}
