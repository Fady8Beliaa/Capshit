"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, KeyboardSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { CalendarClock, ChevronLeft, ChevronRight, Plus, Settings2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loadRefs, type Refs } from "@/lib/admin-data";
import { cairoDay, cn, egp, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { LeadSheet, LostSheet } from "./lead-sheet";
import { StagesSheet } from "./stages-sheet";
import type { Board, Lead, Stage } from "./types";

export function Pipeline() {
  const router = useRouter();
  const [boards, setBoards] = useState<Board[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [tagMap, setTagMap] = useState(new Map<number, number[]>());
  const [refs, setRefs] = useState<Refs | null>(null);
  const [boardId, setBoardId] = useState<number | null>(null);
  const [error, setError] = useState(""); const [toast, setToast] = useState("");
  const [sheet, setSheet] = useState<{ kind: "lead" | "new" | "lost" | "stages"; lead?: Lead; to?: Stage } | null>(null);
  const [n, setN] = useState(0);
  const boardRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<Lead | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = boardRef.current; if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  const slide = (dir: 1 | -1) => boardRef.current?.scrollBy({ left: dir * 276, behavior: "smooth" });

  const load = useCallback(async () => {
    try {
      const sb = createClient();
      const [b, s, l, t, rf] = await Promise.all([
        sb.from("pipelines").select("*").order("sort").order("id"),
        sb.from("pipeline_stages").select("*").order("sort").order("id"),
        sb.from("leads").select("*").order("stage_changed_at", { ascending: false }).limit(3000),
        sb.from("taggings").select("tag_id,entity_id").eq("entity", "lead"),
        loadRefs(),
      ]);
      const err = b.error || s.error || l.error || t.error;
      if (err) throw new Error(err.message);
      setBoards(b.data as Board[]); setStages(s.data as Stage[]); setLeads(l.data as Lead[]); setRefs(rf);
      const m = new Map<number, number[]>(); (t.data ?? []).forEach((x: { tag_id: number; entity_id: number }) => m.set(Number(x.entity_id), [...(m.get(Number(x.entity_id)) ?? []), x.tag_id]));
      setTagMap(m);
      setBoardId((cur) => cur ?? (b.data as Board[]).find((x) => !x.archived_at)?.id ?? null);
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load."); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    measure();
    addEventListener("resize", measure);
    return () => removeEventListener("resize", measure);
  }, [measure, stages, boardId]);

  const open = (s: NonNullable<typeof sheet>) => { setN((x) => x + 1); setSheet(s); };
  const done = (m: string) => { setSheet(null); setToast(m); setTimeout(() => setToast(""), 3500); load(); };
  const cols = useMemo(() => stages.filter((s) => s.pipeline_id === boardId).sort((a, b) => a.sort - b.sort || a.id - b.id), [stages, boardId]);
  const boardLeads = leads.filter((l) => l.pipeline_id === boardId);
  const today = cairoDay();

  // pipeline numbers for this board
  const outcome = (l: Lead) => cols.find((c) => c.id === l.stage_id)?.outcome ?? "open";
  const openL = boardLeads.filter((l) => outcome(l) === "open"), won = boardLeads.filter((l) => outcome(l) === "won"), lost = boardLeads.filter((l) => outcome(l) === "lost");
  const winRate = won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 100) : null;
  const avgDays = won.length ? Math.round(won.reduce((t, l) => t + (new Date(l.stage_changed_at).getTime() - new Date(l.created_at).getTime()), 0) / won.length / 86400000) : null;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  async function move(lead: Lead, to: Stage) {
    if (lead.stage_id === to.id) return;
    if (to.outcome === "lost") return open({ kind: "lost", lead, to });
    if (to.outcome === "won") {
      if (lead.won_order_id) return setError("This lead already has its sale.");
      router.push(`/cashier?lead=${lead.id}`);
      return;
    }
    setLeads((ls) => ls.map((l) => (l.id === lead.id ? { ...l, stage_id: to.id } : l))); // move right away, then save
    const { error: e } = await createClient().from("leads").update({ stage_id: to.id, lost_reason: null }).eq("id", lead.id);
    if (e) { setError(e.message); load(); } else load();
  }

  // a card lands in the column under the pointer (keyboard dragging has no pointer: fall back to overlap)
  const collision: CollisionDetection = (args) => { const hit = pointerWithin(args); return hit.length ? hit : rectIntersection(args); };

  // what screen readers hear while dragging: names, not ids
  const leadName = (id: string | number) => leads.find((l) => `lead-${l.id}` === id)?.name ?? "Card";
  const stageName = (id?: string | number) => cols.find((c) => `stage-${c.id}` === id)?.name ?? "no stage";
  const announcements = {
    onDragStart: ({ active }: { active: { id: string | number } }) => `Picked up ${leadName(active.id)}.`,
    onDragOver: ({ active, over }: { active: { id: string | number }; over: { id: string | number } | null }) => `${leadName(active.id)} is over ${stageName(over?.id)}.`,
    onDragEnd: ({ active, over }: { active: { id: string | number }; over: { id: string | number } | null }) => over ? `${leadName(active.id)} moved to ${stageName(over.id)}.` : `${leadName(active.id)} put back.`,
    onDragCancel: ({ active }: { active: { id: string | number } }) => `${leadName(active.id)} put back.`,
  };

  function onDragStart(ev: DragStartEvent) { setDragging(leads.find((l) => `lead-${l.id}` === ev.active.id) ?? null); }
  function onDragEnd(ev: DragEndEvent) {
    setDragging(null);
    const lead = leads.find((l) => `lead-${l.id}` === ev.active.id);
    const to = cols.find((c) => `stage-${c.id}` === ev.over?.id);
    if (lead && to) move(lead, to);
  }

  return (
    <div>
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error} <button className="ml-2 underline" onClick={() => setError("")}>OK</button></p>}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select value={boardId ?? ""} onChange={(e) => setBoardId(Number(e.target.value))} className="h-10 w-52" aria-label="Board">
          {boards.filter((b) => !b.archived_at).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
        <Button onClick={() => open({ kind: "new" })} disabled={!cols.length}><Plus size={18} /> New lead</Button>
        <Button variant="outline" size="sm" onClick={() => open({ kind: "stages" })}><Settings2 size={16} /> Stages & boards</Button>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[["Open leads", openL.length], ["Open value", egp(openL.reduce((t, l) => t + Number(l.quoted_value ?? 0), 0)) + " EGP"], ["Win rate", winRate != null ? winRate + "%" : "—"], ["Avg days to won", avgDays ?? "—"]].map(([k, v]) => (
          <Card key={k as string} className="p-3"><div className="font-head text-xl text-yellow">{v}</div><div className="text-xs font-extrabold uppercase text-muted">{k}</div></Card>
        ))}
      </div>

      <div className="mb-2 hidden items-center justify-end gap-2 sm:flex">
        <span className="mr-auto text-xs text-muted">{cols.length} stages{edges.right || edges.left ? " · scroll sideways or use the arrows" : ""}</span>
        <Button size="sm" variant="outline" onClick={() => slide(-1)} disabled={!edges.left} aria-label="Scroll the board left"><ChevronLeft size={18} /></Button>
        <Button size="sm" variant="outline" onClick={() => slide(1)} disabled={!edges.right} aria-label="Scroll the board right"><ChevronRight size={18} /></Button>
      </div>
      <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)} accessibility={{ announcements, screenReaderInstructions: { draggable: "Press space to pick up a card, arrow keys to move it, space to drop it, Escape to cancel." } }}>
        <div ref={boardRef} onScroll={measure} className="board-scroll -mx-4 flex gap-3 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0">
          {cols.map((c) => (
            <Column key={c.id} stage={c} leads={boardLeads.filter((l) => l.stage_id === c.id)} today={today} refs={refs} tagMap={tagMap}
              onOpen={(l) => open({ kind: "lead", lead: l })} />
          ))}
          {!cols.length && <p className="text-muted">This board has no stages yet. Open “Stages & boards”.</p>}
        </div>
        {/* the card you're dragging floats above the board, so the board doesn't grow and run away while it scrolls */}
        <DragOverlay dropAnimation={null}>
          {dragging && <CardBody lead={dragging} today={today} refs={refs} tags={tagMap.get(dragging.id) ?? []} className="rotate-2 cursor-grabbing border-yellow shadow-2xl" />}
        </DragOverlay>
      </DndContext>
      <p className="text-xs text-muted">Drag a card to move it (on a phone: press and hold, then drag). Or open a card and pick the stage there.</p>

      {toast && <div role="status" className="fixed left-1/2 top-20 z-50 -translate-x-1/2 -rotate-1 rounded-xl border-2 border-ink bg-yellow px-4 py-2.5 font-extrabold text-ink shadow-[4px_4px_0_#000]">{toast}</div>}
      {refs && sheet?.kind === "new" && boardId && <LeadSheet key={n} boardId={boardId} stages={cols} refs={refs} tags={[]} onClose={() => setSheet(null)} onDone={done} onMove={move} />}
      {refs && sheet?.kind === "lead" && sheet.lead && <LeadSheet key={n} boardId={sheet.lead.pipeline_id} lead={sheet.lead} stages={cols} refs={refs} tags={tagMap.get(sheet.lead.id) ?? []} onClose={() => setSheet(null)} onDone={done} onMove={(l, s) => { setSheet(null); move(l, s); }} />}
      {sheet?.kind === "lost" && sheet.lead && sheet.to && <LostSheet key={n} lead={sheet.lead} to={sheet.to} onClose={() => setSheet(null)} onDone={done} />}
      {sheet?.kind === "stages" && boardId && <StagesSheet key={n} boards={boards} boardId={boardId} stages={stages} leads={leads} onBoard={setBoardId} onClose={() => setSheet(null)} onChanged={load} />}
    </div>
  );
}

function Column({ stage, leads, today, refs, tagMap, onOpen }: { stage: Stage; leads: Lead[]; today: string; refs: Refs | null; tagMap: Map<number, number[]>; onOpen: (l: Lead) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `stage-${stage.id}` });
  const value = leads.reduce((t, l) => t + Number(l.quoted_value ?? 0), 0);
  return (
    <div ref={setNodeRef} className={cn("flex w-64 shrink-0 flex-col rounded-2xl border-2 bg-panel p-2.5", isOver ? "border-yellow" : "border-line")}>
      <div className="mb-2 flex items-center gap-2 px-1">
        <span className="h-3 w-3 rounded-full" style={{ background: stage.color ?? "#8A8D91" }} />
        <span className="font-head">{stage.name}</span>
        {stage.outcome !== "open" && <span className={cn("rounded px-1.5 text-[10px] font-extrabold", stage.outcome === "won" ? "bg-good text-ink" : "bg-bad text-ink")}>{stage.outcome.toUpperCase()}</span>}
        <span className="ml-auto text-xs font-bold text-muted">{leads.length}{value ? ` · ${egp(value)}` : ""}</span>
      </div>
      <div className="flex min-h-44 flex-col gap-2">
        {leads.map((l) => <LeadCard key={l.id} lead={l} today={today} refs={refs} tags={tagMap.get(l.id) ?? []} onOpen={() => onOpen(l)} />)}
      </div>
    </div>
  );
}

function LeadCard({ lead, today, refs, tags, onOpen }: { lead: Lead; today: string; refs: Refs | null; tags: number[]; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `lead-${lead.id}` });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} onClick={onOpen} className={cn("touch-manipulation", isDragging && "opacity-30")}>
      <CardBody lead={lead} today={today} refs={refs} tags={tags} className="cursor-grab active:cursor-grabbing" />
    </div>
  );
}

function CardBody({ lead, today, refs, tags, className }: { lead: Lead; today: string; refs: Refs | null; tags: number[]; className?: string }) {
  const overdue = !!lead.follow_up_on && lead.follow_up_on < today;
  const owner = refs?.members.find((m) => m.id === lead.owner_id);
  return (
    <div className={cn("rounded-xl border-2 bg-panel-2 p-3 text-sm", overdue ? "border-bad" : "border-line", className)}>
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 font-extrabold">{lead.name}</span>
        {lead.quoted_value != null && <span className="font-head text-yellow">{egp(lead.quoted_value)}</span>}
      </div>
      {lead.request && <p className="mt-1 line-clamp-2 text-muted">{lead.request}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        {lead.qty && <span className="rounded bg-panel px-1.5 py-0.5 font-bold">{lead.qty} pcs</span>}
        {lead.due_date && <span className="rounded bg-panel px-1.5 py-0.5">due {niceDay(lead.due_date)}</span>}
        {lead.follow_up_on && <span className={cn("flex items-center gap-1 rounded px-1.5 py-0.5 font-bold", overdue ? "bg-bad text-ink" : "bg-panel")}><CalendarClock size={12} />{overdue ? "overdue " : ""}{niceDay(lead.follow_up_on)}</span>}
        {tags.map((t) => { const g = refs?.tags.find((x) => x.id === t); return g ? <span key={t} className="rounded px-1.5 py-0.5" style={{ boxShadow: `inset 0 0 0 1.5px ${g.color ?? "#8A8D91"}` }}>#{g.name}</span> : null; })}
        {owner && <span className="ml-auto grid h-6 w-6 place-items-center rounded-full bg-blue font-head text-[11px]" title={owner.display_name}>{owner.display_name.slice(0, 1)}</span>}
      </div>
      {lead.lost_reason && <p className="mt-1.5 text-xs font-bold text-bad">Lost: {lead.lost_reason}</p>}
      {lead.won_order_id && <p className="mt-1.5 text-xs font-bold text-good">Sale #{lead.won_order_id}</p>}
    </div>
  );
}
