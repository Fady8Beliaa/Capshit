"use client";
import { useState } from "react";
import { cairoDay, cn, egp, niceDay } from "@/lib/utils";
import { Badge } from "@/components/ui/card";
import { CapIcon } from "@/components/cap-icon";
import { ContactButtons, DeliveryDrawer } from "./drawer";
import { NotInstalled, Toast, useDeliveries } from "./delivery";
import { STATUS, type Delivery } from "./types";

/** Couriers: phone-first "my runs". hq_deliveries already returns only their own runs, without costs. */
export function CourierRuns() {
  const { rows, refs, error, missing, load } = useDeliveries();
  const [open, setOpen] = useState<number | null>(null);
  const [toast, setToast] = useState("");
  const [showDone, setShowDone] = useState(false);
  if (missing) return <NotInstalled />;
  if (refs && !refs.my_courier) return <p className="rounded-2xl border-2 border-line bg-panel p-4 text-muted">Your login isn&apos;t linked to a courier yet. Ask an admin (Settings → Delivery → Couriers).</p>;
  const today = cairoDay();
  const all = rows ?? [];
  const active = all.filter((d) => ["confirmed", "processing", "out_for_delivery", "failed"].includes(d.status))
    .sort((a, b) => rank(a) - rank(b) || (a.scheduled_for ?? "9").localeCompare(b.scheduled_for ?? "9"));
  const done = all.filter((d) => d.status === "delivered" && d.delivered_at && cairoDay(d.delivered_at) === today);
  const held = all.filter((d) => d.status === "delivered" && !d.settlement_id && d.collected_method === "Courier cash (COD)").reduce((a, d) => a + (d.collected ?? 0), 0);
  const current = all.find((d) => d.id === open) ?? null;

  return (
    <div className="mx-auto max-w-xl">
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}
      <div className="mb-4 grid grid-cols-3 gap-2">
        {[["To do", active.length], ["Done today", done.length], ["Cash on you", egp(held)]].map(([k, v]) => (
          <div key={k as string} className="rounded-2xl border-2 border-line bg-panel p-3"><div className="font-head text-2xl text-yellow">{v}</div><div className="text-xs font-extrabold uppercase text-muted">{k}</div></div>
        ))}
      </div>
      <div className="space-y-3">
        {active.map((d) => <RunCard key={d.id} d={d} onOpen={() => setOpen(d.id)} />)}
        {rows && !active.length && <p className="rounded-2xl border-2 border-dashed border-line p-6 text-center text-muted">No runs right now. 🛵</p>}
      </div>
      {done.length > 0 && (
        <button onClick={() => setShowDone(!showDone)} className="mt-5 text-sm font-bold text-light">{showDone ? "Hide" : "Show"} today&apos;s delivered ({done.length})</button>
      )}
      {showDone && <div className="mt-2 space-y-2">{done.map((d) => <RunCard key={d.id} d={d} onOpen={() => setOpen(d.id)} />)}</div>}
      {current && refs && <DeliveryDrawer key={current.id + current.status} d={current} refs={refs} admin={false} onClose={() => setOpen(null)}
        onChanged={(m) => { setToast(m); setTimeout(() => setToast(""), 3000); load() }} />}
      <Toast text={toast} />
    </div>
  );
}

const rank = (d: Delivery) => ({ out_for_delivery: 0, failed: 1, processing: 2, confirmed: 3 } as Record<string, number>)[d.status] ?? 4;

function RunCard({ d, onOpen }: { d: Delivery; onOpen: () => void }) {
  return (
    <div className={cn("rounded-2xl border-2 bg-panel p-4", d.status === "failed" ? "border-bad" : d.status === "out_for_delivery" ? "border-[#338ced]" : "border-line")} data-ref={d.ref}>
      <button onClick={onOpen} className="block w-full text-left">
        <div className="flex items-center gap-2">
          <span className="rounded-lg bg-yellow px-2 py-0.5 font-head text-sm text-ink">{d.ref}</span>
          <Badge color={STATUS[d.status].color}>{STATUS[d.status].label}</Badge>
          <span className="ml-auto font-head text-2xl text-yellow">{egp(d.payment_timing === "prepaid" ? 0 : d.to_collect)}<small className="text-sm"> EGP</small></span>
        </div>
        <div className="mt-2 font-head text-xl">{d.customer_name}</div>
        <div className="font-bold">{d.address}</div>
        <div className="text-sm text-light">{[d.zone, d.governorate].filter(Boolean).join(", ")}{d.preferred_slot ? ` · 🕒 ${d.preferred_slot}` : ""}</div>
        {d.landmark && <div className="text-sm">📍 {d.landmark}</div>}
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {(d.lines ?? []).map((l) => <span key={l.item_id} className="flex items-center gap-1 rounded-md bg-panel-2 px-1.5 py-0.5 text-xs"><CapIcon color={l.color} size={16} />{l.qty}× {l.item}</span>)}
          {d.payment_timing === "prepaid" && <Badge color="#4ade80">prepaid</Badge>}
          {d.scheduled_for && <span className="text-xs text-muted">{niceDay(d.scheduled_for)}</span>}
        </div>
      </button>
      <div className="mt-3"><ContactButtons d={d} big /></div>
      {["processing", "out_for_delivery", "failed"].includes(d.status) && (
        <button onClick={onOpen} className={cn("mt-2 h-12 w-full rounded-xl font-head text-lg shadow-[3px_3px_0_#000]",
          d.status === "out_for_delivery" ? "bg-yellow text-ink" : "bg-light text-ink")}>
          {d.status === "out_for_delivery" ? "DELIVERED / FAILED →" : "OUT FOR DELIVERY →"}
        </button>
      )}
    </div>
  );
}
