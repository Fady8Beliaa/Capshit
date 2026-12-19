"use client";
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { addDays, cairoDay, cairoTime, cn, downloadCsv, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";

type Row = { id: number; at: string; actor: string | null; action: string; table_name: string | null; row_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null };

const AREA_LABEL: Record<string, string> = {
  inventory_moves: "Sales & keeps", orders: "Orders", inventory_items: "Caps", profiles: "Members", auth: "Sign-in",
  sources: "Sources", events: "Events", payment_methods: "Payment methods", tags: "Tags", taggings: "Tags",
  stock_restocks: "Restocks", stock_adjustments: "Stock fixes", expenses: "Expenses", other_income: "Other income",
  partner_moves: "Partner money", cash_counts: "Cash counts", money_categories: "Money categories",
  pipelines: "Pipelines", pipeline_stages: "Pipeline stages", leads: "Leads", lead_activities: "Lead notes",
};
const SKIP = new Set(["created_at", "id", "updated_at"]);

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** Readable "field: before → after" text. Member ids become names, timestamps become Cairo time. */
function changes(r: Row, names: Map<string, string>): string {
  const b = r.before ?? {}, a = r.after ?? {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !SKIP.has(k) && JSON.stringify(b[k]) !== JSON.stringify(a[k]));
  const v = (x: unknown) => {
    if (x == null) return "—";
    if (typeof x === "object") return JSON.stringify(x);
    const t = String(x);
    if (names.has(t)) return names.get(t)!;
    if (ISO.test(t)) return `${niceDay(cairoDay(t))} ${cairoTime(t)}`;
    return t;
  };
  if (r.action === "insert") return keys.filter((k) => a[k] != null).map((k) => `${k}: ${v(a[k])}`).join(" · ");
  if (r.action === "delete") return keys.filter((k) => b[k] != null).map((k) => `${k}: ${v(b[k])}`).join(" · ");
  return keys.map((k) => `${k}: ${v(b[k])} → ${v(a[k])}`).join(" · ");
}

/** Who did it: a member's name, the username on sign-in rows, or the old PIN pages / system. */
const actorOf = (r: Row, names: Map<string, string>) =>
  (r.actor && names.get(r.actor)) ?? (r.table_name === "auth" ? `@${(r.after?.username as string) ?? "?"}` : "PIN page / system");

export function Activity() {
  const today = cairoDay();
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [rows, setRows] = useState<Row[]>([]);
  const [who, setWho] = useState(""); const [area, setArea] = useState(""); const [action, setAction] = useState("");
  const [error, setError] = useState(""); const [loadedFor, setLoadedFor] = useState("");
  const loading = loadedFor !== `${from}|${to}`;
  const [names, setNames] = useState(new Map<string, string>());

  useEffect(() => {
    createClient().from("profiles").select("id,display_name").then(({ data }) =>
      setNames(new Map((data ?? []).map((p: { id: string; display_name: string }) => [p.id, p.display_name]))));
  }, []);

  useEffect(() => {
    // fetch a day either side, then cut exactly on Cairo days
    createClient().from("activity_log").select("*")
      .gte("at", addDays(from, -1) + "T00:00:00Z").lte("at", addDays(to, 1) + "T23:59:59Z")
      .order("at", { ascending: false }).limit(5000)
      .then(({ data, error: e }) => {
        setLoadedFor(`${from}|${to}`);
        if (e) return setError(e.message);
        setRows(((data ?? []) as Row[]).filter((r) => cairoDay(r.at) >= from && cairoDay(r.at) <= to));
        setError("");
      });
  }, [from, to]);

  const people = useMemo(() => [...new Set(rows.map((r) => actorOf(r, names)))].sort(), [rows, names]);
  const areas = useMemo(() => [...new Set(rows.map((r) => r.table_name ?? ""))].filter(Boolean).sort(), [rows]);
  const actions = useMemo(() => [...new Set(rows.map((r) => r.action))].sort(), [rows]);
  const shown = rows.filter((r) => (!who || actorOf(r, names) === who) && (!area || r.table_name === area) && (!action || r.action === action));

  return (
    <div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div><Label htmlFor="af">From</Label><Input id="af" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><Label htmlFor="at">To</Label><Input id="at" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
        <div><Label>Member</Label><Select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Anyone</option>{people.map((p) => <option key={p}>{p}</option>)}</Select></div>
        <div><Label>Area</Label><Select value={area} onChange={(e) => setArea(e.target.value)}><option value="">All areas</option>{areas.map((a) => <option key={a} value={a}>{AREA_LABEL[a] ?? a}</option>)}</Select></div>
        <div><Label>Action</Label><Select value={action} onChange={(e) => setAction(e.target.value)}><option value="">All actions</option>{actions.map((a) => <option key={a}>{a}</option>)}</Select></div>
      </div>
      <div className="mt-3 flex items-center justify-between">
        <span className="text-sm font-bold text-light">{loading ? "Loading…" : `${shown.length} entries`}</span>
        <Button variant="outline" size="sm" onClick={() => downloadCsv(`capshit-activity-${from}-to-${to}.csv`, [
          ["date", "time", "member", "action", "area", "row", "details"],
          ...shown.map((r) => [cairoDay(r.at), cairoTime(r.at), actorOf(r, names), r.action, AREA_LABEL[r.table_name ?? ""] ?? r.table_name ?? "", (r.row_id && names.get(r.row_id)) ?? r.row_id ?? "", changes(r, names)]),
        ])}><Download size={16} /> CSV</Button>
      </div>
      {error && <p className="mt-3 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}
      <div className="mt-3 overflow-hidden rounded-2xl border-2 border-line">
        {shown.slice(0, 500).map((r) => (
          <div key={r.id} className="grid gap-1 border-b border-line bg-panel px-4 py-3 last:border-b-0 sm:grid-cols-[150px_140px_1fr]">
            <div className="text-sm text-muted">{niceDay(cairoDay(r.at))}, {cairoTime(r.at)}</div>
            <div className="font-extrabold">{actorOf(r, names)}</div>
            <div className="min-w-0">
              <span className={cn("mr-2 rounded-md px-1.5 py-0.5 text-[11px] font-extrabold uppercase",
                r.action === "void" || r.action === "login_failed" || r.action === "delete" ? "bg-bad text-ink" : r.action === "insert" ? "bg-yellow text-ink" : "bg-light text-ink")}>{r.action}</span>
              <span className="font-bold">{AREA_LABEL[r.table_name ?? ""] ?? r.table_name}</span>{r.row_id && <span className="text-muted"> {names.has(r.row_id) ? `· ${names.get(r.row_id)}` : `#${r.row_id}`}</span>}
              <p className="mt-1 break-words text-sm text-white/80">{changes(r, names)}</p>
            </div>
          </div>
        ))}
        {!shown.length && !loading && <p className="bg-panel p-6 text-center text-muted">Nothing in this range.</p>}
      </div>
      {shown.length > 500 && <p className="mt-2 text-center text-sm text-muted">Showing 500 of {shown.length}. The CSV has all of them.</p>}
    </div>
  );
}
