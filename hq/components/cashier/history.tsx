"use client";
import { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { byId, type Lists } from "@/lib/data";
import { cairoDay, cairoTime, cn, downloadCsv, egp, niceDay, addDays } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { CapIcon } from "@/components/cap-icon";
import type { Me, Move, StockItem } from "@/lib/types";
import type { VoidTarget } from "./sheets";

const chip = (on: boolean) => cn("shrink-0 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border-2 px-3 py-1.5 text-[13px] font-extrabold cursor-pointer",
  on ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2 text-white");

export function History({ moves, stock, lists, orderTags, staff, me, onVoid }: {
  moves: Move[]; stock: StockItem[]; lists: Lists; orderTags: Map<number, number[]>;
  staff: Map<string, string>; me: Me; onVoid: (t: VoidTarget) => void;
}) {
  const [day, setDay] = useState("all");
  const [cap, setCap] = useState("all");
  const [kind, setKind] = useState("all");
  const [src, setSrc] = useState(""); const [ev, setEv] = useState(""); const [pay, setPay] = useState("");
  const [tag, setTag] = useState(""); const [who, setWho] = useState("");
  const [q, setQ] = useState(""); const [showVoid, setShowVoid] = useState(false);

  const items = useMemo(() => byId(stock), [stock]);
  const S = useMemo(() => byId(lists.sources), [lists]), E = useMemo(() => byId(lists.events), [lists]);
  const P = useMemo(() => byId(lists.pays), [lists]), T = useMemo(() => byId(lists.tags), [lists]);
  const admin = me.role === "admin";
  const today = cairoDay(), yesterday = addDays(today, -1);

  const staffName = (m: Move) => (m.staff_id ? staff.get(m.staff_id) ?? (m.staff_id === me.id ? me.display_name : "Member") : "Staff PIN (old page)");
  const tagNames = (m: Move) => (m.order_id ? (orderTags.get(m.order_id) ?? []).map((id) => T.get(String(id))?.name).filter(Boolean) as string[] : []);

  const filtered = moves.filter((m) =>
    (showVoid || !m.voided_at) &&
    (day === "all" || cairoDay(m.created_at) === day) &&
    (cap === "all" || String(m.item_id) === cap) &&
    (kind === "all" || m.kind === kind) &&
    (!src || String(m.source_id) === src) && (!ev || String(m.event_id) === ev) && (!pay || String(m.pay_method_id) === pay) &&
    (!tag || (m.order_id != null && (orderTags.get(m.order_id) ?? []).includes(Number(tag)))) &&
    (!who || (who === "legacy" ? !m.staff_id : m.staff_id === who)) &&
    (!q || [items.get(String(m.item_id))?.name, m.note, m.promo_code, staffName(m), m.order_id ? "#" + m.order_id : ""].join(" ").toLowerCase().includes(q.toLowerCase())),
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

  const canVoid = (m: Move) => !m.voided_at && (admin || (m.order_id != null && m.staff_id === me.id && cairoDay(m.created_at) === today));

  function csv() {
    downloadCsv(`capshit-sales-${today}.csv`, [
      ["date", "time", "order", "cap", "type", "qty", "list_price_egp", "price_per_piece_egp", "discount_egp", "total_egp",
       "source", "event", "payment_method", "tags", "promo_code", "staff", "cost_per_piece_egp", "note", "status", "void_reason"],
      ...[...filtered].reverse().map((m) => {
        const disc = m.kind === "sold" && m.list_price != null && m.price != null ? (Number(m.list_price) - m.price) * m.qty : "";
        return [cairoDay(m.created_at), cairoTime(m.created_at), m.order_id ?? "", items.get(String(m.item_id))?.name ?? "", m.kind, m.qty,
          m.list_price ?? "", m.kind === "sold" ? m.price : "", disc, m.kind === "sold" ? m.qty * (m.price ?? 0) : "",
          S.get(String(m.source_id))?.name ?? "", E.get(String(m.event_id))?.name ?? "", P.get(String(m.pay_method_id))?.name ?? "",
          tagNames(m).join("; "), m.promo_code ?? "", staffName(m), "", m.note ?? "", m.voided_at ? "voided" : "ok", m.void_reason ?? ""];
      }),
    ]);
  }

  const anyFilter = day !== "all" || cap !== "all" || kind !== "all" || src || ev || pay || tag || who || q;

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
        {stock.map((s) => <button key={s.id} className={chip(cap === String(s.id))} onClick={() => setCap(String(s.id))}><CapIcon color={s.color} size={20} /> {s.name}</button>)}
      </div>

      <div className="mb-2 grid grid-cols-3 gap-1.5">
        {[["all", "All"], ["sold", "💸 Sold"], ["kept", "🎁 Kept"]].map(([v, l]) => (
          <button key={v} onClick={() => setKind(v)} className={cn("rounded-xl border-2 py-2 text-sm font-extrabold cursor-pointer", kind === v ? "border-light bg-light text-ink" : "border-line bg-panel-2")}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Select value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Source"><option value="">Any source</option>{lists.sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Select value={ev} onChange={(e) => setEv(e.target.value)} aria-label="Event"><option value="">Any event</option>{lists.events.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Select value={pay} onChange={(e) => setPay(e.target.value)} aria-label="Payment"><option value="">Any payment</option>{lists.pays.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Tag"><option value="">Any tag</option>{lists.tags.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        {admin && (
          <Select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Staff"><option value="">Anyone</option>{[...staff.entries()].map(([id, n]) => <option key={id} value={id}>{n}</option>)}<option value="legacy">Staff PIN (old page)</option></Select>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <div className="relative flex-1"><Search size={16} className="absolute left-3 top-3.5 text-muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search cap, note, code, order #, staff…" className="pl-9" /></div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-bold text-muted"><input type="checkbox" checked={showVoid} onChange={(e) => setShowVoid(e.target.checked)} className="h-4 w-4 accent-yellow" /> Voided</label>
      </div>

      {anyFilter && counted.length > 0 && (
        <p className="mt-3 font-extrabold text-light">Showing: {pcs(sold)} sold{admin || who === me.id ? ` · ${egp(amount)} EGP` : ""}{kept.length ? ` · ${pcs(kept)} kept` : ""}</p>
      )}

      <div className="mt-3 space-y-2">
        {filtered.slice(0, 400).map((m) => {
          const it = items.get(String(m.item_id));
          const t = tagNames(m);
          return (
            <div key={m.id} className={cn("rounded-2xl border-2 border-line bg-panel p-3", m.voided_at && "opacity-55")}>
              <div className="flex items-start gap-2.5">
                <span className={cn("mt-0.5 rounded-md px-2 py-0.5 text-[11px] font-extrabold", m.voided_at ? "bg-bad text-ink" : m.kind === "sold" ? "bg-yellow text-ink" : "bg-light text-ink")}>
                  {m.voided_at ? "VOID" : m.kind === "sold" ? "SOLD" : "KEPT"}
                </span>
                <div className={cn("min-w-0 flex-1", m.voided_at && "line-through decoration-2")}>
                  <div className="flex flex-wrap items-center gap-x-2 font-extrabold">
                    <CapIcon color={it?.color ?? "#23427D"} size={24} /> {m.qty} × {it?.name ?? "Cap"}
                    {m.order_id && <span className="text-xs font-bold text-muted">#{m.order_id}</span>}
                  </div>
                </div>
                <span className="font-head text-yellow">{m.kind === "sold" ? `${egp(m.qty * (m.price ?? 0))} EGP` : "—"}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {m.source_id && <Badge color={S.get(String(m.source_id))?.color}>{S.get(String(m.source_id))?.name}</Badge>}
                {m.event_id && <Badge color={E.get(String(m.event_id))?.color}>{E.get(String(m.event_id))?.name}</Badge>}
                {m.pay_method_id && <Badge color={P.get(String(m.pay_method_id))?.color}>{P.get(String(m.pay_method_id))?.name}</Badge>}
                {m.promo_code && <Badge color="#FCFC62">🎟 {m.promo_code}</Badge>}
                {t.map((n) => <Badge key={n} color="#8A8D91">#{n}</Badge>)}
              </div>
              {m.note && <p className="mt-2 rounded-lg border-l-4 border-yellow bg-panel-2 px-3 py-1.5 text-sm">{m.note}</p>}
              {m.voided_at && <p className="mt-2 text-sm font-bold text-bad">Voided: {m.void_reason}</p>}
              <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted">
                <span>{niceDay(cairoDay(m.created_at))}, {cairoTime(m.created_at)} · {staffName(m)}{m.kind === "sold" && m.qty > 1 ? ` · ${egp(m.price)} each` : ""}{m.kind === "sold" && m.list_price != null && m.price != null && Number(m.list_price) > m.price ? ` · list ${egp(m.list_price)}` : ""}</span>
                {canVoid(m) && (
                  <button className="font-extrabold text-bad hover:underline cursor-pointer" onClick={() => onVoid({
                    order: m.order_id, move: m.order_id ? null : m.id,
                    label: m.order_id ? `Order #${m.order_id}: the whole basket` : `${m.qty} × ${it?.name} (old page entry)`,
                  })}>Void</button>
                )}
              </div>
            </div>
          );
        })}
        {!filtered.length && <p className="py-8 text-center text-muted">{moves.length ? "Nothing matches." : "No sales yet. Tap ＋ on a cap to start a basket."}</p>}
        {filtered.length > 400 && <p className="py-3 text-center text-sm text-muted">Showing the newest 400. Narrow the filters or download the CSV for all {filtered.length}.</p>}
      </div>
    </section>
  );
}
