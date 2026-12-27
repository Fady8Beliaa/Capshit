"use client";
import { useMemo, useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { memory, reservedMessage } from "@/lib/data";
import { egp } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { CapIcon } from "@/components/cap-icon";
import type { CashierState } from "@/lib/types";

export type Line = { item: number; qty: number; price: number };
export type LeadPrefill = { id: number; name: string; request: string | null; quoted_value: number | null; qty: number | null };

/** Turns hq_sell's answer into a sentence for the stand. */
export function sellError(d: { status?: string; field?: string; left?: number; item_id?: number; code?: string }, names: Map<number, string>): string {
  switch (d?.status) {
    case "not_enough": return `Only ${d.left} ${names.get(d.item_id ?? 0) ?? ""} left. Lower the quantity.`;
    case "promo_not_found": return `Promo code ${d.code}: no such winning code.`;
    case "promo_used": return `Promo code ${d.code} was already used.`;
    case "invalid": return { source: "Pick a source.", payment_method: "Pick a payment method.", event: "Pick the event.", lines: "Check the caps and prices.", tags: "A tag was archived. Pick again.", promo: "Promo codes are only for sales." }[d.field ?? ""] ?? "Check the fields.";
    case "not_signed_in": return "You're signed out. Sign in again.";
    case "forbidden": return "Not allowed.";
    default: return "Couldn't save. Try again.";
  }
}

export function Checkout({
  open, onClose, lines, setLines, st, onSaved, lead = null,
}: {
  open: boolean; onClose: () => void; lines: Line[]; setLines: (l: Line[]) => void; st: CashierState; onSaved: (msg: string) => void; lead?: LeadPrefill | null;
}) {
  const { sources, payment_methods: pays, tags } = st;
  const activeEvent = st.events.find((e) => e.status === "active");

  // pre-filled from this phone's last sale (only values that still exist). The parent gives this
  // component a new key each time checkout opens, so these start fresh every time.
  const ok = (v: string, xs: { id: number }[]) => (xs.some((x) => String(x.id) === v) ? v : "");
  const special = sources.find((s) => s.name.toLowerCase() === "special order");
  const [source, setSource] = useState(() => (lead && special ? String(special.id) : ok(memory.get("source"), sources)));
  const [event, setEvent] = useState(() => (activeEvent ? String(activeEvent.id) : ok(memory.get("event"), st.events.filter((e) => e.status !== "done"))));
  const [pay, setPay] = useState(() => ok(memory.get("pay"), pays));
  const [promo, setPromo] = useState("");
  const [customer, setCustomer] = useState(lead?.name ?? "");
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState(lead?.request ? `Special order: ${lead.request}`.slice(0, 500) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const src = sources.find((s) => String(s.id) === source);
  const needEvent = !!src?.needs_event;
  const stockById = useMemo(() => new Map(st.items.map((s) => [s.id, s])), [st]);
  const names = useMemo(() => new Map(st.items.map((s) => [s.id, s.name])), [st]);
  const total = lines.reduce((t, l) => t + l.qty * l.price, 0);
  const listTotal = lines.reduce((t, l) => t + l.qty * (stockById.get(l.item)?.price ?? l.price), 0);

  const setLine = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save() {
    setError("");
    if (!lines.length) return setError("The basket is empty.");
    if (!source) return setError("Pick a source.");
    if (needEvent && !event) return setError("Pick the event.");
    if (!pay) return setError("Pick a payment method.");
    if (lines.some((l) => !Number.isInteger(l.price) || l.price < 0)) return setError("Prices must be whole EGP.");
    setBusy(true);
    const { data, error: e } = await createClient().rpc("hq_sell", {
      p_kind: "sold",
      p_lines: lines.map((l) => ({ item_id: l.item, qty: l.qty, price: l.price })),
      p_source_id: Number(source), p_event_id: needEvent && event ? Number(event) : null, p_pay_method_id: Number(pay),
      p_promo_code: promo.trim() || null, p_tag_ids: picked.map(Number), p_note: note || null,
      p_customer_name: customer.trim() || null, p_lead_id: lead?.id ?? null,
    });
    setBusy(false);
    if (e) return setError(reservedMessage(e.message) ?? "Couldn't save: " + e.message);
    if (data?.status === "ok") {
      if (!lead) memory.set("source", source);
      memory.set("pay", pay); if (event) memory.set("event", event);
      const units = lines.reduce((t, l) => t + l.qty, 0);
      onSaved(`Sold ${units} cap${units === 1 ? "" : "s"} · ${egp(data.total ?? total)} EGP ✓`);
      return;
    }
    setError(sellError(data, names));
  }

  return (
    <Sheet open={open} onClose={onClose} title="🧺 Checkout">
      <div className="space-y-2.5">
        {lines.map((l, i) => {
          const it = stockById.get(l.item);
          if (!it) return null;
          return (
            <div key={l.item} className="rounded-2xl border-2 border-line bg-panel-2 p-3">
              <div className="flex items-center gap-2.5">
                <CapIcon color={it.color} size={30} />
                <span className="font-extrabold">{it.name}</span>
                <span className="text-xs text-muted">{it.free ?? it.left} free{it.reserved ? ` · ${it.reserved} reserved online` : ""}</span>
                <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="ml-auto p-1.5 text-muted hover:text-bad" aria-label={`Remove ${it.name}`}><Trash2 size={18} /></button>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <Button type="button" variant="outline" size="icon" onClick={() => setLine(i, { qty: Math.max(1, l.qty - 1) })} aria-label="One less"><Minus size={18} /></Button>
                <span className="w-9 text-center font-head text-xl">{l.qty}</span>
                <Button type="button" variant="outline" size="icon" onClick={() => setLine(i, { qty: Math.min(it.free ?? it.left, l.qty + 1) })} disabled={l.qty >= (it.free ?? it.left)} aria-label="One more"><Plus size={18} /></Button>
                <span className="ml-auto text-sm text-muted">EGP / pc</span>
                <Input type="number" inputMode="numeric" min={0} step={1} value={l.price} onChange={(e) => setLine(i, { price: Math.max(0, Math.round(Number(e.target.value) || 0)) })} className="h-10 w-24 text-right font-bold" aria-label={`${it.name} price`} />
              </div>
              {l.price !== it.price && <p className="mt-1.5 text-right text-xs font-bold text-yellow">List {egp(it.price)} · discount {egp((it.price - l.price) * l.qty)} EGP</p>}
            </div>
          );
        })}
      </div>

      <Label>Source *</Label>
      <Chips options={sources.map((s) => ({ value: String(s.id), label: s.name }))} value={source} onChange={(v) => setSource(v as string)} />

      {needEvent && (
        <>
          <Label htmlFor="ev">Event *</Label>
          <Select id="ev" value={event} onChange={(e) => setEvent(e.target.value)}>
            <option value="">Pick the event…</option>
            {st.events.map((e) => <option key={e.id} value={e.id}>{e.name}{e.status === "active" ? " (active)" : e.status === "done" ? " (done)" : ""}</option>)}
          </Select>
        </>
      )}

      <Label>Payment method *</Label>
      <Chips options={pays.map((p) => ({ value: String(p.id), label: p.name }))} value={pay} onChange={(v) => setPay(v as string)} />

      <Label htmlFor="promo">Promo code (game)</Label>
      <Input id="promo" value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} placeholder="HIT-XXXXX" autoCapitalize="characters" className="font-bold tracking-wider" />
      <p className="mt-1 text-xs text-muted">Checked when you save: it must be a won, unused code. Type the discounted price above.</p>

      <Label htmlFor="cust">Customer name</Label>
      <Input id="cust" value={customer} onChange={(e) => setCustomer(e.target.value)} maxLength={80} placeholder="Optional" />

      {!!tags.length && (<><Label>Tags</Label>
        <Chips multi size="sm" options={tags.map((t) => ({ value: String(t.id), label: t.name, color: t.color ?? undefined }))} value={picked} onChange={(v) => setPicked(v as string[])} /></>)}

      <Label htmlFor="note">Note</Label>
      <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. paid half cash, half InstaPay" />

      {lead && <p className="mt-3 rounded-xl bg-good/15 p-2.5 text-sm font-bold text-good">Linked to {lead.name}&apos;s special order{lead.quoted_value != null ? ` (quoted ${egp(lead.quoted_value)} EGP)` : ""}. Saving moves the card to Won.</p>}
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
