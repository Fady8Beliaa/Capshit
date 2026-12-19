"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { loadCashier } from "@/lib/data";
import { addDays, cairoDay, cn, egp } from "@/lib/utils";
import { Card, CardTitle } from "@/components/ui/card";
import { CapIcon } from "@/components/cap-icon";
import { useMe } from "@/components/me";
import type { CashierState } from "@/lib/types";

type Summary = {
  status: string;
  totals: { net_sales: number; gross_sales: number; discounts: number; units_sold: number; orders: number; avg_order: number | null;
    cost_of_caps_sold: number; operating_expenses: number; stock_purchases: number; real_profit: number; cash_profit: number; promo_discounts: number };
  by_payment_method: { method: string; net_sales: number }[];
  by_source: { source: string; net_sales: number }[];
  caps: { id: number; units_sold: number; net_sales: number; cost_per_piece: number }[];
  cash_by_method: { id: number; name: string; expected: number }[];
  promo: { codes_won: number; codes_used: number; discounts_given: number };
};

const RANGES = [
  { k: "today", label: "Today", range: (t: string) => [t, t] },
  { k: "7d", label: "Last 7 days", range: (t: string) => [addDays(t, -6), t] },
  { k: "30d", label: "Last 30 days", range: (t: string) => [addDays(t, -29), t] },
  { k: "month", label: "This month", range: (t: string) => [t.slice(0, 8) + "01", t] },
  { k: "all", label: "All time", range: () => [null, null] },
] as const;

const COLORS = ["#FCFC62", "#A6CFD5", "#F49AC1", "#7B4BB7", "#2E8B57", "#2F5FB3", "#8A8D91"];

function Bars({ rows }: { rows: { name: string; amount: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => Number(r.amount)));
  if (!rows.length) return <p className="text-sm text-muted">No sales in this period.</p>;
  return (
    <div className="space-y-2.5">
      {rows.map((r, i) => (
        <div key={r.name}>
          <div className="mb-1 flex justify-between text-sm font-bold"><span>{r.name}</span><span>{egp(r.amount)} EGP</span></div>
          <div className="h-3 rounded-full bg-panel-2"><div className="h-3 rounded-full" style={{ width: (Number(r.amount) / max) * 100 + "%", background: r.name === "Not set" ? "#444" : COLORS[i % COLORS.length], boxShadow: "inset 0 0 0 1.5px #000" }} /></div>
        </div>
      ))}
    </div>
  );
}

export function Dashboard() {
  const me = useMe();
  const admin = me.role === "admin";
  const [rk, setRk] = useState<(typeof RANGES)[number]["k"]>("today");
  const [st, setSt] = useState<CashierState | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stop = false;
    const [from, to] = RANGES.find((r) => r.k === rk)!.range(cairoDay());
    Promise.all([loadCashier(), admin ? createClient().rpc("hq_summary", { p_from: from, p_to: to }) : Promise.resolve(null)])
      .then(([c, s]) => {
        if (stop) return;
        if (s?.error) throw new Error(s.error.message);
        setSt(c); setSum((s?.data as Summary) ?? null); setError("");
      })
      .catch((e) => !stop && setError(e.message));
    return () => { stop = true; };
  }, [rk, admin]);

  const left = (st?.items ?? []).reduce((t, s) => t + s.left, 0);
  const t = sum?.totals;
  const allCosts = (st?.items ?? []).every((i) => (i.cost_per_piece ?? 0) > 0);
  const kpis: [string, string | number][] = admin && t
    ? [["Net sales", egp(t.net_sales) + " EGP"], ["Orders", t.orders], ["Average order", t.avg_order ? egp(t.avg_order) + " EGP" : "—"], ["Caps sold", t.units_sold]]
    : [["Caps sold today", st?.units_sold_today ?? "…"], ["Caps left", left]];
  const capSum = new Map((sum?.caps ?? []).map((c) => [c.id, c]));

  return (
    <div>
      {admin && (
        <div className="no-scrollbar -mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1">
          {RANGES.map((r) => (
            <button key={r.k} onClick={() => setRk(r.k)} className={cn("shrink-0 rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold cursor-pointer", rk === r.k ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2")}>{r.label}</button>
          ))}
        </div>
      )}
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}

      <div className={cn("grid gap-3", admin ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2")}>
        {kpis.map(([k, v]) => (
          <Card key={k}><div className="font-head text-3xl text-yellow">{v}</div><div className="mt-1 text-xs font-extrabold uppercase tracking-wide text-muted">{k}</div></Card>
        ))}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card className="border-yellow/60">
          <CardTitle>My day</CardTitle>
          <div className="font-head text-4xl">{st?.my_day.units ?? 0} <span className="text-lg text-muted">caps</span></div>
          <p className="mt-1 text-muted">{st?.my_day.orders ?? 0} sale{st?.my_day.orders === 1 ? "" : "s"} · <b className="text-white">{egp(st?.my_day.amount ?? 0)} EGP</b> today</p>
          <Link href="/cashier" className="mt-4 inline-block rounded-xl bg-yellow px-4 py-2.5 font-extrabold text-ink shadow-[3px_3px_0_#000]">Open Cashier →</Link>
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle>Caps left</CardTitle>
          <div className="grid gap-2 sm:grid-cols-2">
            {(st?.items ?? []).map((s) => (
              <div key={s.id} className="flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2">
                <CapIcon color={s.color} size={30} /><span className="font-bold">{s.name}</span>
                <span className={cn("ml-auto font-head text-xl", s.left <= s.low_stock_at ? "text-bad" : "text-yellow")}>{s.left}</span>
                {admin && <span className="w-28 text-right text-xs text-muted">{capSum.get(s.id)?.units_sold ?? 0} sold · {egp(capSum.get(s.id)?.net_sales ?? 0)}</span>}
              </div>
            ))}
          </div>
        </Card>

        {admin && sum && t && (
          <>
            <Card><CardTitle>Sales by payment method</CardTitle><Bars rows={sum.by_payment_method.map((r) => ({ name: r.method, amount: r.net_sales }))} /></Card>
            <Card><CardTitle>Sales by source</CardTitle><Bars rows={sum.by_source.map((r) => ({ name: r.source, amount: r.net_sales }))} /></Card>
            <Card>
              <CardTitle>Profit</CardTitle>
              {allCosts ? (
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between"><span className="text-muted">Real profit</span><b className="font-head text-lg text-yellow">{egp(t.real_profit)} EGP</b></div>
                  <div className="flex justify-between"><span className="text-muted">Cash profit</span><b className="font-head text-lg">{egp(t.cash_profit)} EGP</b></div>
                  <div className="flex justify-between"><span className="text-muted">Cost of caps sold</span><span>{egp(t.cost_of_caps_sold)}</span></div>
                  <div className="flex justify-between"><span className="text-muted">Discounts given</span><span>{egp(t.discounts)}</span></div>
                  <p className="pt-1 text-xs text-muted">Expenses and partner money get their own screens in phase 3.</p>
                </div>
              ) : (
                <p className="text-sm text-muted">Set each cap&apos;s <b className="text-white">cost per piece</b> (Cashier → ✎ on a cap) and real profit shows here.</p>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
