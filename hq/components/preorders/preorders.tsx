"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AtSign, Copy, MessageCircle, Pencil, ShoppingBag, Truck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cairoDay, cairoTime, cn, downloadCsv, egp, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardTitle } from "@/components/ui/card";
import { Chips } from "@/components/ui/chips";
import { Input, Label } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { CapIcon } from "@/components/cap-icon";
import { PAY_PREF, STATUS, igLink, waLink, type PO } from "./types";
import { DeliverSheet } from "./deliver";
import { EditOrderSheet } from "./edit";
import { STATUS as DSTATUS, cairoToday, notInstalled, type DStatus, type Refs } from "@/components/delivery/types";

type Data = { counts: Record<string, number> | null; demand: { item: string; color: string; qty: number }[]; preorders: PO[] };
const TABS: (PO["status"] | "open")[] = ["open", "new", "contacted", "confirmed", "fulfilled", "cancelled"];
const NEXT: Partial<Record<PO["status"], PO["status"][]>> = { new: ["contacted", "confirmed"], contacted: ["confirmed", "new"], confirmed: ["contacted"], cancelled: ["new"] };

export function Preorders({ focusId }: { focusId: number | null }) {
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("open");
  const [q, setQ] = useState("");
  const [error, setError] = useState(""); const [toast, setToast] = useState("");
  const [cancel, setCancel] = useState<PO | null>(null);
  const [deliver, setDeliver] = useState<PO | null>(null);
  const [edit, setEdit] = useState<PO | null>(null);
  // confirming an order = setting up its delivery or pickup run (courier, date, fee); then HQ jumps to its card.
  // (before 24-hq-delivery.sql is run, fulfillment is missing and Confirmed just changes the status)
  // the Delivery board, read directly: which orders already have a delivery (works with any version of the orders list)
  const [dl, setDl] = useState<Map<string, { id: number; status: string }> | null>(null);
  const [refs, setRefs] = useState<Refs | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const installed = dl !== null;
  const deliveryOf = (p: PO) => (p.delivery_id ? { id: p.delivery_id, status: p.delivery_status ?? "confirmed" } : dl?.get(p.ref) ?? null);
  const toDelivery = (p: PO) => installed && !deliveryOf(p);
  const editable = (p: PO) => installed && ["new", "contacted", "confirmed"].includes(p.status);

  const load = useCallback(async () => {
    const sb = createClient();
    const [o, ds, r] = await Promise.all([sb.rpc("hq_preorders", { p_status: null, p_limit: 2000 }), sb.rpc("hq_deliveries", { p_status: null, p_from: null, p_to: null, p_limit: 2000 }), sb.rpc("hq_delivery_refs")]);
    if (o.error) return setError(o.error.message);
    if (o.data?.status !== "ok") return setError("Admins only.");
    setData(o.data as Data); setError("");
    if (!notInstalled(ds.error) && ds.data?.status === "ok") setDl(new Map((ds.data.deliveries as { id: number; ref: string; status: string }[]).map((x) => [x.ref, { id: x.id, status: x.status }])));
    if (r.data?.status === "ok") setRefs(r.data as Refs);
  }, []);

  /** Confirmed = the order is confirmed AND lands on the Delivery board under Confirmed, in one click.
   *  Courier, date and fee are set later on the delivery card. Only a cap without a price (the Xmas cap) asks first. */
  async function confirm(p: PO) {
    if (!installed || !refs) return move(p, "confirmed");
    if (p.lines.some((l) => l.unit_price == null)) return setDeliver(p);
    let fulfillment = p.fulfillment;
    if (fulfillment === undefined) {   // older orders list: look it up
      const { data: t } = await createClient().rpc("preorder_track_v2", { p_ref: p.ref, p_phone: p.phone });
      fulfillment = t?.fulfillment;
    }
    const kind = p.address || fulfillment === "delivery" ? "in_house" : "pickup";
    const method = refs.methods.find((m) => !m.archived && m.kind === kind) ?? refs.methods.find((m) => !m.archived);
    const prepaid = p.pay_preference === "prepaid_instapay" ? refs.pay_methods.find((m) => /instapay/i.test(m.name)) : undefined;
    // one courier for this method → he gets the run; more than one → pick on the delivery card
    const riders = method?.kind === "in_house" ? refs.couriers.filter((c) => c.active !== false && (c.method_id == null || c.method_id === method.id)) : [];
    setBusyId(p.id);
    const { data: r, error: e } = await createClient().rpc("hq_delivery_from_preorder", {
      p_preorder_id: p.id, p_method_id: method?.id ?? null, p_courier_id: riders.length === 1 ? riders[0].id : null, p_scheduled_for: cairoToday(), p_fee: method?.kind === "pickup" ? 0 : null,
      p_payment_timing: prepaid ? "prepaid" : "cod", p_pay_method_id: prepaid?.id ?? null, p_lines: null, p_note: null, p_zone_id: null, p_address: null,
    });
    setBusyId(null);
    if (e) return setError("Couldn't confirm: " + e.message);
    if (r?.status === "ok") { flash(`${p.ref} confirmed ✓ · now in Delivery → Confirmed`); return load() }
    if (r?.status === "already_has_delivery") return move(p, "confirmed");
    if (r?.status === "not_enough") return setError(`${p.ref}: only ${r.available} of that cap free (the rest are sold or reserved).`);
    if (r?.status === "invalid" && r.field === "address") { setEdit(p); return setError(`${p.ref}: add the address first (✎ Edit), then Confirmed.`) }
    setError(`${p.ref}: couldn't confirm (${r?.status ?? "error"}${r?.field ? ", " + r.field : ""}).`);
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);
  // a notification pointed at one pre-order: show its tab
  useEffect(() => {
    const p = data?.preorders.find((x) => x.id === focusId);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (p) { setTab(["new", "contacted", "confirmed"].includes(p.status) ? "open" : p.status); setTimeout(() => document.getElementById(`po-${p.id}`)?.scrollIntoView({ block: "center" }), 50); }
  }, [focusId, data]);

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(""), 3000); };
  async function move(p: PO, to: PO["status"], reason?: string) {
    const { data: r, error: e } = await createClient().rpc("hq_preorder_set_status", { p_id: p.id, p_status: to, p_reason: reason ?? null });
    if (e || r?.status !== "ok") return setError(e?.message ?? ({ already_fulfilled: "Already fulfilled.", invalid: "Give a reason.", delivery_in_progress: "The courier is already out with it. Change it from Delivery.", has_delivery: "It's set up for delivery: change it from Delivery." } as Record<string, string>)[r?.status] ?? "Couldn't change it.");
    flash(`${p.ref} → ${STATUS[to].label}`); load();
  }
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => flash(`Copied ${t}`));

  const all = useMemo(() => data?.preorders ?? [], [data]);
  const shown = all.filter((p) => (tab === "open" ? ["new", "contacted", "confirmed"].includes(p.status) : p.status === tab) &&
    (!q || [p.ref, p.name, p.phone, p.instagram, p.promo_code].join(" ").toLowerCase().includes(q.toLowerCase())));
  const count = (t: (typeof TABS)[number]) => t === "open" ? ["new", "contacted", "confirmed"].reduce((a, s) => a + (data?.counts?.[s] ?? 0), 0) : data?.counts?.[t] ?? 0;

  function csv() {
    downloadCsv(`capshit-online-orders-${cairoDay()}.csv`, [
      ["ref", "date", "time", "status", "name", "phone", "instagram", "promo_code", "caps", "total_egp", "price_tba", "note", "cancel_reason", "sale_order", "handled_by"],
      ...shown.map((p) => [p.ref, cairoDay(p.created_at), cairoTime(p.created_at), STATUS[p.status].label, p.name, p.phone, p.instagram ?? "", p.promo_code ?? "",
        p.lines.map((l) => `${l.qty}× ${l.item}`).join("; "), p.total ?? "", p.lines.some((l) => l.unit_price == null) ? "yes" : "", p.note ?? "", p.cancel_reason ?? "", p.order_id ?? "", p.handled_by ?? ""]),
    ]);
  }

  return (
    <div>
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}
      <div className="mb-4 grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>Wanted by open online orders</CardTitle>
          {!data?.demand.length ? <p className="text-sm text-muted">Nothing waiting.</p> : (
            <div className="grid gap-2 sm:grid-cols-2">
              {data.demand.map((d) => (
                <div key={d.item} className="flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2"><CapIcon color={d.color} size={28} /><span className="font-bold">{d.item}</span><span className="ml-auto font-head text-xl text-yellow">{d.qty}</span></div>
              ))}
            </div>)}
          <p className="mt-2 text-xs text-muted">New + contacted + confirmed. Check it before restocking.</p>
        </Card>
        <Card>
          <CardTitle>At pickup</CardTitle>
          <p className="text-sm text-muted">Open the Cashier, search the <b className="text-white">PO-</b> code or phone under “Online order pickup”, and complete the sale there.</p>
          <Link href="/cashier" className="mt-3 inline-flex items-center gap-2 rounded-xl bg-yellow px-4 py-2.5 font-extrabold text-ink shadow-[3px_3px_0_#000]"><ShoppingBag size={17} /> Open Cashier</Link>
        </Card>
      </div>

      <div className="no-scrollbar -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cn("shrink-0 rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold", tab === t ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2")}>
            {t === "open" ? "Open" : STATUS[t].label} <span className="opacity-60">{count(t)}</span>
          </button>
        ))}
      </div>
      <div className="mb-3 flex gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search PO- code, name, phone, Instagram, game code…" aria-label="Search online orders" />
        <Button variant="outline" size="sm" className="h-11" onClick={csv}>⬇ CSV</Button>
      </div>

      <div className="space-y-2">
        {shown.map((p) => {
          const tba = p.lines.some((l) => l.unit_price == null);
          return (
            <div key={p.id} id={`po-${p.id}`} className={cn("rounded-2xl border-2 bg-panel p-4", p.id === focusId ? "border-yellow" : "border-line")}>
              <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => copy(p.ref)} className="flex items-center gap-1.5 rounded-lg bg-yellow px-2 py-1 font-head text-sm text-ink" title="Copy code">{p.ref} <Copy size={13} /></button>
                {editable(p) ? <button onClick={() => setEdit(p)} className="font-extrabold hover:underline" title="Edit details">{p.name}</button> : <span className="font-extrabold">{p.name}</span>}
                <Badge color={STATUS[p.status].color}>{STATUS[p.status].label}</Badge>
                {p.promo_code && <Badge color="#FCFC62">🎟 {p.promo_code}</Badge>}
                <span className="ml-auto font-head text-yellow">{p.total != null ? `${egp(p.total)} EGP${tba ? " +" : ""}` : "price TBA"}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {p.lines.map((l) => (
                  <span key={l.item_id} className="flex items-center gap-1.5 rounded-lg bg-panel-2 px-2 py-1 text-sm"><CapIcon color={l.color} size={20} />{l.qty}× {l.item}
                    <span className="text-muted">{l.unit_price == null ? "· TBA" : `· ${egp(l.unit_price)}`}</span></span>
                ))}
              </div>
              {p.fulfillment === "delivery" && (
                <div className={cn("mt-2 rounded-lg border-l-4 border-light bg-panel-2 px-3 py-1.5 text-sm", editable(p) && "cursor-pointer hover:bg-white/5")}
                  onClick={(e) => { if (editable(p) && !(e.target as HTMLElement).closest("a")) setEdit(p) }} title={editable(p) ? "Tap to edit the address" : undefined}>
                  <b>🛵 {[p.zone, p.governorate].filter(Boolean).join(", ")}</b>{p.delivery_fee != null ? <span className="text-muted"> · fee {egp(p.delivery_fee)}</span> : null}
                  <div>{p.address || <i className="text-yellow">No address yet: tap to add it</i>}{p.landmark ? ` · ${p.landmark}` : ""}</div>
                  <div className="text-xs text-muted">{[p.preferred_slot && `🕒 ${p.preferred_slot}`, p.pay_preference && PAY_PREF[p.pay_preference]].filter(Boolean).join(" · ")}
                    {p.maps_url && <> · <a href={p.maps_url} target="_blank" rel="noopener noreferrer" className="font-bold text-light underline">map</a></>}</div>
                </div>)}
              {p.note && <p className="mt-2 rounded-lg border-l-4 border-yellow bg-panel-2 px-3 py-1.5 text-sm">{p.note}</p>}
              {p.cancel_reason && <p className="mt-2 text-sm font-bold text-bad">Cancelled: {p.cancel_reason}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <a href={waLink(p.phone)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-1.5 text-sm font-extrabold text-ink"><MessageCircle size={15} /> {p.phone}</a>
                {p.instagram && <a href={igLink(p.instagram)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border-2 border-line px-3 py-1 text-sm font-bold"><AtSign size={15} /> {p.instagram}</a>}
                <span className="text-xs text-muted">{niceDay(cairoDay(p.created_at))}, {cairoTime(p.created_at)}{p.handled_by ? ` · ${p.handled_by}` : ""}</span>
                <span className="ml-auto flex flex-wrap gap-1.5">
                  {(NEXT[p.status] ?? []).map((to) => <Button key={to} size="sm" variant={to === "confirmed" ? "blue" : "outline"} disabled={busyId === p.id} onClick={() => (to === "confirmed" && toDelivery(p) ? confirm(p) : move(p, to))}>{to === "new" ? "Back to new" : STATUS[to].label}</Button>)}
                  {deliveryOf(p) ? (
                    <Link href={`/delivery?card=${deliveryOf(p)!.id}`} className="inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-1 text-sm font-extrabold" style={{ borderColor: DSTATUS[deliveryOf(p)!.status as DStatus]?.color }}>
                      <Truck size={15} /> Delivery: {DSTATUS[deliveryOf(p)!.status as DStatus]?.label ?? "open"} →</Link>
                  ) : ["new", "contacted", "confirmed"].includes(p.status) && <>
                    {toDelivery(p) && p.status === "confirmed" && <Button size="sm" variant="blue" disabled={busyId === p.id} onClick={() => confirm(p)}><Truck size={15} /> → Delivery</Button>}
                    <Link href={`/cashier?po=${p.ref}`} className={p.fulfillment === "delivery" ? "inline-flex items-center rounded-xl border-2 border-line px-3 py-1 text-sm font-bold" : "inline-flex items-center rounded-xl bg-yellow px-3 py-1.5 text-sm font-extrabold text-ink"}>{p.fulfillment === "delivery" ? "Pickup instead" : "Complete sale"}</Link>
                    <Button size="sm" variant="ghost" onClick={() => setCancel(p)}>Cancel</Button></>}
                  {deliveryOf(p) && ["confirmed"].includes(p.status) && ["confirmed", "processing"].includes(deliveryOf(p)!.status) && <Button size="sm" variant="ghost" onClick={() => setCancel(p)}>Cancel</Button>}
                  {p.status === "fulfilled" && p.order_id && <span className="text-sm font-bold text-good">Sale #{p.order_id}</span>}
                  {editable(p) && <Button size="sm" variant="ghost" onClick={() => setEdit(p)} aria-label={`Edit ${p.ref}`}><Pencil size={14} /> Edit</Button>}
                </span>
              </div>
            </div>
          );
        })}
        {data && !shown.length && <p className="py-8 text-center text-muted">{all.length ? "Nothing here." : "No online orders yet. They show up here (and in the 🔔) the moment someone sends one."}</p>}
      </div>

      {toast && <div role="status" className="fixed left-1/2 top-20 z-50 -translate-x-1/2 -rotate-1 rounded-xl border-2 border-ink bg-yellow px-4 py-2.5 font-extrabold text-ink shadow-[4px_4px_0_#000]">{toast}</div>}
      {deliver && <DeliverSheet key={deliver.id} po={deliver} onClose={() => setDeliver(null)} onDone={(m) => { setDeliver(null); flash(m); load() }} />}
      {edit && <EditOrderSheet key={edit.id} po={edit} onClose={() => setEdit(null)} onDone={(m) => { setEdit(null); flash(m); load() }} />}
      {cancel && <CancelSheet key={cancel.id} po={cancel} onClose={() => setCancel(null)} onDone={async (reason) => { await move(cancel, "cancelled", reason); setCancel(null); }} />}
    </div>
  );
}

function CancelSheet({ po, onClose, onDone }: { po: PO; onClose: () => void; onDone: (reason: string) => void }) {
  const R = ["No reply", "Changed their mind", "Ordered twice", "Out of stock", "Fake / spam"];
  const [reason, setReason] = useState(""); const [error, setError] = useState("");
  return (
    <Sheet open onClose={onClose} title={`✗ Cancel ${po.ref}`}>
      <p className="text-muted">{po.name} · {po.lines.map((l) => `${l.qty}× ${l.item}`).join(", ")}</p>
      <Label>Why? *</Label>
      <Chips size="sm" options={R.map((r) => ({ value: r, label: r }))} value={R.includes(reason) ? reason : ""} onChange={(v) => setReason(v as string)} />
      <Input className="mt-2" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Or type the reason" aria-label="Cancel reason" />
      <p className="mt-2 text-xs text-muted">Their game code becomes free again. They see “cancelled” if they track it. If it was set up for delivery, that delivery is cancelled too and the caps are free again.</p>
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button variant="danger" size="lg" className="mt-5 w-full" onClick={() => (reason.trim().length < 2 ? setError("Give a reason.") : onDone(reason.trim()))}>CANCEL ORDER</Button>
    </Sheet>
  );
}
