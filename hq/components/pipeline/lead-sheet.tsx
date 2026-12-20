"use client";
import { useEffect, useState } from "react";
import { ImagePlus, MessageSquare, Phone, StickyNote, CalendarClock } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { live, openFile, setTags, uploadFile, type Refs } from "@/lib/admin-data";
import { cairoDay, cairoTime, cn, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import type { Lead, LeadActivity, Stage } from "./types";

const ACT: Record<LeadActivity["kind"], { label: string; icon: React.ElementType }> = {
  note: { label: "Note", icon: StickyNote }, call: { label: "Call", icon: Phone }, message: { label: "Message", icon: MessageSquare },
  follow_up: { label: "Follow-up", icon: CalendarClock }, stage_change: { label: "Moved", icon: CalendarClock },
};

export function LeadSheet({ boardId, lead, stages, refs, tags, onClose, onDone, onMove }: {
  boardId: number; lead?: Lead; stages: Stage[]; refs: Refs; tags: number[];
  onClose: () => void; onDone: (m: string) => void; onMove: (l: Lead, s: Stage) => void;
}) {
  const [f, setF] = useState({
    name: lead?.name ?? "", phone: lead?.phone ?? "", instagram: lead?.instagram ?? "", source_id: lead?.source_id ? String(lead.source_id) : "",
    request: lead?.request ?? "", qty: lead?.qty ? String(lead.qty) : "", quoted_value: lead?.quoted_value != null ? String(lead.quoted_value) : "",
    deposit: lead?.deposit ? String(lead.deposit) : "", due_date: lead?.due_date ?? "", follow_up_on: lead?.follow_up_on ?? "", owner_id: lead?.owner_id ?? "",
  });
  const [picked, setPicked] = useState<string[]>(tags.map(String));
  const [acts, setActs] = useState<LeadActivity[]>([]);
  const [actKind, setActKind] = useState<"note" | "call" | "message" | "follow_up">("note"); const [actBody, setActBody] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const firstOpen = stages.find((s) => s.outcome === "open") ?? stages[0];

  useEffect(() => {
    if (!lead) return;
    createClient().from("lead_activities").select("*").eq("lead_id", lead.id).order("created_at", { ascending: false }).limit(200)
      .then(({ data }) => setActs((data ?? []) as LeadActivity[]));
  }, [lead]);

  async function save() {
    setError("");
    if (!f.name.trim()) return setError("Customer name is required.");
    const num = (v: string) => (v === "" ? null : Number(v));
    const row = {
      name: f.name.trim(), phone: f.phone.trim() || null, instagram: f.instagram.trim() || null, source_id: f.source_id ? Number(f.source_id) : null,
      request: f.request.trim() || null, qty: num(f.qty), quoted_value: num(f.quoted_value), deposit: num(f.deposit) ?? 0,
      due_date: f.due_date || null, follow_up_on: f.follow_up_on || null, owner_id: f.owner_id || null,
    };
    setBusy(true);
    const sb = createClient();
    const res = lead
      ? await sb.from("leads").update(row).eq("id", lead.id).select("id").single()
      : await sb.from("leads").insert({ ...row, pipeline_id: boardId, stage_id: firstOpen.id }).select("id").single();
    if (res.error || !res.data) { setBusy(false); return setError(res.error?.message.includes("check") ? "Check the numbers." : res.error?.message ?? "Couldn't save."); }
    try { await setTags("lead", res.data.id, picked.map(Number)); } catch (e) { setBusy(false); return setError(e instanceof Error ? e.message : "Tags didn't save."); }
    setBusy(false);
    onDone(lead ? `${row.name} saved ✓` : `${row.name} added to ${firstOpen.name} ✓`);
  }

  async function addActivity() {
    if (!lead || !actBody.trim()) return;
    const { error: e } = await createClient().from("lead_activities").insert({ lead_id: lead.id, kind: actKind, body: actBody.trim() });
    if (e) return setError(e.message);
    setActBody("");
    const { data } = await createClient().from("lead_activities").select("*").eq("lead_id", lead.id).order("created_at", { ascending: false }).limit(200);
    setActs((data ?? []) as LeadActivity[]);
  }

  async function addImage(file: File) {
    if (!lead) return;
    setBusy(true); setError("");
    try {
      const path = await uploadFile(file, "leads");
      const { error: e } = await createClient().from("leads").update({ image_paths: [...(lead.image_paths ?? []), path] }).eq("id", lead.id);
      if (e) throw new Error(e.message);
      onDone("Image added ✓");
    } catch (e) { setError(e instanceof Error ? e.message : "Upload failed."); }
    setBusy(false);
  }

  const stageName = (id: number | null) => stages.find((s) => s.id === id)?.name ?? "?";
  const member = (id: string | null) => refs.members.find((m) => m.id === id)?.display_name ?? "—";
  const current = stages.find((s) => s.id === lead?.stage_id);

  return (
    <Sheet open onClose={onClose} title={lead ? `📋 ${lead.name}` : "📋 New lead"}>
      {lead && (
        <>
          <Label>Stage</Label>
          <Chips size="sm" options={stages.map((s) => ({ value: String(s.id), label: s.name + (s.outcome !== "open" ? ` (${s.outcome})` : ""), color: s.color ?? undefined }))}
            value={String(lead.stage_id)} onChange={(v) => { const s = stages.find((x) => String(x.id) === v); if (s) onMove(lead, s); }} />
          {current?.outcome === "won" && lead.won_order_id && <p className="mt-1 text-sm font-bold text-good">Won · sale #{lead.won_order_id}</p>}
          {current?.outcome === "lost" && <p className="mt-1 text-sm font-bold text-bad">Lost: {lead.lost_reason}</p>}
        </>
      )}
      <Label htmlFor="ln">Customer name *</Label><Input id="ln" value={f.name} maxLength={80} onChange={set("name")} />
      <div className="grid grid-cols-2 gap-3">
        <div><Label htmlFor="lp">Phone</Label><Input id="lp" value={f.phone} maxLength={30} inputMode="tel" onChange={set("phone")} /></div>
        <div><Label htmlFor="li">Instagram</Label><Input id="li" value={f.instagram} maxLength={60} onChange={set("instagram")} placeholder="@handle" /></div>
      </div>
      <Label htmlFor="ls">Source</Label>
      <Select id="ls" value={f.source_id} onChange={set("source_id")}><option value="">—</option>{live(refs.sources).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
      <Label htmlFor="lr">Request</Label><Textarea id="lr" value={f.request} maxLength={2000} onChange={set("request")} placeholder="What they want: caps, design, colors…" />
      <div className="grid grid-cols-3 gap-3">
        <div><Label htmlFor="lq">Pieces</Label><Input id="lq" type="number" min={1} value={f.qty} onChange={set("qty")} /></div>
        <div><Label htmlFor="lv">Quoted (EGP)</Label><Input id="lv" type="number" min={0} value={f.quoted_value} onChange={set("quoted_value")} /></div>
        <div><Label htmlFor="ld">Deposit (EGP)</Label><Input id="ld" type="number" min={0} value={f.deposit} onChange={set("deposit")} /></div>
        <div><Label htmlFor="ldue">Due date</Label><Input id="ldue" type="date" value={f.due_date} onChange={set("due_date")} /></div>
        <div><Label htmlFor="lf">Follow up on</Label><Input id="lf" type="date" value={f.follow_up_on} onChange={set("follow_up_on")} /></div>
        <div><Label htmlFor="lo">Owner</Label><Select id="lo" value={f.owner_id} onChange={set("owner_id")}><option value="">—</option>{refs.members.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select></div>
      </div>
      <p className="mt-1 text-xs text-muted">The deposit is a note on the card for now; it isn&apos;t counted as money in.</p>
      {!!live(refs.tags).length && <><Label>Tags</Label><Chips multi size="sm" options={live(refs.tags).map((t) => ({ value: String(t.id), label: t.name, color: t.color ?? undefined }))} value={picked} onChange={(v) => setPicked(v as string[])} /></>}
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : lead ? "SAVE" : "ADD LEAD"}</Button>

      {lead && (
        <>
          <div className="mt-6 border-t-2 border-line pt-3">
            <h3 className="font-head text-lg">Reference images</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {(lead.image_paths ?? []).map((p, i) => <Button key={p} size="sm" variant="outline" onClick={() => openFile(p).catch((e) => setError(e.message))}>Image {i + 1}</Button>)}
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-2 border-dashed border-line px-3 py-2 text-sm font-bold text-light">
                <ImagePlus size={16} /> Add<input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && addImage(e.target.files[0])} />
              </label>
            </div>
          </div>
          <div className="mt-6 border-t-2 border-line pt-3">
            <h3 className="font-head text-lg">Timeline</h3>
            <Chips size="sm" options={(["note", "call", "message", "follow_up"] as const).map((k) => ({ value: k, label: ACT[k].label }))} value={actKind} onChange={(v) => v && setActKind(v as typeof actKind)} />
            <div className="mt-2 flex gap-2">
              <Input value={actBody} maxLength={2000} onChange={(e) => setActBody(e.target.value)} placeholder="What happened?" onKeyDown={(e) => e.key === "Enter" && addActivity()} aria-label="Timeline entry" />
              <Button variant="blue" onClick={addActivity}>Add</Button>
            </div>
            <div className="mt-3 space-y-2">
              {acts.map((a) => { const A = ACT[a.kind]; return (
                <div key={a.id} className="flex gap-2.5 text-sm">
                  <A.icon size={16} className="mt-0.5 shrink-0 text-light" />
                  <div className="min-w-0"><div className={cn("font-bold", a.kind === "stage_change" && "text-light")}>
                    {a.kind === "stage_change" ? `${stageName(a.from_stage)} → ${stageName(a.to_stage)}` : a.body}</div>
                    <div className="text-xs text-muted">{A.label} · {member(a.created_by)} · {niceDay(cairoDay(a.created_at))}, {cairoTime(a.created_at)}</div></div>
                </div>); })}
              {!acts.length && <p className="text-sm text-muted">Nothing yet.</p>}
            </div>
          </div>
        </>
      )}
    </Sheet>
  );
}

export function LostSheet({ lead, to, onClose, onDone }: { lead: Lead; to: Stage; onClose: () => void; onDone: (m: string) => void }) {
  const REASONS = ["Too expensive", "No reply", "Timing", "Other"];
  const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function save() {
    if (!reason.trim()) return setError("Pick or type a reason.");
    setBusy(true);
    const { error: e } = await createClient().from("leads").update({ stage_id: to.id, lost_reason: reason.trim() }).eq("id", lead.id);
    setBusy(false);
    if (e) return setError(e.message);
    onDone(`${lead.name} marked lost`);
  }
  return (
    <Sheet open onClose={onClose} title={`✗ Lost: ${lead.name}`}>
      <Label>Why? *</Label>
      <Chips options={REASONS.map((r) => ({ value: r, label: r }))} value={REASONS.includes(reason) ? reason : ""} onChange={(v) => setReason(v === "Other" ? "" : (v as string))} />
      <Input className="mt-2" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Or type the reason" aria-label="Lost reason" />
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button variant="danger" size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "…" : "MARK LOST"}</Button>
    </Sheet>
  );
}
