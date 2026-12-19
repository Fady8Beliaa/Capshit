"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { loadStock } from "@/lib/data";
import { addDays, cairoDay, cn, egp } from "@/lib/utils";
import { Card, CardTitle } from "@/components/ui/card";
import { CapIcon } from "@/components/cap-icon";
import { useMe } from "@/components/me";
import type { StockItem } from "@/lib/types";

type Dash = {
  units_sold: number;
  my_day: { orders: number; units: number; amount: number };
  net_sales: number | null; orders: number | null;
  by_payment: { name: string; color: string; amount: number }[] | null;
  by_source: { name: string; color: string; amount: number }[] | null;
};

const RANGES = [
  { k: "today", label: "Today", range: (t: string) => [t, t] },
  { k: "7d", label: "Last 7 days", range: (t: string) => [addDays(t, -6), t] },
  { k: "30d", label: "Last 30 days", range: (t: string) => [addDays(t, -29), t] },
  { k: "month", label: "This month", range: (t: string) => [t.slice(0, 8) + "01", t] },
  { k: "all", label: "All time", range: (t: string) => ["2020-01-01", t] },
] as const;

function Bars({ rows }: { rows: { name: string; color: string; amount: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => Number(r.amount)));
  if (!rows.length) return <p className="text-sm text-muted">No sales in this period.</p>;
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.name}>
          <div className="mb-1 flex justify-between text-sm font-bold"><span>{r.name}</span><span>{egp(r.amount)} EGP</span></div>
          <div className="h-3 rounded-full bg-panel-2"><div className="h-3 rounded-full" style={{ width: (Number(r.amount) / max) * 100 + "%", background: r.color, boxShadow: "inset 0 0 0 1.5px #000" }} /></div>
        </div>
      ))}
    </div>
  );
}

export function Dashboard() {
  const me = useMe();
  const admin = me.role === "admin";
  const [rk, setRk] = useState<(typeof RANGES)[number]["k"]>("today");
  const [d, setD] = useState<Dash | null>(null);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let stop = false;
    const [from, to] = RANGES.find((r) => r.k === rk)!.range(cairoDay());
    Promise.all([createClient().rpc("hq_dashboard", { p_from: from, p_to: to }), loadStock()])
      .then(([r, st]) => { if (stop) return; if (r.error) throw new Error(r.error.message); setD(r.data as Dash); setStock(st); setError(""); })
      .catch((e) => !stop && setError(e.message));
    return () => { stop = true; };
  }, [rk]);

  const left = stock.reduce((t, s) => t + s.left, 0);
  const kpis: [string, string | number][] = admin && d
    ? [["Net sales", egp(d.net_sales) + " EGP"], ["Orders", d.orders ?? 0], ["Average order", d.orders ? egp((d.net_sales ?? 0) / d.orders) + " EGP" : "—"], ["Caps sold", d.units_sold]]
    : [["Caps sold", d?.units_sold ?? "…"], ["Caps left", left]];

  return (
    <div>
      <div className="no-scrollbar -mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1">
        {RANGES.map((r) => (
          <button key={r.k} onClick={() => setRk(r.k)} className={cn("shrink-0 rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold cursor-pointer", rk === r.k ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2")}>{r.label}</button>
        ))}
      </div>
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}

      <div className={cn("grid gap-3", admin ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2")}>
        {kpis.map(([k, v]) => (
          <Card key={k}><div className="font-head text-3xl text-yellow">{v}</div><div className="mt-1 text-xs font-extrabold uppercase tracking-wide text-muted">{k}</div></Card>
        ))}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card className="border-yellow/60">
          <CardTitle>My day</CardTitle>
          <div className="font-head text-4xl">{d?.my_day.units ?? 0} <span className="text-lg text-muted">caps</span></div>
          <p className="mt-1 text-muted">{d?.my_day.orders ?? 0} sale{d?.my_day.orders === 1 ? "" : "s"} · <b className="text-white">{egp(d?.my_day.amount)} EGP</b> today</p>
          <Link href="/cashier" className="mt-4 inline-block rounded-xl bg-yellow px-4 py-2.5 font-extrabold text-ink shadow-[3px_3px_0_#000]">Open Cashier →</Link>
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle>Caps left</CardTitle>
          <div className="grid gap-2 sm:grid-cols-2">
            {stock.map((s) => (
              <div key={s.id} className="flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2">
                <CapIcon color={s.color} size={30} /><span className="font-bold">{s.name}</span>
                <span className={cn("ml-auto font-head text-xl", s.left <= 3 ? "text-bad" : "text-yellow")}>{s.left}</span>
                {admin && <span className="w-24 text-right text-xs text-muted">{s.sold} sold · {egp(s.revenue)}</span>}
              </div>
            ))}
          </div>
        </Card>

        {admin && d && (
          <>
            <Card><CardTitle>Sales by payment method</CardTitle><Bars rows={d.by_payment ?? []} /></Card>
            <Card><CardTitle>Sales by source</CardTitle><Bars rows={d.by_source ?? []} /></Card>
            <Card className="border-dashed">
              <CardTitle>Coming in phase 3</CardTitle>
              <p className="text-sm text-muted">Real profit, cash profit, total profit, cash by method, expenses, partner balances, promo game cost and the monthly P&amp;L. They need cap costs and expenses first.</p>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
