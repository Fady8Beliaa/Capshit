"use client";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { egp, niceDay } from "@/lib/utils";

// Validated on HQ's dark panels (dataviz validator, dark mode, surface #111214): all checks pass.
export const SERIES = { blue: "#338ced", orange: "#e76624" };
const GRID = "#2a2c31", AXIS = "#9aa0a6";
const compact = (v: number) => (Math.abs(v) >= 10000 ? `${Math.round(v / 1000)}K` : egp(v));

function Tip({ active, payload, label, fmtLabel }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; fmtLabel?: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border-2 border-line bg-panel-2 px-3 py-2 text-sm shadow-lg">
      <div className="mb-1 text-xs text-muted">{fmtLabel ? fmtLabel(String(label)) : label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="inline-block h-0.5 w-3" style={{ background: p.color }} />
          <b className="text-white">{egp(p.value)} EGP</b><span className="text-muted">{p.name}</span>
        </div>
      ))}
    </div>
  );
}

/** Net sales per day: one series, so no legend; the card title says what it is. */
export function SalesLine({ rows }: { rows: { day: string; net_sales: number }[] }) {
  if (!rows.length) return <p className="text-sm text-muted">No sales in this period.</p>;
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} strokeWidth={1} vertical={false} />
          <XAxis dataKey="day" tickFormatter={(d) => niceDay(d).replace(/^\w+ /, "")} tick={{ fill: AXIS, fontSize: 12 }} axisLine={{ stroke: GRID }} tickLine={false} minTickGap={24} />
          <YAxis tickFormatter={compact} tick={{ fill: AXIS, fontSize: 12 }} axisLine={false} tickLine={false} width={52} />
          <Tooltip content={<Tip fmtLabel={niceDay} />} cursor={{ stroke: AXIS, strokeWidth: 1 }} />
          <Line type="monotone" dataKey="net_sales" name="Net sales" stroke={SERIES.blue} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
            dot={rows.length <= 31 ? { r: 4, fill: SERIES.blue, stroke: "#111214", strokeWidth: 2 } : false} activeDot={{ r: 5, stroke: "#111214", strokeWidth: 2 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Real vs cash profit per month: two series, legend on, same order everywhere. */
export function ProfitBars({ rows }: { rows: { month: string; real_profit: number; cash_profit: number }[] }) {
  if (!rows.length) return <p className="text-sm text-muted">Nothing in this period.</p>;
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barGap={2} barCategoryGap="30%">
          <CartesianGrid stroke={GRID} strokeWidth={1} vertical={false} />
          <XAxis dataKey="month" tick={{ fill: AXIS, fontSize: 12 }} axisLine={{ stroke: GRID }} tickLine={false} />
          <YAxis tickFormatter={compact} tick={{ fill: AXIS, fontSize: 12 }} axisLine={false} tickLine={false} width={52} />
          <ReferenceLine y={0} stroke={AXIS} strokeWidth={1} />
          <Tooltip content={<Tip />} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
          <Legend iconType="rect" iconSize={10} itemSorter={null} wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: AXIS }}>{v}</span>} />
          <Bar dataKey="real_profit" name="Real profit" fill={SERIES.blue} radius={[4, 4, 0, 0]} maxBarSize={24} />
          <Bar dataKey="cash_profit" name="Cash profit" fill={SERIES.orange} radius={[4, 4, 0, 0]} maxBarSize={24} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
