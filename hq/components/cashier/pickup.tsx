"use client";
import { useEffect, useMemo, useState } from "react";
import { PackageCheck, Search, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { reservedMessage } from "@/lib/data";
import { cairoDay, cn, egp, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { CapIcon } from "@/components/cap-icon";
import { sellError } from "./checkout";
import type { CashierState } from "@/lib/types";
import type { PO } from "@/components/preorders/types";

type Line = { item_id: number; item: string; color: string; qty: number; price: string; left: number };

/** Find an open pre-order by its PO- code or phone, then turn it into a sale. */
export function Pickup({ st, initial, onDone }: { st: CashierState; initial?: string | null; onDone: (msg: string) => void }) {
  const [q, setQ] = useState(initial ?? "");
  const [results, setResults] = useState<PO[] | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [sell, setSell] = useState<PO | null>(null);

  async function find(query = q) {
    const v = query.trim();
    if (v.length < 5) return setMsg("Type the PO- code or the phone number.");
    setBusy(true); setMsg("");
    const { data, error } = await createClient().rpc("hq_preorder_lookup", { p_query: v });
    setBusy(false);
    if (error) return setMsg(error.message);
    if (data?.status !== "ok") return setMsg("Type the full PO- code or phone number.");
    setResults(data.results as PO[]);
    if (!data.results.length) setMsg("No open online order with that code or phone (fulfilled and cancelled ones don't show).");
  }
  // opened from the Pre-orders page with ?po=…
  // eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect
  useEffect(() => { if (initial) find(initial); }, [initial]);

  return (
    <section className="mb-5 rounded-2xl border-2 border-line bg-panel p-4">
      <div className="flex items-center gap-2 font-head text-lg"><PackageCheck size={20} className="text-yellow" /> Online order pickup</div>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); find(); }}>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="PO-XXXXX or phone" autoCapitalize="characters" aria-label="Online order code or phone" />
        <Button type="submit" variant="blue" disabled={busy}><Search size={17} /> Find</Button>
      </form>
      {msg && <p className="mt-2 text-sm font-bold text-muted">{msg}</p>}
      {results?.map((p) => {
        const tba = p.lines.some((l) => l.unit_price == null);
        return (
          <div key={p.id} className="mt-3 rounded-xl bg-panel-2 p-3">
            <div className="flex flex-wrap items-center gap-2"><span className="font-head text-yellow">{p.ref}</span><span className="font-extrabold">{p.name}</span>
              <span className="text-sm text-muted">{p.phone}{p.instagram ? ` · ${p.instagram}` : ""} · {niceDay(cairoDay(p.created_at))}</span></div>
            <div className="mt-2 flex flex-wrap gap-2">
              {p.lines.map((l) => <span key={l.item_id} className={cn("flex items-center gap-1.5 rounded-lg bg-panel px-2 py-1 text-sm", (l.left ?? 0) < l.qty && "ring-2 ring-bad")}>
                <CapIcon color={l.color} size={18} />{l.qty}× {l.item} <span className="text-muted">· {l.unit_price == null ? "TBA" : egp(l.unit_price)} · {l.left ?? 0} left</span></span>)}
            </div>
            {p.promo_code && <p className="mt-1.5 text-sm">🎟 {p.promo_code} (marked used when you save)</p>}
            {p.note && <p className="mt-1.5 text-sm text-muted">“{p.note}”</p>}
            <Button className="mt-2.5" onClick={() => setSell(p)}>Complete sale{tba ? " (set the TBA price)" : ""}</Button>
          </div>
        );
      })}
      {sell && <PickupSheet key={sell.id} po={sell} st={st} onClose={() => setSell(null)} onDone={(m) => { setSell(null); setResults(null); setQ(""); onDone(m); }} />}
    </section>
  );
}

function PickupSheet({ po, st, onClose, onDone }: { po: PO; st: CashierState; onClose: () => void; onDone: (msg: string) => void }) {
  const [lines, setLines] = useState<Line[]>(() => po.lines.map((l) => ({ item_id: l.item_id, item: l.item, color: l.color, qty: Math.min(l.qty, Math.max(l.left ?? 0, 0)) || l.qty, price: l.unit_price == null ? "" : String(l.unit_price), left: l.left ?? 0 })));
  const online = st.sources.find((s) => s.name.toLowerCase() === "online shop");
  const [source, setSource] = useState(online ? String(online.id) : "");
  const activeEvent = st.events.find((e) => e.status === "active");
  const [event, setEvent] = useState(activeEvent ? String(activeEvent.id) : "");
  const [pay, setPay] = useState("");
  const [note, setNote] = useState(`Online order ${po.ref}`);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const names = useMemo(() => new Map(st.items.map((s) => [s.id, s.name])), [st]);
  const needEvent = !!st.sources.find((s) => String(s.id) === source)?.needs_event;
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const total = lines.reduce((t, l) => t + l.qty * (Number(l.price) || 0), 0);

  async function save() {
    setError("");
    if (!lines.length) return setError("No caps left in this sale. Cancel the order on the Online orders page instead.");
    if (lines.some((l) => l.price === "" || !Number.isInteger(Number(l.price)) || Number(l.price) < 0)) return setError("Every cap needs a whole-EGP price (set the TBA ones).");
    if (lines.some((l) => l.qty > l.left)) return setError("Not enough stock for one of the caps. Lower it or remove it.");
    if (!source) return setError("Pick a source.");
    if (needEvent && !event) return setError("Pick the event.");
    if (!pay) return setError("Pick a payment method.");
    setBusy(true);
    const { data, error: e } = await createClient().rpc("hq_fulfill_preorder", {
      p_id: po.id, p_lines: lines.map((l) => ({ item_id: l.item_id, qty: l.qty, price: Number(l.price) })),
      p_source_id: Number(source), p_pay_method_id: Number(pay), p_event_id: needEvent && event ? Number(event) : null, p_note: note.trim() || null,
    });
    setBusy(false);
    if (e) return setError(reservedMessage(e.message) ?? "Couldn't save: " + e.message);
    if (data?.status === "ok") return onDone(`${po.ref} picked up ✓ · ${egp(data.total)} EGP${data.promo_used ? " · game code used" : ""}`);
    if (data?.status === "already_fulfilled") return setError("Already picked up.");
    if (data?.status === "already_cancelled") return setError("This order was cancelled.");
    if (data?.status === "has_delivery") return setError("This order is set up for delivery: the courier run books the sale. Change it from Delivery.");
    setError(sellError(data, names));
  }

  return (
    <Sheet open onClose={onClose} title={`📦 ${po.ref} · ${po.name}`}>
      <div className="space-y-2.5">
        {lines.map((l, i) => (
          <div key={l.item_id} className="rounded-2xl border-2 border-line bg-panel-2 p-3">
            <div className="flex items-center gap-2.5"><CapIcon color={l.color} size={28} /><span className="font-extrabold">{l.item}</span>
              <span className={cn("text-xs", l.qty > l.left ? "font-bold text-bad" : "text-muted")}>{l.left} left</span>
              <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="ml-auto p-1.5 text-muted hover:text-bad" aria-label={`Remove ${l.item}`}><Trash2 size={18} /></button></div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div><Label htmlFor={`pq${i}`}>Qty</Label><Input id={`pq${i}`} type="number" min={1} max={20} value={l.qty} onChange={(e) => set(i, { qty: Math.max(1, Math.round(Number(e.target.value) || 1)) })} /></div>
              <div><Label htmlFor={`pp${i}`}>EGP / pc{l.price === "" ? " (TBA)" : ""}</Label><Input id={`pp${i}`} type="number" min={0} value={l.price} placeholder="set price" onChange={(e) => set(i, { price: e.target.value })} aria-label={`${l.item} price`} /></div>
            </div>
          </div>
        ))}
      </div>
      <Label>Source *</Label>
      <Chips options={st.sources.map((s) => ({ value: String(s.id), label: s.name }))} value={source} onChange={(v) => setSource(v as string)} />
      {needEvent && <><Label htmlFor="pev">Event *</Label><Select id="pev" value={event} onChange={(e) => setEvent(e.target.value)}><option value="">Pick…</option>{st.events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select></>}
      <Label>Payment method *</Label>
      <Chips options={st.payment_methods.map((p) => ({ value: String(p.id), label: p.name }))} value={pay} onChange={(v) => setPay(v as string)} />
      <Label htmlFor="pnote">Note</Label><Textarea id="pnote" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      {po.promo_code && <p className="mt-2 text-sm text-muted">Game code {po.promo_code} is used when you save (the pre-order prices already include its discount).</p>}
      <div className="sticky bottom-0 -mx-5 mt-5 border-t-2 border-line bg-panel px-5 pt-4">
        {error && <p role="alert" className="mb-3 font-bold text-bad">{error}</p>}
        <div className="mb-3 flex items-baseline justify-between"><span className="text-muted">Total</span><span className="font-head text-3xl text-yellow">{egp(total)} <small className="text-base">EGP</small></span></div>
        <Button size="lg" className="w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : "💸 COMPLETE SALE"}</Button>
      </div>
    </Sheet>
  );
}
