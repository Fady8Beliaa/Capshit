"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Gift, Pencil, ShoppingBasket } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loadLists, loadStock, type Lists } from "@/lib/data";
import { cn, egp } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CapIcon } from "@/components/cap-icon";
import { useMe } from "@/components/me";
import { Checkout, type Line } from "./checkout";
import { EditCapSheet, KeepSheet, VoidSheet, type VoidTarget } from "./sheets";
import { History } from "./history";
import type { Move, StockItem } from "@/lib/types";

const MOVE_COLS = "id,item_id,kind,qty,price,list_price,note,created_at,order_id,source_id,event_id,pay_method_id,promo_code,staff_id,voided_at,void_reason";

export function Cashier() {
  const me = useMe();
  const admin = me.role === "admin";
  const [stock, setStock] = useState<StockItem[]>([]);
  const [lists, setLists] = useState<Lists | null>(null);
  const [moves, setMoves] = useState<Move[]>([]);
  const [orderTags, setOrderTags] = useState(new Map<number, number[]>());
  const [staff, setStaff] = useState(new Map<string, string>());
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [basket, setBasket] = useState<Line[]>([]);
  const [checkout, setCheckout] = useState(false);
  const [keep, setKeep] = useState<StockItem | null>(null);
  const [edit, setEdit] = useState<StockItem | null>(null);
  const [voidT, setVoidT] = useState<VoidTarget>(null);
  const [checkoutN, setCheckoutN] = useState(0); // new key per opening = fresh checkout form
  const sheetOpen = useRef(false);
  useEffect(() => { sheetOpen.current = checkout || !!keep || !!edit || !!voidT; });

  const load = useCallback(async () => {
    try {
      const sb = createClient();
      const [st, ls, mv, tg, pr] = await Promise.all([
        loadStock(),
        loadLists(),
        sb.from("inventory_moves").select(MOVE_COLS).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(5000),
        sb.from("taggings").select("tag_id,target_id").eq("target_table", "orders"),
        admin ? sb.from("profiles").select("id,display_name").order("display_name") : Promise.resolve({ data: [], error: null }),
      ]);
      if (mv.error) throw new Error(mv.error.message);
      setStock(st); setLists(ls); setMoves((mv.data ?? []) as Move[]);
      const m = new Map<number, number[]>();
      (tg.data ?? []).forEach((t: { tag_id: number; target_id: number }) => m.set(Number(t.target_id), [...(m.get(Number(t.target_id)) ?? []), t.tag_id]));
      setOrderTags(m);
      setStaff(new Map((pr.data ?? []).map((p: { id: string; display_name: string }) => [p.id, p.display_name])));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load.");
    }
  }, [admin]);

  useEffect(() => {
    // fetch on mount, then every 30 s (paused while a sheet is open)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const t = setInterval(() => { if (!sheetOpen.current && document.visibilityState === "visible") load(); }, 30000);
    return () => clearInterval(t);
  }, [load]);

  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast(""), 3500); };
  const done = (msg: string) => { setCheckout(false); setKeep(null); setEdit(null); setVoidT(null); flash(msg); load(); };

  function add(it: StockItem) {
    const inBasket = basket.find((l) => l.item === it.id);
    if (inBasket) {
      if (inBasket.qty >= it.left) return flash(`Only ${it.left} ${it.name} left`);
      setBasket(basket.map((l) => (l.item === it.id ? { ...l, qty: l.qty + 1 } : l)));
    } else setBasket([...basket, { item: it.id, qty: 1, price: it.price }]);
  }

  const units = basket.reduce((t, l) => t + l.qty, 0);
  const total = basket.reduce((t, l) => t + l.qty * l.price, 0);
  const totals = stock.reduce((a, s) => ({ left: a.left + s.left, sold: a.sold + s.sold, kept: a.kept + s.kept, rev: a.rev + (s.revenue ?? 0) }), { left: 0, sold: 0, kept: 0, rev: 0 });

  return (
    <div className="pb-28">
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}

      <div className={cn("mb-5 grid gap-2", admin ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
        {[["Left", totals.left], ["Sold", totals.sold], ["Kept", totals.kept], ...(admin ? [["EGP in", egp(totals.rev)]] : [])].map(([k, v]) => (
          <div key={k as string} className="rounded-2xl border-2 border-line bg-panel p-3">
            <div className="font-head text-2xl text-yellow">{v}</div>
            <div className="text-xs font-extrabold uppercase tracking-wide text-muted">{k}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {stock.map((it) => {
          const inB = basket.find((l) => l.item === it.id)?.qty ?? 0;
          const pct = (n: number) => (it.start_qty ? (n / it.start_qty) * 100 : 0);
          return (
            <div key={it.id} className="rounded-2xl border-2 border-line bg-panel p-4">
              <div className="flex items-center gap-3">
                <CapIcon color={it.color} size={46} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 font-head text-xl">{it.name}
                    {admin && <button onClick={() => setEdit(it)} className="text-light hover:text-white" aria-label={`Edit ${it.name}`}><Pencil size={15} /></button>}
                  </div>
                  <div className="text-sm text-muted">{egp(it.price)} EGP{admin ? ` · ${it.sold} sold · ${it.kept} kept · ${egp(it.revenue)} EGP` : ""}</div>
                </div>
                <div className="text-right">
                  {it.left <= 0 ? <span className="font-head text-bad">SOLD OUT</span>
                    : <><span className={cn("font-head text-3xl", it.left <= 3 ? "text-bad" : "text-yellow")}>{it.left}</span><span className="text-sm text-muted"> / {it.start_qty}</span></>}
                </div>
              </div>
              <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-panel-2">
                <span className="bg-yellow" style={{ width: pct(it.sold) + "%" }} /><span className="bg-light" style={{ width: pct(it.kept) + "%" }} />
              </div>
              <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
                <Button onClick={() => add(it)} disabled={it.left <= inB}><Plus size={18} /> {inB ? `In basket: ${inB}` : "SELL"}</Button>
                <Button variant="blue" onClick={() => setKeep(it)} disabled={it.left < 1} aria-label={`Keep ${it.name}`}><Gift size={18} /> KEEP</Button>
              </div>
            </div>
          );
        })}
        {!stock.length && !error && <p className="text-muted">Loading caps…</p>}
      </div>

      {lists && <History moves={moves} stock={stock} lists={lists} orderTags={orderTags} staff={staff} me={me} onVoid={setVoidT} />}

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

      {lists && <Checkout key={checkoutN} open={checkout} onClose={() => setCheckout(false)} lines={basket} setLines={setBasket} stock={stock} lists={lists}
        onSaved={(msg) => { setBasket([]); done(msg); }} />}
      {lists && <KeepSheet key={keep?.id ?? "none"} item={keep} lists={lists} onClose={() => setKeep(null)} onSaved={done} />}
      {admin && <EditCapSheet key={edit?.id ?? "none"} item={edit} onClose={() => setEdit(null)} onSaved={done} />}
      <VoidSheet key={voidT ? JSON.stringify(voidT) : "none"} target={voidT} onClose={() => setVoidT(null)} onSaved={done} />
    </div>
  );
}
