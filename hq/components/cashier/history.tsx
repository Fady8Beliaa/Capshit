"use client";
import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { byName } from "@/lib/data";
import { cairoDay, cairoTime, cn, downloadCsv, egp, niceDay, addDays } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { CapIcon } from "@/components/cap-icon";
import type { CashierState, Me, Move } from "@/lib/types";
import type { VoidTarget } from "./sheets";

const chip = (on: boolean) => cn("shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border-2 px-3 py-1.5 text-[13px] font-extrabold cursor-pointer",
  on ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2 text-white");
const OLD_PAGE = "Staff PIN (old page)";
const uniq = (xs: (string | null)[]) => [...new Set(xs.filter(Boolean) as string[])].sort();

export function History({ st, me, onVoid }: { st: CashierState; me: Me; onVoid: (t: VoidTarget) => void }) {
  const moves = st.history;
  const [day, setDay] = useState("all");
  const [cap, setCap] = useState("all");
  const [kind, setKind] = useState("all");
  const [src, setSrc] = useState(""); const [ev, setEv] = useState(""); const [pay, setPay] = useState("");
  const [tag, setTag] = useState(""); const [who, setWho] = useState("");
  const [q, setQ] = useState(""); const [showVoid, setShowVoid] = useState(false);

  const admin = me.role === "admin";
  const today = cairoDay(), yesterday = addDays(today, -1);
  const tagColor = useMemo(() => byName(st.tags), [st]);
  // filter options: what the lists offer plus anything that appears in history (archived names included)
  const opts = useMemo(() => ({
    src: uniq([...st.sources.map((s) => s.name), ...moves.map((m) => m.source)]),
    ev: uniq([...st.events.map((s) => s.name), ...moves.map((m) => m.event)]),
    pay: uniq([...st.payment_methods.map((s) => s.name), ...moves.map((m) => m.payment_method)]),
    tag: uniq([...st.tags.map((s) => s.name), ...moves.flatMap((m) => m.tags)]),
    who: uniq(moves.map((m) => m.staff ?? OLD_PAGE)),
  }), [st, moves]);

  const staffName = (m: Move) => m.staff ?? OLD_PAGE;
  const filtered = moves.filter((m) =>
    (showVoid || !m.voided_at) &&
    (day === "all" || cairoDay(m.created_at) === day) &&
    (cap === "all" || String(m.item_id) === cap) &&
    (kind === "all" || m.kind === kind) &&
    (!src || m.source === src) && (!ev || m.event === ev) && (!pay || m.payment_method === pay) &&
    (!tag || m.tags.includes(tag)) && (!who || staffName(m) === who) &&
    (!q || [m.item, m.note, m.promo_code, m.customer_name, staffName(m), m.order_id ? "#" + m.order_id : ""].join(" ").toLowerCase().includes(q.toLowerCase())),
  );
  const counted = filtered.filter((m) => !m.voided_at);
  const sold = counted.filter((m) => m.kind === "sold"), kept = counted.filter((m) => m.kind === "kept");
  const pcs = (xs: Move[]) => xs.reduce((t, m) => t + m.qty, 0);
  const amount = sold.reduce((t, m) => t + m.qty * (m.price ?? 0), 0);

  const days = useMemo(() => {
    const c = new Map<string, number>();
    moves.forEach((m) => { if (!m.voided_at) c.set(cairoDay(m.created_at), (c.get(cairoDay(m.created_at)) ?? 0) + 1); });
    return [...c.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [moves]);

  // staff: their own sales from today (the database checks the same); admins: anything
  const canVoid = (m: Move) => !m.voided_at && (admin || (m.order_id != null && m.staff === me.display_name && cairoDay(m.created_at) === today));

  function csv() {
    downloadCsv(`capshit-sales-${today}.csv`, [
      ["date", "time", "order", "cap", "type", "qty", "list_price_egp", "price_per_piece_egp", "discount_egp", "total_egp",
       "source", "event", "payment_method", "tags", "promo_code", "customer", "staff", ...(admin ? ["cost_per_piece_egp"] : []), "note", "status", "void_reason"],
      ...[...filtered].reverse().map((m) => {
        const disc = m.kind === "sold" && m.list_price != null && m.price != null ? (Number(m.list_price) - m.price) * m.qty : "";
        return [cairoDay(m.created_at), cairoTime(m.created_at), m.order_id ?? "", m.item, m.kind, m.qty,
          m.list_price ?? "", m.kind === "sold" ? m.price : "", disc, m.kind === "sold" ? m.qty * (m.price ?? 0) : "",
          m.source ?? "", m.event ?? "", m.payment_method ?? "", m.tags.join("; "), m.promo_code ?? "", m.customer_name ?? "", staffName(m),
          ...(admin ? [m.cost_per_piece ?? ""] : []), m.note ?? "", m.voided_at ? "voided" : "ok", m.void_reason ?? ""];
      }),
    ]);
  }

  const anyFilter = day !== "all" || cap !== "all" || kind !== "all" || src || ev || pay || tag || who || q;
  const sel = (label: string, v: string, set: (v: string) => void, xs: string[], any: string) => (
    <Select value={v} onChange={(e) => set(e.target.value)} aria-label={label}><option value="">{any}</option>{xs.map((x) => <option key={x} value={x}>{x}</option>)}</Select>
  );

  return (
    <section className="mt-8">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="font-head text-2xl">History <span className="font-sans text-sm font-bold text-light">{filtered.length === moves.length ? moves.length + " entries" : `${filtered.length} / ${moves.length}`}</span></h2>
        <Button variant="outline" size="sm" onClick={csv} title="Downloads what the filters show"><Download size={16} /> CSV</Button>
      </div>

      <div className="no-scrollbar -mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button className={chip(day === "all")} onClick={() => setDay("all")}>📅 All days</button>
        {days.map(([d, n]) => (
          <button key={d} className={chip(day === d)} onClick={() => setDay(d)}>
            {d === today ? "Today · " : d === yesterday ? "Yesterday · " : ""}{niceDay(d)} <span className="opacity-60">{n}</span>
          </button>
        ))}
      </div>
      <div className="no-scrollbar -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button className={chip(cap === "all")} onClick={() => setCap("all")}>🧢 All caps</button>
        {st.items.map((s) => <button key={s.id} className={chip(cap === String(s.id))} onClick={() => setCap(String(s.id))}><CapIcon color={s.color} size={20} /> {s.name}</button>)}
      </div>

      <div className="mb-2 grid grid-cols-3 gap-1.5">
        {[["all", "All"], ["sold", "💸 Sold"], ["kept", "🎁 Kept"]].map(([v, l]) => (
          <button key={v} onClick={() => setKind(v)} className={cn("rounded-xl border-2 py-2 text-sm font-extrabold cursor-pointer", kind === v ? "border-light bg-light text-ink" : "border-line bg-panel-2")}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {sel("Source", src, setSrc, opts.src, "Any source")}
        {sel("Event", ev, setEv, opts.ev, "Any event")}
        {sel("Payment", pay, setPay, opts.pay, "Any payment")}
        {sel("Tag", tag, setTag, opts.tag, "Any tag")}
        {admin && sel("Staff", who, setWho, opts.who, "Anyone")}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <div className="relative flex-1"><Search size={16} className="absolute left-3 top-3.5 text-muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search cap, note, code, customer, order #…" className="pl-9" /></div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-bold text-muted"><input type="checkbox" checked={showVoid} onChange={(e) => setShowVoid(e.target.checked)} className="h-4 w-4 accent-yellow" /> Voided</label>
      </div>

      {anyFilter && counted.length > 0 && (
        <p className="mt-3 font-extrabold text-light">Showing: {pcs(sold)} sold · {egp(amount)} EGP{kept.length ? ` · ${pcs(kept)} kept` : ""}</p>
      )}

      <div className="mt-3 space-y-2">
        {filtered.slice(0, 400).map((m) => (
          <div key={m.move_id} className={cn("rounded-2xl border-2 border-line bg-panel p-3", m.voided_at && "opacity-55")}>
            <div className="flex items-start gap-2.5">
              <span className={cn("mt-0.5 rounded-md px-2 py-0.5 text-[11px] font-extrabold", m.voided_at ? "bg-bad text-ink" : m.kind === "sold" ? "bg-yellow text-ink" : "bg-light text-ink")}>
                {m.voided_at ? "VOID" : m.kind === "sold" ? "SOLD" : "KEPT"}
              </span>
              <div className={cn("min-w-0 flex-1", m.voided_at && "line-through decoration-2")}>
                <div className="flex flex-wrap items-center gap-x-2 font-extrabold">
                  <CapIcon color={m.color} size={24} /> {m.qty} × {m.item}
                  {m.order_id && <span className="text-xs font-bold text-muted">#{m.order_id}</span>}
                </div>
              </div>
              <span className="font-head text-yellow">{m.kind === "sold" ? `${egp(m.qty * (m.price ?? 0))} EGP` : "—"}</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {m.source && <Badge color="#A6CFD5">{m.source}</Badge>}
              {m.event && <Badge color="#23427D">{m.event}</Badge>}
              {m.payment_method && <Badge color="#2E8B57">{m.payment_method}</Badge>}
              {m.promo_code && <Badge color="#FCFC62">🎟 {m.promo_code}</Badge>}
              {m.customer_name && <Badge color="#8A8D91">👤 {m.customer_name}</Badge>}
              {m.tags.map((n) => <Badge key={n} color={tagColor.get(n)?.color ?? "#8A8D91"}>#{n}</Badge>)}
            </div>
            {m.note && <p className="mt-2 rounded-lg border-l-4 border-yellow bg-panel-2 px-3 py-1.5 text-sm">{m.note}</p>}
            {m.voided_at && <p className="mt-2 text-sm font-bold text-bad">Voided: {m.void_reason}</p>}
            <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
              <span>{niceDay(cairoDay(m.created_at))}, {cairoTime(m.created_at)} · {staffName(m)}{m.kind === "sold" && m.qty > 1 ? ` · ${egp(m.price)} each` : ""}{m.kind === "sold" && m.list_price != null && m.price != null && Number(m.list_price) > m.price ? ` · list ${egp(m.list_price)}` : ""}</span>
              {canVoid(m) && (
                <button className="font-extrabold text-bad hover:underline cursor-pointer" onClick={() => onVoid({
                  order: m.order_id, move: m.order_id ? null : m.move_id,
                  label: m.order_id ? `Order #${m.order_id}: the whole basket` : `${m.qty} × ${m.item} (old page entry)`,
                })}>Void</button>
              )}
            </div>
          </div>
        ))}
        {!filtered.length && <p className="py-8 text-center text-muted">{moves.length ? "Nothing matches." : "No sales yet. Tap SELL on a cap to start a basket."}</p>}
        {filtered.length > 400 && <p className="py-3 text-center text-sm text-muted">Showing the newest 400. Narrow the filters or download the CSV for all {filtered.length}.</p>}
      </div>
    </section>
  );
}
