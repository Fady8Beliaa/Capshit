"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { loadCashier } from "@/lib/data";
import { addDays, cairoDay, cairoTime, cn, egp, niceDay } from "@/lib/utils";
import { Card, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { CapIcon } from "@/components/cap-icon";
import { useMe } from "@/components/me";
import { ProfitBars, SalesLine, SERIES } from "./charts";
import type { CashierState } from "@/lib/types";

type Totals = { net_sales: number; gross_sales: number; discounts: number; units_sold: number; orders: number; avg_order: number | null; cost_of_caps_sold: number;
  operating_expenses: number; stock_purchases: number; other_income: number; real_profit: number; cash_profit: number; promo_discounts: number; gifts_cost: number };
type Summary = {
  status: string; totals: Totals; all_time: { real_profit: number; cash_profit: number; net: number };
  cash_by_method: { id: number; name: string; expected: number }[]; sales_without_method: number;
  by_day: { day: string; net_sales: number; units: number }[];
  by_month: { month: string; net_sales: number; real_profit: number; cash_profit: number }[];
  by_source: { source: string; net_sales: number }[]; by_payment_method: { method: string; net_sales: number }[];
  by_event: { event_id: number; event: string; net_sales: number; cost_of_caps_sold: number; expenses: number; other_income: number; real_profit: number }[];
  by_category: { category: string; kind: string; amount: number }[];
  caps: { id: number; name: string; color: string; left: number; total: number; low: boolean; cost_per_piece: number; units_sold: number; net_sales: number; margin: number }[];
  promo: { codes_won: number; codes_used: number; discounts_given: number };
  partners: { member_id: string; member: string; owed_now: number; profit_shares: number }[];
  pipeline: { open_leads: number; open_value: number; won: number; lost: number; win_rate_pct: number | null; overdue_follow_ups: number };
  recent_activity: { at: string; member: string; action: string; table: string }[];
};
type EventOpt = { id: number; name: string; starts_on: string | null; ends_on: string | null };

const RANGES = ["Today", "Last 7 days", "Last 30 days", "This month", "Last month", "Event", "All time", "Custom"] as const;
type RangeK = (typeof RANGES)[number];
function rangeOf(k: RangeK, t: string, ev?: EventOpt, custom?: [string, string]): [string | null, string | null] {
  const m1 = t.slice(0, 8) + "01";
  switch (k) {
    case "Today": return [t, t];
    case "Last 7 days": return [addDays(t, -6), t];
    case "Last 30 days": return [addDays(t, -29), t];
    case "This month": return [m1, t];
    case "Last month": { const d = new Date(m1 + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 1); return [d.toISOString().slice(0, 10), addDays(m1, -1)]; }
    case "Event": return [ev?.starts_on ?? null, ev?.ends_on ?? ev?.starts_on ?? null];
    case "Custom": return custom ?? [t, t];
    default: return [null, null];
  }
}

/** Days with no sales count as 0, so the line doesn't skip over empty days. */
function fillDays(rows: { day: string; net_sales: number }[], from: string | null, to: string | null) {
  if (!rows.length) return [];
  const start = from ?? rows[0].day, end = to ?? rows[rows.length - 1].day, have = new Map(rows.map((r) => [r.day, Number(r.net_sales)]));
  const out: { day: string; net_sales: number }[] = [];
  for (let d = start, i = 0; d <= end && i < 800; d = addDays(d, 1), i++) out.push({ day: d, net_sales: have.get(d) ?? 0 });
  return out;
}

function HBars({ rows }: { rows: { name: string; amount: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(Number(r.amount))));
  if (!rows.length) return <p className="text-sm text-muted">Nothing in this period.</p>;
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.name}>
          <div className="mb-1 flex justify-between text-sm"><span className="font-bold">{r.name}</span><span>{egp(r.amount)} EGP</span></div>
          <div className="h-2.5 rounded-full bg-panel-2"><div className="h-2.5 rounded-r-[4px]" style={{ width: (Math.abs(Number(r.amount)) / max) * 100 + "%", background: r.name === "Not set" ? "#4a4d55" : SERIES.blue }} /></div>
        </div>
      ))}
    </div>
  );
}

function TableView({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  if (!rows.length) return null;
  return (
    <details className="mt-2 text-xs text-muted"><summary className="cursor-pointer font-bold">Table</summary>
      <table className="mt-1 w-full"><thead><tr>{head.map((h) => <th key={h} className="py-1 text-left font-bold">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="py-1">{c}</td>)}</tr>)}</tbody></table>
    </details>
  );
}

const Kpi = ({ k, v, sub, bad }: { k: string; v: string | number; sub?: string; bad?: boolean }) => (
  <Card><div className={cn("font-head text-2xl sm:text-3xl", bad ? "text-bad" : "text-yellow")}>{v}</div><div className="mt-1 text-xs font-extrabold uppercase tracking-wide text-muted">{k}</div>{sub && <div className="text-xs text-muted">{sub}</div>}</Card>
);

export function Dashboard() {
  const me = useMe();
  const admin = me.role === "admin";
  const today = cairoDay();
  const [rk, setRk] = useState<RangeK>("This month");
  const [events, setEvents] = useState<EventOpt[]>([]);
  const [evId, setEvId] = useState("");
  const [custom, setCustom] = useState<[string, string]>([addDays(today, -6), today]);
  const [st, setSt] = useState<CashierState | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [error, setError] = useState("");

  const ev = events.find((e) => String(e.id) === evId);
  const [from, to] = rangeOf(rk, today, ev, custom);

  useEffect(() => {
    if (!admin) return;
    createClient().from("events").select("id,name,starts_on,ends_on").order("starts_on", { ascending: false, nullsFirst: false })
      .then(({ data }) => { setEvents((data ?? []) as EventOpt[]); if (data?.[0]) setEvId(String(data[0].id)); });
  }, [admin]);

  useEffect(() => {
    let stop = false;
    Promise.all([loadCashier(), admin ? createClient().rpc("hq_summary", { p_from: from, p_to: to }) : Promise.resolve(null)])
      .then(([c, s]) => {
        if (stop) return;
        if (s?.error) throw new Error(s.error.message);
        setSt(c); setSum((s?.data as Summary) ?? null); setError("");
      })
      .catch((e) => !stop && setError(e.message));
    return () => { stop = true; };
  }, [from, to, admin]);

  const days = useMemo(() => fillDays(sum?.by_day ?? [], from, to ?? today), [sum, from, to, today]);
  const left = (st?.items ?? []).reduce((t, s) => t + s.left, 0);
  const t = sum?.totals;
  const missingCost = (st?.items ?? []).filter((i) => !Number(i.cost_per_piece)).map((i) => i.name);

  if (!admin) {
    return (
      <div>
        {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}
        <div className="grid grid-cols-2 gap-3"><Kpi k="Caps sold today" v={st?.units_sold_today ?? "…"} /><Kpi k="Caps left" v={left} /></div>
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          <MyDay st={st} />
          <Card className="lg:col-span-2"><CardTitle>Caps left</CardTitle><CapsLeft st={st} /></Card>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
          {RANGES.map((r) => (
            <button key={r} onClick={() => setRk(r)} className={cn("shrink-0 rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold cursor-pointer", rk === r ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2")}>{r}</button>
          ))}
        </div>
        {rk === "Event" && <Select value={evId} onChange={(e) => setEvId(e.target.value)} className="h-10 w-56" aria-label="Event">{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select>}
        {rk === "Custom" && <>
          <Input type="date" value={custom[0]} max={custom[1]} onChange={(e) => setCustom([e.target.value, custom[1]])} className="h-10 w-40" aria-label="From" />
          <Input type="date" value={custom[1]} min={custom[0]} onChange={(e) => setCustom([custom[0], e.target.value])} className="h-10 w-40" aria-label="To" />
        </>}
        <span className="text-xs text-muted">{from ? `${niceDay(from)} – ${niceDay(to ?? today)}` : "Since the first sale"}</span>
      </div>
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}
      {!!missingCost.length && (
        <p className="mb-4 rounded-xl border-2 border-yellow/60 bg-yellow/10 p-3 text-sm font-bold">
          Profit isn&apos;t right yet: {missingCost.join(", ")} {missingCost.length === 1 ? "has" : "have"} no cost per piece. <Link href="/stock" className="text-yellow underline">Set it in Stock →</Link>
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi k="Net sales" v={t ? egp(t.net_sales) : "…"} sub={t && Number(t.discounts) ? `after ${egp(t.discounts)} discounts` : "EGP"} />
        <Kpi k="Real profit" v={t ? egp(t.real_profit) : "…"} bad={!!t && t.real_profit < 0} sub="EGP" />
        <Kpi k="Cash profit" v={t ? egp(t.cash_profit) : "…"} bad={!!t && t.cash_profit < 0} sub="EGP" />
        <Kpi k="Caps sold" v={t?.units_sold ?? "…"} sub={t ? `${t.orders} orders` : ""} />
        <Kpi k="Average order" v={t?.avg_order ? egp(t.avg_order) : "—"} sub="EGP" />
      </div>

      {sum && t && (
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardTitle>Net sales per day</CardTitle>
            <SalesLine rows={days} />
            <TableView head={["Day", "Net sales (EGP)"]} rows={days.filter((d) => d.net_sales).map((d) => [niceDay(d.day), egp(d.net_sales)])} />
          </Card>
          <Card>
            <CardTitle>Total profit (all time)</CardTitle>
            <div className="space-y-2">
              <div><div className={cn("font-head text-3xl", sum.all_time.real_profit < 0 ? "text-bad" : "text-yellow")}>{egp(sum.all_time.real_profit)}</div><div className="text-xs font-bold uppercase text-muted">Real profit, EGP</div></div>
              <div><div className={cn("font-head text-3xl", sum.all_time.cash_profit < 0 ? "text-bad" : "text-white")}>{egp(sum.all_time.cash_profit)}</div><div className="text-xs font-bold uppercase text-muted">Cash profit, EGP</div></div>
              <p className="text-xs text-muted">Real = are caps making money. Cash = what&apos;s in your pockets (stock still on the shelf counts against it). They meet when the stock sells out.</p>
            </div>
          </Card>

          <Card className="lg:col-span-2">
            <CardTitle>Real vs cash profit per month</CardTitle>
            <ProfitBars rows={sum.by_month.map((m) => ({ ...m, real_profit: Number(m.real_profit), cash_profit: Number(m.cash_profit) }))} />
            <TableView head={["Month", "Net sales", "Real profit", "Cash profit"]} rows={sum.by_month.map((m) => [m.month, egp(m.net_sales), egp(m.real_profit), egp(m.cash_profit)])} />
          </Card>
          <Card>
            <CardTitle>Cash by method (expected now)</CardTitle>
            <div className="space-y-1.5">{sum.cash_by_method.map((m) => (
              <div key={m.id} className="flex justify-between text-sm"><span>{m.name}</span><b className={Number(m.expected) < 0 ? "text-bad" : ""}>{egp(m.expected)} EGP</b></div>))}</div>
            {Number(sum.sales_without_method) > 0 && <p className="mt-2 text-xs text-muted">{egp(sum.sales_without_method)} EGP of old sales have no payment method, so they&apos;re not in any balance.</p>}
            <Link href="/money" className="mt-2 inline-block text-sm font-bold text-light">Count cash →</Link>
          </Card>

          <Card><CardTitle>Sales by source</CardTitle><HBars rows={sum.by_source.map((r) => ({ name: r.source, amount: Number(r.net_sales) }))} /></Card>
          <Card><CardTitle>Sales by payment method</CardTitle><HBars rows={sum.by_payment_method.map((r) => ({ name: r.method, amount: Number(r.net_sales) }))} /></Card>
          <Card><CardTitle>Expenses by category</CardTitle><HBars rows={sum.by_category.filter((c) => c.kind === "expense").map((r) => ({ name: r.category, amount: Number(r.amount) }))} /></Card>

          <Card className="lg:col-span-2">
            <CardTitle>Caps</CardTitle>
            <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-sm">
              <thead className="text-left text-xs uppercase text-muted"><tr><th className="py-1.5">Cap</th><th className="text-right">Left</th><th className="text-right">Sold</th><th className="text-right">Sales</th><th className="text-right">Margin</th></tr></thead>
              <tbody>{sum.caps.map((c) => (
                <tr key={c.id} className="border-t border-line"><td className="py-2"><span className="flex items-center gap-2 font-bold"><CapIcon color={c.color} size={24} />{c.name}{c.low && <span className="rounded bg-bad px-1.5 text-[10px] font-extrabold text-ink">LOW</span>}</span></td>
                  <td className="text-right font-head">{c.left}</td><td className="text-right">{c.units_sold}</td><td className="text-right">{egp(c.net_sales)}</td><td className="text-right">{Number(c.cost_per_piece) ? egp(c.margin) : "—"}</td></tr>))}</tbody>
            </table></div>
          </Card>
          <MyDay st={st} />

          <Card className="lg:col-span-2">
            <CardTitle>Profit per event</CardTitle>
            {!sum.by_event.length ? <p className="text-sm text-muted">No sales or costs linked to an event in this period.</p> : (
              <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-sm">
                <thead className="text-left text-xs uppercase text-muted"><tr><th className="py-1.5">Event</th><th className="text-right">Sales</th><th className="text-right">Cost of caps</th><th className="text-right">Expenses</th><th className="text-right">Real profit</th></tr></thead>
                <tbody>{sum.by_event.map((e) => (
                  <tr key={e.event_id} className="border-t border-line"><td className="py-2 font-bold">{e.event}</td><td className="text-right">{egp(e.net_sales)}</td><td className="text-right">{egp(e.cost_of_caps_sold)}</td><td className="text-right">{egp(e.expenses)}</td>
                    <td className={cn("text-right font-head", e.real_profit < 0 ? "text-bad" : "text-yellow")}>{egp(e.real_profit)}</td></tr>))}</tbody>
              </table></div>)}
          </Card>
          <Card>
            <CardTitle>Promo game</CardTitle>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div><div className="font-head text-2xl">{sum.promo.codes_won}</div><div className="text-xs text-muted">codes won</div></div>
              <div><div className="font-head text-2xl">{sum.promo.codes_used}</div><div className="text-xs text-muted">used at the stand</div></div>
            </div>
            <p className="mt-2 text-sm">Discounts given with game codes: <b>{egp(sum.promo.discounts_given)} EGP</b></p>
            <p className="text-xs text-muted">Already inside net sales, not subtracted again.</p>
          </Card>

          <Card>
            <CardTitle>Partner balances</CardTitle>
            {!sum.partners.length ? <p className="text-sm text-muted">No partner money yet.</p> : sum.partners.map((p) => (
              <div key={p.member_id} className="flex justify-between border-t border-line py-1.5 text-sm first:border-t-0"><span className="font-bold">{p.member}</span><span>owed <b className="text-yellow">{egp(p.owed_now)}</b></span></div>))}
            <Link href="/money" className="mt-2 inline-block text-sm font-bold text-light">Partner money →</Link>
          </Card>
          <Card>
            <CardTitle>Special orders</CardTitle>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div><div className="font-head text-2xl">{sum.pipeline.open_leads}</div><div className="text-xs text-muted">open leads</div></div>
              <div><div className="font-head text-2xl">{egp(sum.pipeline.open_value)}</div><div className="text-xs text-muted">open value (EGP)</div></div>
              <div><div className="font-head text-2xl">{sum.pipeline.win_rate_pct != null ? sum.pipeline.win_rate_pct + "%" : "—"}</div><div className="text-xs text-muted">win rate</div></div>
              <div><div className={cn("font-head text-2xl", sum.pipeline.overdue_follow_ups > 0 && "text-bad")}>{sum.pipeline.overdue_follow_ups}</div><div className="text-xs text-muted">overdue follow-ups</div></div>
            </div>
            <Link href="/pipeline" className="mt-2 inline-block text-sm font-bold text-light">Pipeline →</Link>
          </Card>
          <Card>
            <CardTitle>Recent activity</CardTitle>
            {sum.recent_activity.map((a, i) => (
              <div key={i} className="border-t border-line py-1.5 text-sm first:border-t-0"><b>{a.member}</b> <span className="text-muted">{a.action} · {a.table}</span><div className="text-xs text-muted">{niceDay(cairoDay(a.at))}, {cairoTime(a.at)}</div></div>))}
            <Link href="/activity" className="mt-1 inline-block text-sm font-bold text-light">Full log →</Link>
          </Card>
        </div>
      )}
    </div>
  );
}

function MyDay({ st }: { st: CashierState | null }) {
  return (
    <Card className="border-yellow/60">
      <CardTitle>My day</CardTitle>
      <div className="font-head text-4xl">{st?.my_day.units ?? 0} <span className="text-lg text-muted">caps</span></div>
      <p className="mt-1 text-muted">{st?.my_day.orders ?? 0} sale{st?.my_day.orders === 1 ? "" : "s"} · <b className="text-white">{egp(st?.my_day.amount ?? 0)} EGP</b> today</p>
      <Link href="/cashier" className="mt-4 inline-block rounded-xl bg-yellow px-4 py-2.5 font-extrabold text-ink shadow-[3px_3px_0_#000]">Open Cashier →</Link>
    </Card>
  );
}

function CapsLeft({ st }: { st: CashierState | null }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {(st?.items ?? []).map((s) => (
        <div key={s.id} className="flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2">
          <CapIcon color={s.color} size={30} /><span className="font-bold">{s.name}</span>
          <span className={cn("ml-auto font-head text-xl", s.left <= s.low_stock_at ? "text-bad" : "text-yellow")}>{s.left}</span>
        </div>
      ))}
    </div>
  );
}
