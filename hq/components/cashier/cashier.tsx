"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Plus, Gift, Pencil, ShoppingBasket, Trophy } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loadCashier } from "@/lib/data";
import { cn, egp } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CapIcon } from "@/components/cap-icon";
import { useMe } from "@/components/me";
import { Checkout, type Line, type LeadPrefill } from "./checkout";
import { EditCapSheet, KeepSheet, VoidSheet, type VoidTarget } from "./sheets";
import { History } from "./history";
import { Pickup } from "./pickup";
import type { CashierState, StockItem } from "@/lib/types";

export function Cashier({ leadId = null, po = null }: { leadId?: number | null; po?: string | null }) {
  const me = useMe();
  const admin = me.role === "admin";
  const [st, setSt] = useState<CashierState | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [basket, setBasket] = useState<Line[]>([]);
  const [checkout, setCheckout] = useState(false);
  const [keep, setKeep] = useState<StockItem | null>(null);
  const [edit, setEdit] = useState<StockItem | null>(null);
  const [voidT, setVoidT] = useState<VoidTarget>(null);
  const [checkoutN, setCheckoutN] = useState(0); // new key per opening = fresh checkout form
  const [lead, setLead] = useState<LeadPrefill | null>(null);
  const [leadDone, setLeadDone] = useState(false);
  const sheetOpen = useRef(false);
  useEffect(() => { sheetOpen.current = checkout || !!keep || !!edit || !!voidT; });

  const load = useCallback(async () => {
    try { setSt(await loadCashier()); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't load."); }
  }, []);

  useEffect(() => {
    // fetch on mount, then every 30 s (paused while a sheet is open)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const t = setInterval(() => { if (!sheetOpen.current && document.visibilityState === "visible") load(); }, 30000);
    return () => clearInterval(t);
  }, [load]);

  // a special order from the Pipeline: sell for that lead (admins only, the database checks too)
  useEffect(() => {
    if (!leadId || !admin) return;
    createClient().from("leads").select("id,name,request,quoted_value,qty,won_order_id").eq("id", leadId).maybeSingle()
      .then(({ data }) => { if (data && !data.won_order_id) setLead(data as LeadPrefill); });
  }, [leadId, admin]);

  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast(""), 3500); };
  const done = (msg: string) => { setCheckout(false); setKeep(null); setEdit(null); setVoidT(null); flash(msg); load(); };

  const stock = useMemo(() => st?.items ?? [], [st]);
  // admins see all history, so money per cap can be added up here (voided lines don't count)
  const revenue = useMemo(() => {
    const r = new Map<number, number>();
    (st?.history ?? []).forEach((m) => { if (m.kind === "sold" && !m.voided_at) r.set(m.item_id, (r.get(m.item_id) ?? 0) + m.qty * (m.price ?? 0)); });
    return r;
  }, [st]);

  function add(it: StockItem) {
    const inBasket = basket.find((l) => l.item === it.id);
    const free = it.free ?? it.left;
    if (inBasket) {
      if (inBasket.qty >= free) return flash(free < it.left ? `Only ${free} ${it.name} free, the rest are reserved for deliveries` : `Only ${it.left} ${it.name} left`);
      setBasket(basket.map((l) => (l.item === it.id ? { ...l, qty: l.qty + 1 } : l)));
    } else setBasket([...basket, { item: it.id, qty: 1, price: it.price }]);
  }

  const units = basket.reduce((t, l) => t + l.qty, 0);
  const total = basket.reduce((t, l) => t + l.qty * l.price, 0);
  const totals = stock.reduce((a, s) => ({ left: a.left + s.left, sold: a.sold + s.sold, kept: a.kept + s.kept }), { left: 0, sold: 0, kept: 0 });
  const rev = [...revenue.values()].reduce((a, b) => a + b, 0);

  return (
    <div className="pb-28">
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}
      {lead && !leadDone && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border-2 border-good bg-good/10 p-3">
          <Trophy className="text-good" />
          <div className="min-w-0 flex-1"><div className="font-extrabold">Special order for {lead.name}</div>
            <div className="text-sm text-muted">{lead.qty ? `${lead.qty} pcs · ` : ""}{lead.quoted_value != null ? `quoted ${egp(lead.quoted_value)} EGP · ` : ""}add the caps, set the prices, then checkout. The card moves to Won.</div></div>
          <Link href="/pipeline" className="text-sm font-bold text-light">Cancel</Link>
        </div>
      )}
      {leadDone && <div className="mb-4 rounded-2xl border-2 border-good bg-good/10 p-3 font-bold">✓ Sale saved and the card moved to Won. <Link href="/pipeline" className="text-light underline">Back to the pipeline →</Link></div>}

      {st && <Pickup st={st} initial={po} onDone={(m) => { flash(m); load(); }} />}

      <div className={cn("mb-5 grid gap-2", admin ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
        {[["Left", totals.left], ["Sold", totals.sold], ["Kept", totals.kept], ...(admin ? [["EGP in", egp(rev)]] : [])].map(([k, v]) => (
          <div key={k as string} className="rounded-2xl border-2 border-line bg-panel p-3">
            <div className="font-head text-2xl text-yellow">{v}</div>
            <div className="text-xs font-extrabold uppercase tracking-wide text-muted">{k}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {stock.map((it) => {
          const inB = basket.find((l) => l.item === it.id)?.qty ?? 0;
          const pct = (n: number) => (it.total ? (n / it.total) * 100 : 0);
          return (
            <div key={it.id} className="rounded-2xl border-2 border-line bg-panel p-4">
              <div className="flex items-center gap-3">
                <CapIcon color={it.color} size={46} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-head text-xl">{it.name}
                    {admin && <button onClick={() => setEdit(it)} className="text-light hover:text-white" aria-label={`Edit ${it.name}`}><Pencil size={15} /></button>}
                  </div>
                  <div className="text-sm text-muted">{egp(it.price)} EGP{admin ? ` · ${it.sold} sold · ${it.kept} kept · ${egp(revenue.get(it.id) ?? 0)} EGP` : ""}</div>
                  {admin && !it.cost_per_piece && <div className="text-xs font-bold text-yellow">No cost set yet: tap ✎ to add it</div>}
                  {!!it.reserved && <div className="text-xs font-bold text-light" data-reserved={it.reserved}>🛵 {it.reserved} reserved for deliveries · {it.free} free</div>}
                </div>
                <div className="text-right">
                  {it.left <= 0 ? <span className="font-head text-bad">SOLD OUT</span>
                    : <><span className={cn("font-head text-3xl", it.left <= it.low_stock_at ? "text-bad" : "text-yellow")}>{it.left}</span><span className="text-sm text-muted"> / {it.total}</span></>}
                </div>
              </div>
              <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-panel-2">
                <span className="bg-yellow" style={{ width: pct(it.sold) + "%" }} /><span className="bg-light" style={{ width: pct(it.kept) + "%" }} />
              </div>
              <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
                <Button onClick={() => add(it)} disabled={(it.free ?? it.left) <= inB}><Plus size={18} /> {inB ? `In basket: ${inB}` : "SELL"}</Button>
                <Button variant="blue" onClick={() => setKeep(it)} disabled={(it.free ?? it.left) < 1} aria-label={`Keep ${it.name}`}><Gift size={18} /> KEEP</Button>
              </div>
            </div>
          );
        })}
        {!st && !error && <p className="text-muted">Loading caps…</p>}
      </div>

      {st && <History st={st} me={me} onVoid={setVoidT} />}

      {units > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t-2 border-line bg-ink/95 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:left-[250px]">
          <div className="mx-auto flex max-w-6xl items-center gap-3">
            <ShoppingBasket className="text-yellow" />
            <div className="leading-tight"><div className="font-extrabold">{units} cap{units === 1 ? "" : "s"}</div><div className="text-sm text-muted">{egp(total)} EGP</div></div>
            <button onClick={() => setBasket([])} className="ml-2 text-sm font-bold text-muted hover:text-white cursor-pointer">Clear</button>
            <Button size="lg" className="ml-auto" onClick={() => { setCheckoutN((n) => n + 1); setCheckout(true); }}>CHECKOUT →</Button>
          </div>
        </div>
      )}

      {toast && <div role="status" className="fixed left-1/2 top-20 z-50 -translate-x-1/2 -rotate-1 rounded-xl border-2 border-ink bg-yellow px-4 py-2.5 font-extrabold text-ink shadow-[4px_4px_0_#000]">{toast}</div>}

      {st && <Checkout key={checkoutN} open={checkout} onClose={() => setCheckout(false)} lines={basket} setLines={setBasket} st={st}
        lead={leadDone ? null : lead} onSaved={(msg) => { setBasket([]); if (lead) setLeadDone(true); done(msg); }} />}
      {st && <KeepSheet key={keep?.id ?? "none"} item={keep} st={st} onClose={() => setKeep(null)} onSaved={done} />}
      {admin && st && <EditCapSheet key={edit?.id ?? "none"} item={edit} st={st} onClose={() => setEdit(null)} onSaved={done} />}
      <VoidSheet key={voidT ? JSON.stringify(voidT) : "none"} target={voidT} onClose={() => setVoidT(null)} onSaved={done} />
    </div>
  );
}
