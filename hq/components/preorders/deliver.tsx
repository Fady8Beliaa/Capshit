"use client";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { cairoDay, egp } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { CapIcon } from "@/components/cap-icon";
import { deliveryError, notInstalled, type Refs } from "@/components/delivery/types";
import { PAY_PREF, type PO } from "./types";

/** Online order → delivery: method, courier, date, fee, COD or prepaid. Reserves the caps. */
export function DeliverSheet({ po, onClose, onDone }: { po: PO; onClose: () => void; onDone: (m: string, deliveryId?: number) => void }) {
  const [refs, setRefs] = useState<Refs | null>(null);
  const [method, setMethod] = useState(""); const [courier, setCourier] = useState(""); const [date, setDate] = useState(cairoDay());
  const [fee, setFee] = useState(po.delivery_fee != null ? String(po.delivery_fee) : "");
  const [timing, setTiming] = useState<"cod" | "prepaid">(po.pay_preference === "prepaid_instapay" ? "prepaid" : "cod");
  const [payId, setPayId] = useState("");
  const [prices, setPrices] = useState<Record<number, string>>(() => Object.fromEntries(po.lines.map((l) => [l.item_id, l.unit_price == null ? "" : String(l.unit_price)])));
  // older website orders kept the address in the note: type the area + address here
  const needAddress = !po.address;
  const [gov, setGov] = useState<"Cairo" | "Giza">(/giza/i.test(po.note ?? "") ? "Giza" : "Cairo");
  const [zone, setZone] = useState(po.zone_id ? String(po.zone_id) : "");
  const [address, setAddress] = useState((po.note ?? "").replace(/^DELIVERY:\s*(Cairo|Giza)\s*·\s*[^,]*,\s*/i, "").replace(/\s*·.*$/, ""));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");

  useEffect(() => {
    createClient().rpc("hq_delivery_refs").then(({ data, error: e }) => {
      if (notInstalled(e)) return setError("Run 24-hq-delivery.sql in Supabase first.");
      if (data?.status !== "ok") return setError("Admins only.");
      const r = data as Refs; setRefs(r);
      const want = po.fulfillment === "delivery" || po.address ? "in_house" : "pickup";
      setMethod(String(r.methods.find((m) => !m.archived && m.kind === want)?.id ?? r.methods.find((m) => !m.archived && m.kind === "in_house")?.id ?? r.methods.find((m) => !m.archived)?.id ?? ""));
      if (po.pay_preference === "prepaid_instapay") setPayId(String(r.pay_methods.find((p) => /instapay/i.test(p.name))?.id ?? ""));
    });
  }, [po.pay_preference, po.fulfillment, po.address]);

  const tba = po.lines.some((l) => l.unit_price == null);
  const pickup = refs?.methods.find((m) => String(m.id) === method)?.kind === "pickup";
  const zones = useMemo(() => (refs?.zones ?? []).filter((z) => !z.archived && z.governorate === gov), [refs, gov]);
  const flat = refs?.settings?.delivery_fee_mode === "flat" ? Number(refs.settings.delivery_flat_fee) : null;
  const isPickup = refs?.methods.find((m) => String(m.id) === method)?.kind === "pickup";
  const suggested = isPickup || refs?.settings?.delivery_fee_mode === "free" ? 0 : flat ?? (refs?.zones.find((z) => String(z.id) === zone)?.fee ?? 0);
  // pickup: no fee unless one is typed in on purpose (the website order's delivery fee doesn't apply)
  const feeNum = isPickup && (fee === "" || fee === String(po.delivery_fee ?? "")) ? 0 : fee === "" ? suggested : Number(fee) || 0;
  const caps = po.lines.reduce((a, l) => a + l.qty * (Number(prices[l.item_id]) || 0), 0);

  async function save() {
    setError("");
    if (!method) return setError("Pick a method.");
    if (po.lines.some((l) => prices[l.item_id] === "" || Number(prices[l.item_id]) < 0)) return setError("Set a price for every cap.");
    if (!pickup && needAddress && (!zone || address.trim().length < 8)) return setError("Pick the area and write the address (8+ characters).");
    if (timing === "prepaid" && !payId) return setError("How did they pay?");
    setBusy(true);
    const { data, error: e } = await createClient().rpc("hq_delivery_from_preorder", {
      p_preorder_id: po.id, p_method_id: Number(method), p_courier_id: courier ? Number(courier) : null, p_scheduled_for: date || null,
      p_fee: Math.round(feeNum), p_payment_timing: timing, p_pay_method_id: timing === "prepaid" ? Number(payId) : null,
      p_lines: tba ? po.lines.map((l) => ({ item_id: l.item_id, qty: l.qty, price: Math.round(Number(prices[l.item_id]) || 0) })) : null,
      p_note: note.trim() || null,
      p_zone_id: needAddress && zone ? Number(zone) : null, p_address: needAddress && address.trim() ? address.trim() : null,
    });
    setBusy(false);
    if (e) return setError("Couldn't save: " + e.message);
    if (data?.status !== "ok") return setError(deliveryError(data, new Map(po.lines.map((l) => [l.item_id, l.item]))));
    onDone(`${po.ref} → delivery · caps reserved`, Number(data.delivery_id) || undefined);
  }

  return (
    <Sheet open onClose={onClose} title={`🛵 Deliver ${po.ref}`}>
      <p className="text-muted">{po.name} · {po.phone}{po.pay_preference ? ` · wants ${PAY_PREF[po.pay_preference] ?? po.pay_preference}` : ""}</p>
      <div className="mt-2 space-y-1.5">
        {po.lines.map((l) => (
          <div key={l.item_id} className="flex items-center gap-2 rounded-xl bg-panel-2 px-2 py-1.5">
            <CapIcon color={l.color} size={22} /><span className="flex-1 font-bold">{l.qty}× {l.item}</span>
            {l.unit_price == null
              ? <Input type="number" min={0} value={prices[l.item_id]} onChange={(e) => setPrices({ ...prices, [l.item_id]: e.target.value })} placeholder="price" className="h-9 w-24 border-yellow text-right" aria-label={`${l.item} price`} />
              : <span className="text-muted">{egp(l.unit_price)}</span>}
          </div>))}
        {tba && <p className="text-xs font-bold text-yellow">This cap has no price yet: type it so the courier knows what to collect.</p>}
      </div>
      {refs && (<>
        <Label>Method</Label>
        <Chips size="sm" options={refs.methods.filter((m) => !m.archived).map((m) => ({ value: String(m.id), label: m.name }))} value={method} onChange={(v) => v && setMethod(v as string)} />
        {needAddress && !pickup && (<>
          {po.note && <p className="mt-3 rounded-lg border-l-4 border-yellow bg-panel-2 px-3 py-1.5 text-sm">{po.note}</p>}
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <div><Label>City</Label><Chips size="sm" options={[{ value: "Cairo", label: "Cairo" }, { value: "Giza", label: "Giza" }]} value={gov} onChange={(v) => { if (v) { setGov(v as "Cairo" | "Giza"); setZone("") } }} /></div>
            <div><Label htmlFor="dz">Area *</Label><Select id="dz" value={zone} onChange={(e) => setZone(e.target.value)}><option value="">Pick…</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</Select></div>
          </div>
          <Label htmlFor="da">Address *</Label><Input id="da" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} />
        </>)}
        <div className="grid grid-cols-3 gap-2">
          <div><Label htmlFor="dc">Courier</Label><Select id="dc" value={courier} onChange={(e) => setCourier(e.target.value)}><option value="">Later</option>{refs.couriers.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></div>
          <div><Label htmlFor="dd">Date</Label><Input id="dd" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><Label htmlFor="df">Fee</Label><Input id="df" type="number" min={0} value={fee} onChange={(e) => setFee(e.target.value)} placeholder={String(suggested)} /></div>
        </div>
        <Label>Payment</Label>
        <Chips size="sm" options={[{ value: "cod", label: "Cash on delivery" }, { value: "prepaid", label: "Prepaid" }]} value={timing} onChange={(v) => v && setTiming(v as "cod" | "prepaid")} />
        {timing === "prepaid" && <Chips className="mt-2" size="sm" options={refs.pay_methods.map((p) => ({ value: String(p.id), label: p.name }))} value={payId} onChange={(v) => setPayId(v as string)} />}
        <Label htmlFor="dn">Note for the courier</Label><Textarea id="dn" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Optional" />
      </>)}
      <div className="sticky bottom-0 -mx-5 mt-5 border-t-2 border-line bg-panel px-5 pt-4">
        {error && <p role="alert" className="mb-3 font-bold text-bad">{error}</p>}
        <div className="mb-3 flex items-baseline justify-between"><span className="text-muted">Caps {egp(caps)} + fee {egp(feeNum)}</span>
          <span className="font-head text-3xl text-yellow">{egp(timing === "prepaid" ? 0 : caps + feeNum)} <small className="text-base">{timing === "prepaid" ? "to collect" : "EGP to collect"}</small></span></div>
        <Button size="lg" className="w-full" onClick={save} disabled={busy || !refs}>{busy ? "Saving…" : "CONFIRM + RESERVE CAPS"}</Button>
      </div>
    </Sheet>
  );
}
