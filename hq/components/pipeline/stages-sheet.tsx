"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import type { Board, Lead, Stage } from "./types";

/** Admins: boards, and each board's stages (rename, recolor, reorder, won/lost, add, delete). */
export function StagesSheet({ boards, boardId, stages, leads, onBoard, onClose, onChanged }: {
  boards: Board[]; boardId: number; stages: Stage[]; leads: Lead[]; onBoard: (id: number) => void; onClose: () => void; onChanged: () => void;
}) {
  const mine = stages.filter((s) => s.pipeline_id === boardId).sort((a, b) => a.sort - b.sort || a.id - b.id);
  const [newStage, setNewStage] = useState(""); const [newBoard, setNewBoard] = useState("");
  const [del, setDel] = useState<{ stage: Stage; to: string } | null>(null);
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const sb = createClient();
  const count = (id: number) => leads.filter((l) => l.stage_id === id).length;
  const fail = (m?: string) => setError(m?.includes("one_won") ? "Only one stage can be Won." : m?.includes("one_lost") ? "Only one stage can be Lost." : m?.includes("name_uniq") ? "That name is taken." : m ?? "");

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true); setError("");
    const { error: e } = await fn();
    setBusy(false);
    if (e) fail(e.message); else onChanged();
  }
  async function swap(i: number, j: number) {
    const a = mine[i], b = mine[j]; if (!a || !b) return;
    setBusy(true);
    await sb.from("pipeline_stages").update({ sort: j }).eq("id", a.id);
    const { error: e } = await sb.from("pipeline_stages").update({ sort: i }).eq("id", b.id);
    // normalise the rest so the order sticks
    await Promise.all(mine.map((s, k) => (k !== i && k !== j ? sb.from("pipeline_stages").update({ sort: k }).eq("id", s.id) : null)));
    setBusy(false);
    if (e) fail(e.message); else onChanged();
  }
  async function remove() {
    if (!del) return;
    setBusy(true); setError("");
    if (count(del.stage.id)) {
      if (!del.to) { setBusy(false); return setError("Pick where its cards go."); }
      const target = mine.find((s) => String(s.id) === del.to)!;
      if (target.outcome === "lost") { setBusy(false); return setError("Move them to a stage that isn't Lost (Lost needs a reason per card)."); }
      const { error: e } = await sb.from("leads").update({ stage_id: target.id }).eq("stage_id", del.stage.id);
      if (e) { setBusy(false); return fail(e.message); }
    }
    const { error: e } = await sb.from("pipeline_stages").delete().eq("id", del.stage.id);
    setBusy(false);
    if (e) return fail(e.message);
    setDel(null); onChanged();
  }
  async function addBoard() {
    const name = newBoard.trim(); if (!name) return;
    setBusy(true); setError("");
    const { data, error: e } = await sb.from("pipelines").insert({ name, sort: boards.length + 1 }).select("id").single();
    if (e || !data) { setBusy(false); return fail(e?.message); }
    const { error: e2 } = await sb.from("pipeline_stages").insert([
      { pipeline_id: data.id, name: "New request", color: "#A6CFD5", sort: 0, outcome: "open" },
      { pipeline_id: data.id, name: "Won", color: "#2E8B57", sort: 1, outcome: "won" },
      { pipeline_id: data.id, name: "Lost", color: "#B23A3A", sort: 2, outcome: "lost" },
    ]);
    setBusy(false);
    if (e2) return fail(e2.message);
    setNewBoard(""); onBoard(data.id); onChanged();
  }

  return (
    <Sheet open onClose={onClose} title="⚙️ Stages & boards">
      <Label>Board</Label>
      <div className="flex gap-2">
        <Select value={boardId} onChange={(e) => onBoard(Number(e.target.value))}>{boards.filter((b) => !b.archived_at).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
      </div>
      <div className="mt-2 flex gap-2"><Input value={newBoard} maxLength={60} onChange={(e) => setNewBoard(e.target.value)} placeholder="New board, e.g. Wholesale" /><Button variant="blue" onClick={addBoard} disabled={busy}><Plus size={16} /> Board</Button></div>

      <h3 className="mt-5 font-head text-lg">Stages</h3>
      <div className="mt-2 space-y-2">
        {mine.map((s, i) => (
          <div key={`${s.id}:${s.name}:${s.color}:${s.outcome}`} className="rounded-xl bg-panel-2 p-2">
            <div className="flex items-center gap-1.5">
              <input type="color" defaultValue={s.color ?? "#8A8D91"} onBlur={(e) => e.target.value.toUpperCase() !== (s.color ?? "").toUpperCase() && run(() => sb.from("pipeline_stages").update({ color: e.target.value.toUpperCase() }).eq("id", s.id))}
                className="h-9 w-10 shrink-0 cursor-pointer rounded-lg border-2 border-line bg-panel" aria-label={`${s.name} color`} />
              <Input defaultValue={s.name} maxLength={40} className="h-9" aria-label="Stage name"
                onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== s.name && run(() => sb.from("pipeline_stages").update({ name: e.target.value.trim() }).eq("id", s.id))} />
              <button className="p-1.5 text-muted hover:text-white disabled:opacity-30" disabled={i === 0 || busy} onClick={() => swap(i, i - 1)} aria-label="Move up"><ArrowUp size={16} /></button>
              <button className="p-1.5 text-muted hover:text-white disabled:opacity-30" disabled={i === mine.length - 1 || busy} onClick={() => swap(i, i + 1)} aria-label="Move down"><ArrowDown size={16} /></button>
              <button className="p-1.5 text-muted hover:text-bad" onClick={() => setDel({ stage: s, to: "" })} aria-label={`Delete ${s.name}`}><Trash2 size={16} /></button>
            </div>
            <div className="mt-1.5 flex items-center gap-2 pl-1 text-xs text-muted">
              Means:
              <Select value={s.outcome} className="h-8 w-28 text-xs" aria-label={`${s.name} meaning`}
                onChange={(e) => run(() => sb.from("pipeline_stages").update({ outcome: e.target.value }).eq("id", s.id))}>
                <option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option>
              </Select>
              <span className="ml-auto">{count(s.id)} card{count(s.id) === 1 ? "" : "s"}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2"><Input value={newStage} maxLength={40} onChange={(e) => setNewStage(e.target.value)} placeholder="New stage" />
        <Button variant="blue" disabled={busy} onClick={() => newStage.trim() && run(async () => { const r = await sb.from("pipeline_stages").insert({ pipeline_id: boardId, name: newStage.trim(), color: "#A6CFD5", sort: mine.length, outcome: "open" }); if (!r.error) setNewStage(""); return r; })}><Plus size={16} /> Stage</Button></div>

      {del && (
        <div className="mt-4 rounded-xl border-2 border-bad/60 p-3">
          <p className="font-bold">Delete “{del.stage.name}”?</p>
          {count(del.stage.id) > 0 && (<>
            <Label>Move its {count(del.stage.id)} card{count(del.stage.id) === 1 ? "" : "s"} to</Label>
            <Select value={del.to} onChange={(e) => setDel({ ...del, to: e.target.value })}><option value="">Pick…</option>{mine.filter((s) => s.id !== del.stage.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
          </>)}
          <div className="mt-3 flex gap-2"><Button variant="danger" onClick={remove} disabled={busy}>Delete</Button><Button variant="ghost" onClick={() => setDel(null)}>Cancel</Button></div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
    </Sheet>
  );
}
