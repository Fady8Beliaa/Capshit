"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { STATUS as DSTATUS, type DStatus } from "@/components/delivery/types";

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
  const router = useRouter();
  const [edit, setEdit] = useState<PO | null>(null);
  // confirming an order = setting up its delivery or pickup run (courier, date, fee); then HQ jumps to its card.
  // (before 24-hq-delivery.sql is run, fulfillment is missing and Confirmed just changes the status)
  const toDelivery = (p: PO) => p.fulfillment !== undefined && !p.delivery_id;
  const editable = (p: PO) => p.fulfillment !== undefined && ["new", "contacted", "confirmed"].includes(p.status);

  const load = useCallback(async () => {
    const { data: d, error: e } = await createClient().rpc("hq_preorders", { p_status: null, p_limit: 2000 });
    if (e) return setError(e.message);
    if (d?.status !== "ok") return setError("Admins only.");
    setData(d as Data); setError("");
  }, []);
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
                  {(NEXT[p.status] ?? []).map((to) => <Button key={to} size="sm" variant={to === "confirmed" ? "blue" : "outline"} onClick={() => (to === "confirmed" && toDelivery(p) ? setDeliver(p) : move(p, to))}>{to === "new" ? "Back to new" : STATUS[to].label}</Button>)}
                  {p.delivery_id ? (
                    <Link href={`/delivery?id=${p.delivery_id}`} className="inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-1 text-sm font-extrabold" style={{ borderColor: DSTATUS[p.delivery_status as DStatus]?.color }}>
                      <Truck size={15} /> {DSTATUS[p.delivery_status as DStatus]?.label ?? "Delivery"} →</Link>
                  ) : ["new", "contacted", "confirmed"].includes(p.status) && <>
                    {toDelivery(p) && p.status === "confirmed" && <Button size="sm" variant="blue" onClick={() => setDeliver(p)}><Truck size={15} /> → Delivery</Button>}
                    <Link href={`/cashier?po=${p.ref}`} className={p.fulfillment === "delivery" ? "inline-flex items-center rounded-xl border-2 border-line px-3 py-1 text-sm font-bold" : "inline-flex items-center rounded-xl bg-yellow px-3 py-1.5 text-sm font-extrabold text-ink"}>{p.fulfillment === "delivery" ? "Pickup instead" : "Complete sale"}</Link>
                    <Button size="sm" variant="ghost" onClick={() => setCancel(p)}>Cancel</Button></>}
                  {p.delivery_id && ["confirmed"].includes(p.status) && p.delivery_status && ["confirmed", "processing"].includes(p.delivery_status) && <Button size="sm" variant="ghost" onClick={() => setCancel(p)}>Cancel</Button>}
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
      {deliver && <DeliverSheet key={deliver.id} po={deliver} onClose={() => setDeliver(null)} onDone={(m, did) => { setDeliver(null); flash(m); if (did) router.push(`/delivery?card=${did}`); else load() }} />}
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
