"use client";
import { useMemo, useState } from "react";
import { Minus, Plus, Trash2, Ticket } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { live, memory, type Lists } from "@/lib/data";
import { egp } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { CapIcon } from "@/components/cap-icon";
import type { StockItem } from "@/lib/types";

export type Line = { item: number; qty: number; price: number };

type Promo = { status: string; name?: string; phone?: string; instagram?: string } | null;

const PROMO_MSG: Record<string, string> = {
  unknown: "No such code.", unclaimed: "This code was never won.", used: "Already used.", promo_unknown: "No such code.",
  promo_unclaimed: "This code was never won.", promo_used: "Already used.",
};

export function Checkout({
  open, onClose, lines, setLines, stock, lists, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  lines: Line[];
  setLines: (l: Line[]) => void;
  stock: StockItem[];
  lists: Lists;
  onSaved: (msg: string) => void;
}) {
  const sources = live(lists.sources), pays = live(lists.pays), tags = live(lists.tags);
  const events = live(lists.events).filter((e) => e.status !== "done");
  const activeEvent = events.find((e) => e.status === "active");

  // pre-filled from this phone's last sale (only values that still exist). The parent gives this
  // component a new key each time checkout opens, so these start fresh every time.
  const ok = (v: string, xs: { id: number }[]) => (xs.some((x) => String(x.id) === v) ? v : "");
  const [source, setSource] = useState(() => ok(memory.get("source"), sources));
  const [event, setEvent] = useState(() => (activeEvent ? String(activeEvent.id) : ok(memory.get("event"), events)));
  const [pay, setPay] = useState(() => ok(memory.get("pay"), pays));
  const [promo, setPromo] = useState("");
  const [promoInfo, setPromoInfo] = useState<Promo>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const src = sources.find((s) => String(s.id) === source);
  const needEvent = !!src?.requires_event;
  const stockById = useMemo(() => new Map(stock.map((s) => [s.id, s])), [stock]);
  const total = lines.reduce((t, l) => t + l.qty * l.price, 0);
  const listTotal = lines.reduce((t, l) => t + l.qty * (stockById.get(l.item)?.price ?? l.price), 0);

  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function checkPromo() {
    const code = promo.trim();
    if (!code) { setPromoInfo(null); return; }
    const { data } = await createClient().rpc("hq_check_promo", { p_code: code });
    setPromoInfo(data ?? { status: "unknown" });
  }

  async function save() {
    setError("");
    if (!lines.length) return setError("The basket is empty.");
    if (!source) return setError("Pick a source.");
    if (needEvent && !event) return setError("Pick the event.");
    if (!pay) return setError("Pick a payment method.");
    if (lines.some((l) => !Number.isInteger(l.price) || l.price < 0)) return setError("Prices must be whole EGP.");
    setBusy(true);
    const { data, error: e } = await createClient().rpc("hq_sell", {
      p_lines: lines, p_source: Number(source), p_event: event ? Number(event) : null, p_pay: Number(pay),
      p_promo: promo.trim() || null, p_tags: picked.map(Number), p_note: note,
    });
    setBusy(false);
    if (e) return setError("Couldn't save: " + e.message);
    if (data?.status === "ok") {
      memory.set("source", source); memory.set("pay", pay); if (event) memory.set("event", event);
      const units = lines.reduce((t, l) => t + l.qty, 0);
      onSaved(`Sold ${units} cap${units === 1 ? "" : "s"} · ${egp(total)} EGP ✓`);
      return;
    }
    if (data?.status === "not_enough") return setError(`Only ${data.left} ${data.item} left. Lower the quantity.`);
    if (data?.status?.startsWith("promo_")) return setError("Promo code: " + PROMO_MSG[data.status]);
    if (data?.status === "invalid") return setError(`Check the ${data.field}.`);
    setError("Couldn't save. Try again.");
  }

  return (
    <Sheet open={open} onClose={onClose} title="🧺 Checkout">
      <div className="space-y-2.5">
        {lines.map((l, i) => {
          const it = stockById.get(l.item);
          if (!it) return null;
          const maxQ = it.left;
          return (
            <div key={l.item} className="rounded-2xl border-2 border-line bg-panel-2 p-3">
              <div className="flex items-center gap-2.5">
                <CapIcon color={it.color} size={30} />
                <span className="font-extrabold">{it.name}</span>
                <span className="text-xs text-muted">{it.left} left</span>
                <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="ml-auto p-1.5 text-muted hover:text-bad" aria-label={`Remove ${it.name}`}><Trash2 size={18} /></button>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <Button type="button" variant="outline" size="icon" onClick={() => setLine(i, { qty: Math.max(1, l.qty - 1) })} aria-label="One less"><Minus size={18} /></Button>
                <span className="w-9 text-center font-head text-xl">{l.qty}</span>
                <Button type="button" variant="outline" size="icon" onClick={() => setLine(i, { qty: Math.min(maxQ, l.qty + 1) })} disabled={l.qty >= maxQ} aria-label="One more"><Plus size={18} /></Button>
                <span className="ml-auto text-sm text-muted">EGP / pc</span>
                <Input type="number" inputMode="numeric" min={0} step={1} value={l.price} onChange={(e) => setLine(i, { price: Math.max(0, Math.round(Number(e.target.value) || 0)) })} className="h-10 w-24 text-right font-bold" aria-label={`${it.name} price`} />
              </div>
              {l.price !== it.price && <p className="mt-1.5 text-right text-xs font-bold text-yellow">List {egp(it.price)} · discount {egp((it.price - l.price) * l.qty)} EGP</p>}
            </div>
          );
        })}
      </div>

      <Label>Source *</Label>
      <Chips options={sources.map((s) => ({ value: String(s.id), label: s.name, color: s.color }))} value={source} onChange={(v) => setSource(v as string)} />

      {needEvent && (
        <>
          <Label htmlFor="ev">Event *</Label>
          <Select id="ev" value={event} onChange={(e) => setEvent(e.target.value)}>
            <option value="">Pick the event…</option>
            {live(lists.events).map((e) => <option key={e.id} value={e.id}>{e.name}{e.status === "active" ? " (active)" : e.status === "done" ? " (done)" : ""}</option>)}
          </Select>
        </>
      )}

      <Label>Payment method *</Label>
      <Chips options={pays.map((p) => ({ value: String(p.id), label: p.name, color: p.color }))} value={pay} onChange={(v) => setPay(v as string)} />

      <Label htmlFor="promo">Promo code (game)</Label>
      <div className="flex gap-2">
        <Input id="promo" value={promo} onChange={(e) => { setPromo(e.target.value.toUpperCase()); setPromoInfo(null); }} onBlur={checkPromo} placeholder="HIT-XXXXX" autoCapitalize="characters" className="font-bold tracking-wider" />
        <Button type="button" variant="blue" onClick={checkPromo}><Ticket size={18} /> Check</Button>
      </div>
      {promoInfo && (promoInfo.status === "ok"
        ? <p className="mt-2 rounded-xl bg-good/15 p-2.5 text-sm font-bold text-good">✓ Valid · won by {promoInfo.name}{promoInfo.phone ? ` · ${promoInfo.phone}` : ""}{promoInfo.instagram ? ` · ${promoInfo.instagram}` : ""}. Apply the discount to the price above.</p>
        : <p className="mt-2 rounded-xl bg-bad/15 p-2.5 text-sm font-bold text-bad">✗ {PROMO_MSG[promoInfo.status] ?? "Can't use this code."}</p>)}

      {!!tags.length && (<><Label>Tags</Label>
        <Chips multi size="sm" options={tags.map((t) => ({ value: String(t.id), label: t.name, color: t.color }))} value={picked} onChange={(v) => setPicked(v as string[])} /></>)}

      <Label htmlFor="note">Note</Label>
      <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Sara · paid half cash, half InstaPay" />

      <div className="sticky bottom-0 -mx-5 mt-5 border-t-2 border-line bg-panel px-5 pt-4">
        {error && <p role="alert" className="mb-3 font-bold text-bad">{error}</p>}
        <div className="mb-3 flex items-baseline justify-between">
          <span className="text-muted">Total{listTotal !== total ? <> · <s>{egp(listTotal)}</s></> : null}</span>
          <span className="font-head text-3xl text-yellow">{egp(total)} <small className="text-base">EGP</small></span>
        </div>
        <Button size="lg" className="w-full" onClick={save} disabled={busy || !lines.length}>{busy ? "Saving…" : "💸 SAVE SALE"}</Button>
      </div>
    </Sheet>
  );
}
