"use client";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loadRefs, nameOf, type Refs } from "@/lib/admin-data";
import { addDays, cairoDay, cairoTime, cn, downloadCsv, egp } from "@/lib/utils";
import { Card, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/field";

type Pnl = { month: string; gross_sales: number; discounts: number; net_sales: number; cost_of_caps_sold: number; gross_margin: number; gifts_cost: number;
  adjustments_cost: number; operating_expenses: number; stock_purchases: number; other_income: number; real_profit: number; cash_profit: number };

const ROWS: [keyof Pnl, string, ("minus" | "total" | "")?][] = [
  ["gross_sales", "Gross sales"], ["discounts", "Discounts", "minus"], ["net_sales", "Net sales", "total"],
  ["cost_of_caps_sold", "Cost of caps sold", "minus"], ["gross_margin", "Gross margin", "total"],
  ["gifts_cost", "Gifts (kept caps, at cost)", "minus"], ["adjustments_cost", "Lost / found (at cost)", "minus"],
  ["operating_expenses", "Operating expenses", "minus"], ["other_income", "Other income"],
  ["real_profit", "Real profit", "total"], ["stock_purchases", "Stock purchases", "minus"], ["cash_profit", "Cash profit", "total"],
];
const PRESETS: [string, (t: string) => [string, string]][] = [
  ["This month", (t) => [t.slice(0, 8) + "01", t]],
  ["Last month", (t) => { const d = new Date(t.slice(0, 8) + "01T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 1); const s = d.toISOString().slice(0, 10); const e = addDays(t.slice(0, 8) + "01", -1); return [s, e]; }],
  ["Last 3 months", (t) => { const d = new Date(t.slice(0, 8) + "01T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 2); return [d.toISOString().slice(0, 10), t]; }],
  ["This year", (t) => [t.slice(0, 4) + "-01-01", t]],
  ["All time", (t) => ["2026-01-01", t]],
];

export function Reports() {
  const today = cairoDay();
  const [from, setFrom] = useState(PRESETS[4][1](today)[0]);
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<Pnl[]>([]);
  const [refs, setRefs] = useState<Refs | null>(null);
  const [error, setError] = useState(""); const [busy, setBusy] = useState("");

  useEffect(() => {
    let stop = false;
    Promise.all([createClient().rpc("hq_pnl", { p_from: from, p_to: to }), loadRefs()]).then(([r, rf]) => {
      if (stop) return;
      if (r.error) return setError(r.error.message);
      setRows((r.data?.rows ?? []) as Pnl[]); setRefs(rf); setError("");
    }).catch((e) => !stop && setError(e.message));
    return () => { stop = true; };
  }, [from, to]);

  const total = ROWS.reduce((t, [k]) => ({ ...t, [k]: rows.reduce((s, r) => s + Number(r[k] ?? 0), 0) }), {} as Record<string, number>);
  const inDays = <T,>(xs: T[], day: (x: T) => string) => xs.filter((x) => day(x) >= from && day(x) <= to);
  // fetch a day either side, then cut on Cairo days
  const gte = addDays(from, -1) + "T00:00:00Z", lte = addDays(to, 1) + "T23:59:59Z";

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(name); setError("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Export failed."); }
    setBusy("");
  }
  const R = refs;
  const f = `${from}_to_${to}`;
  const exports: [string, string, () => Promise<void>][] = R ? [
    ["P&L", "One row per month, as above", async () => downloadCsv(`capshit-pnl-${f}.csv`, [["month", ...ROWS.map(([, l]) => l)], ...rows.map((r) => [r.month, ...ROWS.map(([k]) => r[k])])])],
    ["Sales", "Every sale and keep, with source, event, payment, promo, staff and cost", async () => {
      const { data, error } = await createClient().from("inventory_moves")
        .select("id,created_at,kind,qty,price,list_price,cost_per_piece,note,voided_at,void_reason,staff_id,order_id,inventory_items(name),orders(source_id,event_id,pay_method_id,promo_code,customer_name,note,staff_id,voided_at)")
        .gte("created_at", gte).lte("created_at", lte).order("created_at").limit(20000);
      if (error) throw new Error(error.message);
      type M = { created_at: string; kind: string; qty: number; price: number | null; list_price: number | null; cost_per_piece: number | null; note: string | null; voided_at: string | null; void_reason: string | null; staff_id: string | null; order_id: number | null;
        inventory_items: { name: string } | null; orders: { source_id: number | null; event_id: number | null; pay_method_id: number | null; promo_code: string | null; customer_name: string | null; note: string | null; staff_id: string | null; voided_at: string | null } | null };
      const ms = inDays(data as unknown as M[], (m) => cairoDay(m.created_at));
      downloadCsv(`capshit-sales-${f}.csv`, [["date", "time", "order", "cap", "type", "qty", "list_price_egp", "price_per_piece_egp", "discount_egp", "total_egp", "cost_per_piece_egp", "source", "event", "payment_method", "promo_code", "customer", "staff", "note", "status", "void_reason"],
        ...ms.map((m) => { const o = m.orders; const sold = m.kind === "sold"; const lp = m.list_price ?? m.price;
          return [cairoDay(m.created_at), cairoTime(m.created_at), m.order_id ?? "", m.inventory_items?.name ?? "", m.kind, m.qty, sold ? lp ?? "" : "", sold ? m.price ?? "" : "",
            sold && lp != null && m.price != null ? Math.max(0, (lp - m.price) * m.qty) : "", sold ? m.qty * (m.price ?? 0) : "", m.cost_per_piece ?? "",
            nameOf(R.sources, o?.source_id), nameOf(R.events, o?.event_id), nameOf(R.pays, o?.pay_method_id), o?.promo_code ?? "", o?.customer_name ?? "",
            (o?.staff_id ?? m.staff_id) ? nameOf(R.members, o?.staff_id ?? m.staff_id) : "Staff PIN (old page)", o?.note ?? m.note ?? "", (m.voided_at || o?.voided_at) ? "voided" : "ok", m.void_reason ?? ""]; })]);
    }],
    ["Stock", "Per cap: price, cost, in, left, sold, sales, margin, stock value", async () => {
      const { data, error } = await createClient().rpc("hq_summary", { p_from: from, p_to: to });
      if (error) throw new Error(error.message);
      type C = { name: string; total: number; left: number; cost_per_piece: number; stock_value: number; units_sold: number; net_sales: number; cost_of_caps_sold: number; margin: number };
      downloadCsv(`capshit-stock-${f}.csv`, [["cap", "total_in", "left_now", "cost_per_piece_egp", "stock_value_egp", "sold_in_period", "net_sales_in_period_egp", "cost_of_caps_sold_egp", "margin_egp"],
        ...((data?.caps ?? []) as C[]).map((c) => [c.name, c.total, c.left, c.cost_per_piece, c.stock_value, c.units_sold, c.net_sales, c.cost_of_caps_sold, c.margin])]);
    }],
    ["Expenses", "With category, payment method, who paid, event and note", async () => {
      const { data, error } = await createClient().from("expenses").select("*").gte("expense_date", from).lte("expense_date", to).order("expense_date").limit(20000);
      if (error) throw new Error(error.message);
      downloadCsv(`capshit-expenses-${f}.csv`, [["date", "amount_egp", "category", "payment_method", "paid_by", "event", "note", "from_restock", "status", "void_reason"],
        ...(data ?? []).map((x) => [x.expense_date, x.amount, nameOf(R.categories, x.category_id), nameOf(R.pays, x.pay_method_id), x.paid_by ? nameOf(R.members, x.paid_by) : "Business", nameOf(R.events, x.event_id), x.note ?? "", x.restock_id ? "yes" : "", x.voided_at ? "voided" : "ok", x.void_reason ?? ""])]);
    }],
    ["Partner money", "Money in, pay-backs and profit shares", async () => {
      const { data, error } = await createClient().from("partner_moves").select("*").gte("move_date", from).lte("move_date", to).order("move_date").limit(20000);
      if (error) throw new Error(error.message);
      const K: Record<string, string> = { money_in: "Money in", pay_back: "Pay back", profit_share: "Profit share" };
      downloadCsv(`capshit-partner-money-${f}.csv`, [["date", "member", "kind", "amount_egp", "payment_method", "note", "status", "void_reason"],
        ...(data ?? []).map((x) => [x.move_date, nameOf(R.members, x.member_id), K[x.kind] ?? x.kind, x.amount, nameOf(R.pays, x.pay_method_id), x.note ?? "", x.voided_at ? "voided" : "ok", x.void_reason ?? ""])]);
    }],
    ["Activity log", "Every create, edit, void and sign-in", async () => {
      const { data, error } = await createClient().from("activity_log").select("at,actor,action,table_name,row_id,after").gte("at", gte).lte("at", lte).order("at").limit(50000);
      if (error) throw new Error(error.message);
      const ms = inDays(data ?? [], (a) => cairoDay(a.at));
      downloadCsv(`capshit-activity-${f}.csv`, [["date", "time", "member", "action", "table", "row"],
        ...ms.map((a) => [cairoDay(a.at), cairoTime(a.at), a.actor ? nameOf(R.members, a.actor) : a.table_name === "auth" ? `@${a.after?.username ?? ""}` : "PIN page / system", a.action, a.table_name ?? "", a.row_id ?? ""])]);
    }],
  ] : [];

  return (
    <div>
      <div className="flex flex-wrap items-end gap-2">
        <div><Label htmlFor="rf">From</Label><Input id="rf" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-10" /></div>
        <div><Label htmlFor="rt">To</Label><Input id="rt" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-10" /></div>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
          {PRESETS.map(([l, fn]) => { const [a, b] = fn(today); return (
            <button key={l} onClick={() => { setFrom(a); setTo(b); }} className={cn("shrink-0 rounded-full border-2 px-3 py-1.5 text-sm font-extrabold", from === a && to === b ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2")}>{l}</button>); })}
        </div>
      </div>
      {error && <p className="mt-3 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}

      <Card className="mt-4">
        <CardTitle>Profit and loss (EGP)</CardTitle>
        {!rows.length ? <p className="text-sm text-muted">Nothing in this period.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="text-right text-xs uppercase text-muted"><th className="py-2 text-left" />{rows.map((r) => <th key={r.month} className="px-2">{r.month}</th>)}{rows.length > 1 && <th className="px-2 text-white">Total</th>}</tr></thead>
              <tbody>
                {ROWS.map(([k, label, kind]) => (
                  <tr key={k} className={cn("border-t border-line text-right", kind === "total" && "font-extrabold")}>
                    <td className={cn("py-2 text-left", kind === "minus" && "pl-3 text-muted")}>{kind === "minus" ? "− " : ""}{label}</td>
                    {rows.map((r) => <td key={r.month} className={cn("px-2", kind === "total" && Number(r[k]) < 0 && "text-bad")}>{egp(Number(r[k]))}</td>)}
                    {rows.length > 1 && <td className={cn("px-2", kind === "total" && "text-yellow", kind === "total" && total[k] < 0 && "text-bad")}>{egp(total[k])}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-muted">Real profit = net sales + other income − cost of caps sold − gifts and losses − operating expenses. Cash profit = net sales + other income − all expenses, stock purchases included. Partner money is in neither; voided entries count nowhere.</p>
      </Card>

      <Card className="mt-4">
        <CardTitle>Exports (CSV, opens in Excel)</CardTitle>
        <div className="grid gap-2 sm:grid-cols-2">
          {exports.map(([name, hint, fn]) => (
            <button key={name} onClick={() => run(name, fn)} disabled={!!busy} className="flex items-center gap-3 rounded-xl border-2 border-line bg-panel-2 p-3 text-left hover:border-light disabled:opacity-60">
              <Download size={20} className="shrink-0 text-yellow" />
              <span><span className="block font-extrabold">{busy === name ? "Preparing…" : name}</span><span className="text-xs text-muted">{hint}</span></span>
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}
