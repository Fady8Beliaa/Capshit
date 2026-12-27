"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Minus, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { createClient } from "@/lib/supabase/client";
import { loadCashier } from "@/lib/data";
import { cairoDay, cn, egp, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardTitle } from "@/components/ui/card";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { CapIcon } from "@/components/cap-icon";
import type { CashierState } from "@/lib/types";
import { DeliveryDrawer, MoveSheet } from "./drawer";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, KeyboardSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { ACTION, DONE, NEEDS_REASON, NEXT, OPEN, STATUS, deliveryError, notInstalled, type DStatus, type Delivery, type Refs } from "./types";

type Dash = {
  status: "ok"; open: Record<string, number> | null; today: number;
  period: { created: number; delivered: number; returned: number; cancelled: number; success_rate: number | null; first_try_rate: number | null;
            avg_hours_to_deliver: number | null; fees_charged: number; courier_cost: number };
  by_zone: { zone: string; governorate: string; n: number }[];
  cash_with_couriers: { courier_id: number; courier: string; runs: number; held: number; since: string }[];
  reserved: { item: string; color: string; reserved: number; left: number; available: number }[];
  returns_open: number;
};
type Tab = "board" | "cash" | "dashboard";

export function useDeliveries() {
  const [rows, setRows] = useState<Delivery[] | null>(null);
  const [refs, setRefs] = useState<Refs | null>(null);
  const [error, setError] = useState(""); const [missing, setMissing] = useState(false);
  const load = useCallback(async () => {
    const sb = createClient();
    const [d, r] = await Promise.all([sb.rpc("hq_deliveries", { p_status: null, p_from: null, p_to: null, p_limit: 1000 }), sb.rpc("hq_delivery_refs")]);
    if (notInstalled(d.error) || notInstalled(r.error)) { setMissing(true); return }
    if (d.error || r.error) return setError((d.error ?? r.error)!.message);
    if (d.data?.status !== "ok" || r.data?.status !== "ok") return setError("You're signed out. Sign in again.");
    setRows(d.data.deliveries as Delivery[]); setRefs(r.data as Refs); setError("");
  }, []);
  // live board: realtime on deliveries (+ a 30 s check in case the socket drops)
  const uid = useId();
  useEffect(() => {
    const sb = createClient();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    let ch: ReturnType<typeof sb.channel> | null = null;
    try { ch = sb.channel(`hq-deliveries-${uid}`).on("postgres_changes", { event: "*", schema: "public", table: "deliveries" }, () => load()).subscribe() } catch { ch = null }
    const t = setInterval(() => { if (document.visibilityState === "visible") load() }, 30000);
    return () => { clearInterval(t); if (ch) sb.removeChannel(ch) };
  }, [load, uid]);
  return { rows, refs, error, missing, load };
}

export function NotInstalled() {
  return (
    <Card className="border-yellow/60">
      <h2 className="font-head text-xl">Delivery isn&apos;t switched on yet</h2>
      <p className="mt-1 text-sm text-muted">Run <b className="text-white">24-hq-delivery.sql</b> in Supabase → SQL Editor (staging first), with <b className="text-white">90-verify-numbers.sql</b> before and after. This page works the moment it&apos;s in.</p>
    </Card>
  );
}

export function Toast({ text }: { text: string }) {
  return text ? <div role="status" className="fixed left-1/2 top-20 z-[60] -translate-x-1/2 -rotate-1 rounded-xl border-2 border-ink bg-yellow px-4 py-2.5 font-extrabold text-ink shadow-[4px_4px_0_#000]">{text}</div> : null;
}

export function DeliveryAdmin({ focusId, initialTab, cardId = null }: { focusId: number | null; initialTab: Tab; cardId?: number | null }) {
  const { rows, refs, error, missing, load } = useDeliveries();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [done, setDone] = useState(false);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(focusId);
  // coming from Online orders → Confirmed: show the new card in its column, highlighted for a few seconds
  const [hi, setHi] = useState<number | null>(cardId);
  const scrolled = useRef(false);
  useEffect(() => {
    if (!cardId || scrolled.current || !rows?.some((d) => d.id === cardId)) return;
    scrolled.current = true;
    requestAnimationFrame(() => document.querySelector(`[data-did="${cardId}"]`)?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" }));
    const t = setTimeout(() => setHi(null), 4000);
    return () => clearTimeout(t);
  }, [cardId, rows]);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState("");
  const [dash, setDash] = useState<Dash | null>(null);
  // drag a card to another column = move it to that status (only the valid next steps; reasons / amounts still asked)
  const [dragging, setDragging] = useState<Delivery | null>(null);
  const [pending, setPending] = useState<{ d: Delivery; to: DStatus } | null>(null);
  const [weekAgo] = useState(() => Date.now() - 7 * 864e5);   // the Delivered column shows the last 7 days
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(""), 3000) };

  // the dashboard also fires the "courier holding cash" and "stuck delivery" alerts, so load it when the section opens
  const loadDash = useCallback(async () => {
    const { data, error: e } = await createClient().rpc("hq_delivery_dashboard", { p_from: null, p_to: null });
    if (!e && data?.status === "ok") setDash(data as Dash);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadDash() }, [loadDash]);

  if (missing) return <NotInstalled />;
  const all = rows ?? [];
  const shown = all.filter((d) => !q || [d.ref, d.customer_name, d.phone, d.zone, d.address, d.courier].join(" ").toLowerCase().includes(q.toLowerCase()));
  const current = all.find((d) => d.id === open) ?? null;
  const changed = (m: string) => { flash(m); load(); loadDash() };
  const onDragStart = (e: DragStartEvent) => setDragging(all.find((d) => `d-${d.id}` === e.active.id) ?? null);
  async function onDragEnd(e: DragEndEvent) {
    const d = dragging; setDragging(null);
    const to = typeof e.over?.id === "string" && e.over.id.startsWith("col-") ? (e.over.id.slice(4) as DStatus) : null;
    if (!d || !to || to === d.status) return;
    if (!NEXT[d.status].includes(to)) return flash(`${d.ref}: can't go from ${STATUS[d.status].label} to ${STATUS[to].label}`);
    // a reason, the amount collected or a proof photo: same sheet as the drawer
    if (NEEDS_REASON.includes(to) || to === "delivered") return setPending({ d, to });
    const { data, error: er } = await createClient().rpc("hq_delivery_set_status", { p_id: d.id, p_status: to, p_note: null, p_proof_path: null, p_collected: null, p_collected_method: null });
    if (er || data?.status !== "ok") return flash(er ? "Couldn't move it: " + er.message : deliveryError(data));
    changed(`${d.ref} → ${STATUS[to].label}`);
  }
  const canDrop = (s: DStatus) => !dragging || s === dragging.status || NEXT[dragging.status].includes(s);

  return (
    <div>
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5">
          {([["board", "Board"], ["cash", "Cash"], ["dashboard", "Dashboard"]] as [Tab, string][]).map(([t, l]) => (
            <button key={t} onClick={() => setTab(t)} className={cn("rounded-full border-2 px-4 py-1.5 text-sm font-extrabold", tab === t ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2")}>
              {l}{t === "cash" && dash?.cash_with_couriers.length ? <span className="ml-1 opacity-70">{dash.cash_with_couriers.length}</span> : null}
            </button>
          ))}
        </div>
        <span className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={() => { load(); loadDash() }} aria-label="Refresh"><RefreshCw size={15} /></Button>
          {refs && <Button size="sm" onClick={() => setCreating(true)}><Plus size={16} /> Phone / Instagram order</Button>}
        </span>
      </div>

      {tab === "board" && (<>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ref, name, phone, area, courier…" aria-label="Search deliveries" className="max-w-md" />
          <button onClick={() => setDone(!done)} aria-pressed={done} className={cn("rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold", done ? "border-light bg-light text-ink" : "border-line bg-panel-2")}>
            Done ({all.filter((d) => DONE.includes(d.status)).length})
          </button>
          <Link href="/preorders" className="text-sm font-bold text-light hover:underline">Website orders to deliver →</Link>
        </div>
        {done ? (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {shown.filter((d) => DONE.includes(d.status)).map((d) => <DCard key={d.id} d={d} hi={hi === d.id} onOpen={() => setOpen(d.id)} />)}
            {!shown.some((d) => DONE.includes(d.status)) && <p className="text-muted">Nothing done yet.</p>}
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
            <p className="mb-2 hidden text-xs text-muted sm:block">Drag a card to another column to move it. Tap it for details.</p>
            <div className="board-scroll -mx-1 flex gap-3 overflow-x-auto px-1 pb-3 lg:grid lg:grid-cols-5 lg:overflow-visible">
              {OPEN.map((s) => {
                const col = shown.filter((d) => d.status === s);
                return (
                  <Column key={s} s={s} ok={canDrop(s)} dragging={!!dragging}>
                    <div className="mb-2 flex items-center gap-2 px-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS[s].color }} /><span className="font-extrabold">{STATUS[s].label}</span><span className="text-muted">{col.length}</span></div>
                    <div className="min-h-16 space-y-2">
                      {col.map((d) => <DragCard key={d.id} d={d} hi={hi === d.id} onOpen={() => setOpen(d.id)} />)}
                      {!col.length && <p className="rounded-2xl border-2 border-dashed border-line p-4 text-center text-sm text-muted">Empty</p>}
                    </div>
                  </Column>
                );
              })}
              {/* Delivered: the last 7 days, newest first. Each one is a booked sale; the tag says where its money is. */}
              {(() => {
                const col = shown.filter((d) => d.status === "delivered" && (!d.delivered_at || Date.parse(d.delivered_at) >= weekAgo))
                  .sort((a, b) => (b.delivered_at ?? "").localeCompare(a.delivered_at ?? ""));
                return (
                  <Column s="delivered" ok={canDrop("delivered")} dragging={!!dragging}>
                    <div className="mb-2 flex items-center gap-2 px-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS.delivered.color }} /><span className="font-extrabold">{STATUS.delivered.label}</span><span className="text-muted">{col.length}</span><span className="ml-auto text-xs text-muted">7 days</span></div>
                    <div className="min-h-16 space-y-2">
                      {col.map((d) => <DCard key={d.id} d={d} hi={hi === d.id} onOpen={() => setOpen(d.id)} />)}
                      {!col.length && <p className="rounded-2xl border-2 border-dashed border-line p-4 text-center text-sm text-muted">{dragging ? "Drop here" : "None this week"}</p>}
                    </div>
                  </Column>
                );
              })()}
            </div>
            {dragging && (
              <div className="sticky bottom-3 z-30 mt-2 grid grid-cols-2 gap-2">
                {(["returned", "cancelled"] as DStatus[]).map((s) => <EndZone key={s} s={s} ok={NEXT[dragging.status].includes(s)} />)}
              </div>
            )}
            <DragOverlay dropAnimation={null}>{dragging && <div className="w-[300px] rotate-2 opacity-90"><DCard d={dragging} onOpen={() => {}} /></div>}</DragOverlay>
          </DndContext>
        )}
        {rows && !all.length && <p className="py-6 text-center text-muted">No deliveries yet. Confirm a website order from Online orders, or add a phone / Instagram order.</p>}
      </>)}

      {tab === "cash" && refs && <CashTab dash={dash} refs={refs} onDone={(m) => changed(m)} />}
      {tab === "dashboard" && <DashTab dash={dash} />}

      {pending && refs && <MoveSheet key={pending.d.id + pending.to} d={pending.d} to={pending.to} refs={refs} admin names={new Map((pending.d.lines ?? []).map((l) => [l.item_id, l.item]))}
        onClose={() => setPending(null)} onDone={(m) => { setPending(null); changed(m) }} />}
      {current && refs && <DeliveryDrawer key={current.id + current.status} d={current} refs={refs} admin onClose={() => setOpen(null)} onChanged={(m) => changed(m)} />}
      {creating && refs && <NewOrderSheet refs={refs} onClose={() => setCreating(false)} onDone={(m, id) => { setCreating(false); changed(m); setOpen(id) }} />}
      <Toast text={toast} />
    </div>
  );
}

/** A status column you can drop a card on (dimmed when the move isn't allowed). */
function Column({ s, ok, dragging, children }: { s: DStatus; ok: boolean; dragging: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col-${s}`, disabled: !ok });
  return (
    <div ref={setNodeRef} data-col={s} className={cn("w-[82vw] max-w-[320px] shrink-0 rounded-2xl p-1 transition lg:w-auto lg:max-w-none",
      dragging && !ok && "opacity-40", isOver && ok && "bg-yellow/10 ring-2 ring-yellow")}>{children}</div>
  );
}
/** Drop targets for the end of the road, shown while dragging. */
function EndZone({ s, ok }: { s: DStatus; ok: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col-${s}`, disabled: !ok });
  return (
    <div ref={setNodeRef} data-zone={s} className={cn("grid h-14 place-items-center rounded-2xl border-2 border-dashed text-sm font-extrabold backdrop-blur",
      ok ? "border-light bg-panel/90" : "border-line bg-panel/60 opacity-40", isOver && ok && "border-yellow bg-yellow/20")} style={ok ? { color: STATUS[s].color } : undefined}>
      {ACTION[s] ?? STATUS[s].label}
    </div>
  );
}
function DragCard({ d, onOpen, hi }: { d: Delivery; onOpen: () => void; hi: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `d-${d.id}` });
  return <div ref={setNodeRef} {...attributes} {...listeners} className={cn("touch-manipulation", isDragging && "opacity-30")}><DCard d={d} hi={hi} onOpen={onOpen} /></div>;
}

export function DCard({ d, onOpen, hi = false }: { d: Delivery; onOpen: () => void; hi?: boolean }) {
  const caps = (d.lines ?? []).reduce((a, l) => a + l.qty, 0);
  return (
    <button onClick={onOpen} data-ref={d.ref} data-did={d.id} aria-current={hi || undefined}
      className={cn("block w-full rounded-2xl border-2 bg-panel p-3 text-left transition-shadow hover:border-light", hi ? "border-yellow shadow-[0_0_0_4px_rgba(252,252,98,.35)]" : d.status === "failed" ? "border-bad" : "border-line")}>
      <div className="flex items-center gap-2">
        <span className="rounded-lg bg-yellow px-2 py-0.5 font-head text-sm text-ink">{d.ref}</span>
        {d.status === "failed" && <Badge color="#FF6B6B">Failed{d.attempts > 1 ? ` ×${d.attempts - (d.status === "failed" ? 0 : 1)}` : ""}</Badge>}
        {DONE.includes(d.status) && <Badge color={STATUS[d.status].color}>{STATUS[d.status].label}</Badge>}
        {d.status === "delivered" && (/courier/i.test(d.collected_method ?? "") && !d.settlement_id
          ? <Badge color="#FCFC62">Cash with courier</Badge>
          : <Badge color="#86D97A">{d.payment_timing === "prepaid" ? "Paid" : "Money in"}{d.collected_method && !/courier/i.test(d.collected_method) ? ` · ${d.collected_method}` : ""}</Badge>)}
        <span className="ml-auto font-head text-yellow">{egp(d.payment_timing === "prepaid" ? 0 : d.to_collect)}</span>
      </div>
      <div className="mt-1.5 font-extrabold">{d.customer_name}</div>
      <div className="text-sm text-light">{d.zone ?? "No area"}</div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {(d.lines ?? []).map((l) => <span key={l.item_id} className="flex items-center gap-1 rounded-md bg-panel-2 px-1.5 py-0.5 text-xs"><CapIcon color={l.color} size={16} />{l.qty}× {l.item}</span>)}
      </div>
      <div className="mt-1.5 text-xs text-muted">
        {caps} cap{caps === 1 ? "" : "s"} · {d.courier ?? "no courier"}{d.scheduled_for ? ` · ${niceDay(d.scheduled_for)}` : ""}{d.attempts ? ` · try ${d.attempts}` : ""}
        {d.payment_timing === "prepaid" ? " · prepaid" : ""}
      </div>
      {d.status === "failed" && d.last_fail_reason && <div className="mt-1 text-xs font-bold text-bad">{d.last_fail_reason}</div>}
    </button>
  );
}

/** New phone / Instagram order: caps with price + qty, area, address, source, method, courier. */
function NewOrderSheet({ refs, onClose, onDone }: { refs: Refs; onClose: () => void; onDone: (m: string, id: number) => void }) {
  const [st, setSt] = useState<CashierState | null>(null);
  const [lines, setLines] = useState<{ item: number; qty: number; price: number }[]>([]);
  const [name, setName] = useState(""); const [phone, setPhone] = useState("");
  const [gov, setGov] = useState<"Cairo" | "Giza">("Cairo"); const [zone, setZone] = useState("");
  const [address, setAddress] = useState(""); const [landmark, setLandmark] = useState(""); const [maps, setMaps] = useState(""); const [slot, setSlot] = useState("");
  const [source, setSource] = useState(""); const [method, setMethod] = useState(String(refs.methods.find((m) => !m.archived && m.kind === "in_house")?.id ?? ""));
  const [courier, setCourier] = useState(""); const [date, setDate] = useState(cairoDay());
  const [fee, setFee] = useState(""); const [timing, setTiming] = useState<"cod" | "prepaid">("cod"); const [payId, setPayId] = useState(""); const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  useEffect(() => { loadCashier().then((s) => { setSt(s); const ig = s.sources.find((x) => x.name.toLowerCase() === "instagram"); if (ig) setSource(String(ig.id)) }).catch(() => setError("Couldn't load the caps.")) }, []);
  const items = useMemo(() => st?.items ?? [], [st]);
  const names = useMemo(() => new Map(items.map((i) => [i.id, i.name])), [items]);
  const zones = refs.zones.filter((z) => !z.archived && z.governorate === gov);
  const pickup = refs.methods.find((m) => String(m.id) === method)?.kind === "pickup";
  const flat = refs.settings?.delivery_fee_mode === "flat" ? Number(refs.settings.delivery_flat_fee) : null;
  const suggestedFee = refs.settings?.delivery_fee_mode === "free" ? 0 : flat ?? (refs.zones.find((z) => String(z.id) === zone)?.fee ?? 0);
  const capsTotal = lines.reduce((a, l) => a + l.qty * l.price, 0);
  const feeNum = fee === "" ? suggestedFee : Number(fee);

  async function save() {
    setError("");
    if (name.trim().length < 2) return setError("Add the name.");
    if (phone.replace(/\D/g, "").length < 10) return setError("Check the phone number.");
    if (!lines.length) return setError("Add at least one cap.");
    if (!pickup && (!zone || address.trim().length < 8)) return setError("Pick the area and write the address (8+ characters).");
    if (timing === "prepaid" && !payId) return setError("How did they pay?");
    setBusy(true);
    const { data, error: e } = await createClient().rpc("hq_delivery_create", {
      p_name: name.trim(), p_phone: phone, p_zone_id: zone ? Number(zone) : null, p_address: address.trim() || null,
      p_lines: lines.map((l) => ({ item_id: l.item, qty: l.qty, price: l.price })), p_method_id: Number(method), p_source_id: Number(source),
      p_landmark: landmark.trim() || null, p_maps_url: maps.trim() || null, p_slot: slot.trim() || null, p_courier_id: courier ? Number(courier) : null,
      p_scheduled_for: date || null, p_fee: Math.round(feeNum || 0), p_payment_timing: timing, p_pay_method_id: timing === "prepaid" ? Number(payId) : null, p_note: note.trim() || null,
    });
    setBusy(false);
    if (e) return setError("Couldn't save: " + e.message);
    if (data?.status !== "ok") return setError(deliveryError(data, names));
    onDone(`${data.ref} created · caps reserved`, data.delivery_id);
  }

  return (
    <Sheet open onClose={onClose} title="🛵 Phone / Instagram order">
      <div className="grid grid-cols-2 gap-2">
        <div><Label htmlFor="nn">Name *</Label><Input id="nn" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
        <div><Label htmlFor="np">Phone *</Label><Input id="np" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01xxxxxxxxx" /></div>
      </div>
      <Label>Caps *</Label>
      <div className="flex flex-wrap gap-2">
        {items.map((it) => {
          const inL = lines.find((l) => l.item === it.id);
          return (
            <button key={it.id} type="button" onClick={() => inL ? null : setLines([...lines, { item: it.id, qty: 1, price: it.price }])} disabled={it.left < 1}
              className={cn("flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-sm font-extrabold disabled:opacity-40", inL ? "border-yellow bg-yellow/15" : "border-line bg-panel-2")}>
              <CapIcon color={it.color} size={18} />{it.name}<span className="text-muted">{it.left}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-2 space-y-2">
        {lines.map((l, i) => { const it = items.find((x) => x.id === l.item)!; return (
          <div key={l.item} className="flex items-center gap-2 rounded-xl border-2 border-line bg-panel-2 p-2">
            <CapIcon color={it.color} size={24} /><span className="min-w-0 flex-1 truncate font-bold">{it.name}</span>
            <Button type="button" variant="outline" size="icon" onClick={() => setLines(lines.map((x, j) => j === i ? { ...x, qty: Math.max(1, x.qty - 1) } : x))} aria-label="One less"><Minus size={16} /></Button>
            <span className="w-6 text-center font-head">{l.qty}</span>
            <Button type="button" variant="outline" size="icon" onClick={() => setLines(lines.map((x, j) => j === i ? { ...x, qty: Math.min(it.left, x.qty + 1) } : x))} aria-label="One more"><Plus size={16} /></Button>
            <Input type="number" min={0} value={l.price} onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, price: Math.max(0, Math.round(Number(e.target.value) || 0)) } : x))} className="h-10 w-20 text-right" aria-label={`${it.name} price`} />
            <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="p-1 text-muted hover:text-bad" aria-label={`Remove ${it.name}`}><Trash2 size={16} /></button>
          </div>); })}
      </div>
      <Label>Method</Label>
      <Chips options={refs.methods.filter((m) => !m.archived).map((m) => ({ value: String(m.id), label: m.name }))} value={method} onChange={(v) => setMethod(v as string || method)} size="sm" />
      {!pickup && (<>
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <div><Label>City</Label><Chips options={[{ value: "Cairo", label: "Cairo" }, { value: "Giza", label: "Giza" }]} value={gov} onChange={(v) => { if (v) { setGov(v as "Cairo" | "Giza"); setZone("") } }} size="sm" /></div>
          <div><Label htmlFor="nz">Area *</Label><Select id="nz" value={zone} onChange={(e) => setZone(e.target.value)}><option value="">Pick…</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</Select></div>
        </div>
        <Label htmlFor="na">Address *</Label><Input id="na" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} placeholder="street, building, floor, apartment" />
        <div className="grid grid-cols-2 gap-2">
          <div><Label htmlFor="nl">Landmark</Label><Input id="nl" value={landmark} onChange={(e) => setLandmark(e.target.value)} maxLength={150} /></div>
          <div><Label htmlFor="ns">Best time</Label><Input id="ns" value={slot} onChange={(e) => setSlot(e.target.value)} maxLength={60} /></div>
        </div>
        <Label htmlFor="nm">Google Maps link</Label><Input id="nm" value={maps} onChange={(e) => setMaps(e.target.value)} placeholder="https://…" />
      </>)}
      <div className="grid grid-cols-2 gap-2">
        <div><Label htmlFor="nsrc">Source</Label><Select id="nsrc" value={source} onChange={(e) => setSource(e.target.value)}>
          {(st?.sources ?? []).filter((s) => !s.needs_event).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></div>
        <div><Label htmlFor="nc">Courier</Label><Select id="nc" value={courier} onChange={(e) => setCourier(e.target.value)}>
          <option value="">Later</option>{refs.couriers.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>
        <div><Label htmlFor="ndt">Date</Label><Input id="ndt" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div><Label htmlFor="nf">Delivery fee</Label><Input id="nf" type="number" min={0} value={fee} onChange={(e) => setFee(e.target.value)} placeholder={String(suggestedFee)} /></div>
      </div>
      <Label>Payment</Label>
      <Chips options={[{ value: "cod", label: "Cash on delivery" }, { value: "prepaid", label: "Prepaid" }]} value={timing} onChange={(v) => v && setTiming(v as "cod" | "prepaid")} size="sm" />
      {timing === "prepaid" && <Chips className="mt-2" size="sm" options={refs.pay_methods.map((p) => ({ value: String(p.id), label: p.name }))} value={payId} onChange={(v) => setPayId(v as string)} />}
      <Label htmlFor="nn2">Note</Label><Textarea id="nn2" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      <div className="sticky bottom-0 -mx-5 mt-5 border-t-2 border-line bg-panel px-5 pt-4">
        {error && <p role="alert" className="mb-3 font-bold text-bad">{error}</p>}
        <div className="mb-3 flex items-baseline justify-between"><span className="text-muted">Caps {egp(capsTotal)} + fee {egp(feeNum)}</span><span className="font-head text-3xl text-yellow">{egp(capsTotal + (feeNum || 0))} <small className="text-base">EGP</small></span></div>
        <Button size="lg" className="w-full" onClick={save} disabled={busy || !st}>{busy ? "Saving…" : "CREATE + RESERVE CAPS"}</Button>
      </div>
    </Sheet>
  );
}

/** Cash the couriers collected and haven't handed over yet. */
function CashTab({ dash, refs, onDone }: { dash: Dash | null; refs: Refs; onDone: (m: string) => void }) {
  const [settle, setSettle] = useState<Dash["cash_with_couriers"][number] | null>(null);
  const [result, setResult] = useState<{ courier: string; difference: number } | null>(null);
  const rows = dash?.cash_with_couriers ?? [];
  return (
    <div>
      {result && (
        <div className={cn("mb-3 rounded-2xl border-2 p-3 font-bold", result.difference === 0 ? "border-good bg-good/10 text-good" : "border-bad bg-bad/10 text-bad")} role="status">
          {result.courier} settled. {result.difference === 0 ? "Everything matches ✓" : `Difference: ${result.difference > 0 ? "+" : ""}${egp(result.difference)} EGP`}
        </div>
      )}
      {!rows.length && <Card><p className="text-muted">No cash with couriers right now. When a courier delivers and collects cash, it shows here until they hand it over.</p></Card>}
      <div className="grid gap-3 sm:grid-cols-2">
        {rows.map((r) => (
          <Card key={r.courier_id} data-courier={r.courier}>
            <div className="flex items-baseline justify-between"><span className="font-head text-xl">{r.courier}</span><span className="font-head text-2xl text-yellow">{egp(r.held)} <small className="text-sm">EGP</small></span></div>
            <p className="text-sm text-muted">{r.runs} run{r.runs === 1 ? "" : "s"} not settled · since {niceDay(cairoDay(r.since))}</p>
            <Button className="mt-3 w-full" onClick={() => { setResult(null); setSettle(r) }}>Settle</Button>
          </Card>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">This money sits in the “with couriers” payment method on the Money page until it&apos;s settled.</p>
      {settle && <SettleSheet row={settle} refs={refs} onClose={() => setSettle(null)} onDone={(diff) => { setResult({ courier: settle.courier, difference: diff }); setSettle(null); onDone(`${settle.courier} settled`) }} />}
    </div>
  );
}

function SettleSheet({ row, refs, onClose, onDone }: { row: Dash["cash_with_couriers"][number]; refs: Refs; onClose: () => void; onDone: (diff: number) => void }) {
  const pay = refs.couriers.find((c) => c.id === row.courier_id)?.pay_per_run ?? 0;
  const [kept, setKept] = useState(String(pay * row.runs));
  const [handed, setHanded] = useState(String(Math.round(row.held - pay * row.runs)));
  const cash = refs.pay_methods.find((p) => p.name.toLowerCase() === "cash");
  const [to, setTo] = useState(cash ? String(cash.id) : "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const diff = Math.round((Number(handed) || 0) + (Number(kept) || 0) - row.held);
  async function save() {
    if (!to) return setError("Where did the money go?");
    setBusy(true); setError("");
    const { data, error: e } = await createClient().rpc("hq_courier_settle", { p_courier_id: row.courier_id, p_handed: Number(handed) || 0, p_to_method_id: Number(to), p_fee_kept: Number(kept) || 0, p_note: note.trim() || null });
    setBusy(false);
    if (e) return setError("Couldn't save: " + e.message);
    if (data?.status !== "ok") return setError(deliveryError(data));
    onDone(Number(data.difference));
  }
  return (
    <Sheet open onClose={onClose} title={`💵 Settle · ${row.courier}`}>
      <p className="text-muted">Holding <b className="text-white">{egp(row.held)} EGP</b> from {row.runs} run{row.runs === 1 ? "" : "s"}.</p>
      <div className="grid grid-cols-2 gap-2">
        <div><Label htmlFor="sh">Handed over (EGP) *</Label><Input id="sh" type="number" min={0} value={handed} onChange={(e) => setHanded(e.target.value)} className="font-head text-xl" /></div>
        <div><Label htmlFor="sk">Courier pay kept</Label><Input id="sk" type="number" min={0} value={kept} onChange={(e) => setKept(e.target.value)} /></div>
      </div>
      <Label>Where did the money go? *</Label>
      <Chips options={refs.pay_methods.map((p) => ({ value: String(p.id), label: p.name }))} value={to} onChange={(v) => setTo(v as string)} />
      <Label htmlFor="sn">Note</Label><Input id="sn" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      <p className={cn("mt-3 font-bold", diff === 0 ? "text-good" : "text-bad")}>{diff === 0 ? "Matches ✓" : `Difference ${diff > 0 ? "+" : ""}${egp(diff)} EGP`}</p>
      {error && <p role="alert" className="mt-2 font-bold text-bad">{error}</p>}
      <Button size="lg" className="mt-4 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : "SETTLE"}</Button>
    </Sheet>
  );
}

function DashTab({ dash }: { dash: Dash | null }) {
  if (!dash) return <p className="text-muted">Loading…</p>;
  const p = dash.period, open = dash.open ?? {};
  const tiles: [string, string | number][] = [
    ["Confirmed", open.confirmed ?? 0], ["Processing", open.processing ?? 0], ["Out now", open.out_for_delivery ?? 0], ["Failed", open.failed ?? 0],
    ["Today's runs", dash.today], ["Success rate", p.success_rate == null ? "–" : p.success_rate + "%"], ["First try", p.first_try_rate == null ? "–" : p.first_try_rate + "%"],
    ["Avg hours", p.avg_hours_to_deliver ?? "–"], ["Fees charged", egp(p.fees_charged)], ["Courier cost", egp(p.courier_cost)],
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {tiles.map(([k, v]) => (
          <div key={k} className="rounded-2xl border-2 border-line bg-panel p-3"><div className="font-head text-2xl text-yellow">{v}</div><div className="text-xs font-extrabold uppercase tracking-wide text-muted">{k}</div></div>
        ))}
      </div>
      <p className="text-xs text-muted">Last 30 days: {p.created} created · {p.delivered} delivered · {p.returned} returned · {p.cancelled} cancelled.</p>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardTitle>Deliveries by area</CardTitle>
          {!dash.by_zone.length ? <p className="text-sm text-muted">Nothing yet.</p> : (
            <div style={{ height: Math.max(120, dash.by_zone.length * 34) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dash.by_zone} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke="#2a2c31" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fill: "#9aa0a6", fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="zone" width={150} tick={{ fill: "#ffffff", fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: "rgba(255,255,255,.05)" }} contentStyle={{ background: "#18191c", border: "2px solid #2a2c31", borderRadius: 12 }} formatter={(v) => [v, "deliveries"]} />
                  <Bar dataKey="n" fill="#338ced" radius={[0, 4, 4, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>)}
        </Card>
        <Card>
          <CardTitle>Caps reserved for deliveries</CardTitle>
          {!dash.reserved.length ? <p className="text-sm text-muted">Nothing reserved.</p> : (
            <table className="w-full text-sm"><thead><tr className="text-left text-muted"><th className="py-1">Cap</th><th className="text-right">Left</th><th className="text-right">Reserved</th><th className="text-right">Free</th></tr></thead>
              <tbody>{dash.reserved.map((r) => (
                <tr key={r.item} className="border-t border-line"><td className="py-1.5"><span className="flex items-center gap-1.5"><CapIcon color={r.color} size={18} />{r.item}</span></td>
                  <td className="text-right">{r.left}</td><td className="text-right text-yellow">{r.reserved}</td><td className={cn("text-right font-bold", r.available <= 0 && "text-bad")}>{r.available}</td></tr>))}
              </tbody></table>)}
          <Link href="/returns" className="mt-4 inline-flex items-center gap-2 rounded-xl border-2 border-line px-3 py-2 text-sm font-bold hover:border-light">
            ↩︎ Open returns <span className="font-head text-yellow">{dash.returns_open}</span>
          </Link>
        </Card>
      </div>
    </div>
  );
}
