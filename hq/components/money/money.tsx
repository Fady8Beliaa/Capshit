"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Receipt, Calculator } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { live, loadRefs, nameOf, openFile, setTags, uploadFile, type Refs } from "@/lib/admin-data";
import { addDays, cairoDay, cairoTime, cn, downloadCsv, egp, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardTitle } from "@/components/ui/card";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { useMe } from "@/components/me";

type Tab = "expenses" | "income" | "partners" | "cash";
type Base = { id: number; amount: number; pay_method_id: number; note: string | null; voided_at: string | null; void_reason: string | null; created_at: string };
type Expense = Base & { expense_date: string; category_id: number; paid_by: string | null; event_id: number | null; receipt_path: string | null; restock_id: number | null };
type Income = Base & { income_date: string; category_id: number; event_id: number | null };
type PartnerMove = Base & { member_id: string; kind: "money_in" | "pay_back" | "profit_share"; move_date: string };
type Partner = { member_id: string; member: string; put_in: number; paid_out_of_pocket: number; received_back: number; profit_shares: number; owed_now: number };
type CashRow = { id: number; name: string; opening: number; expected: number; last_count: { counted: number; difference: number; at: string } | null };
type Count = { id: number; pay_method_id: number; counted: number; expected: number; difference: number; note: string | null; counted_at: string; counted_by: string | null };

const KIND: Record<PartnerMove["kind"], string> = { money_in: "Money in", pay_back: "Pay back", profit_share: "Profit share" };
const TABS: [Tab, string][] = [["expenses", "💸 Expenses"], ["income", "💰 Other income"], ["partners", "🤝 Partner money"], ["cash", "🧮 Cash"]];
const RANGES = [["30", "Last 30 days"], ["90", "Last 90 days"], ["all", "All time"]] as const;

export function Money() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>("expenses");
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("90");
  const [refs, setRefs] = useState<Refs | null>(null);
  const [exps, setExps] = useState<Expense[]>([]); const [incs, setIncs] = useState<Income[]>([]); const [pms, setPms] = useState<PartnerMove[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]); const [cash, setCash] = useState<CashRow[]>([]); const [counts, setCounts] = useState<Count[]>([]);
  const [tagMap, setTagMap] = useState(new Map<number, number[]>());
  const [error, setError] = useState(""); const [toast, setToast] = useState("");
  const [sheet, setSheet] = useState<{ kind: "expense" | "income" | "partner" | "count" | "void"; method?: CashRow; target?: { table: string; id: number; label: string } } | null>(null);
  const [n, setN] = useState(0);
  const [showVoid, setShowVoid] = useState(false);

  const load = useCallback(async () => {
    try {
      const sb = createClient();
      const [rf, e, i, p, s, c, t] = await Promise.all([
        loadRefs(),
        sb.from("expenses").select("*").order("expense_date", { ascending: false }).order("id", { ascending: false }).limit(2000),
        sb.from("other_income").select("*").order("income_date", { ascending: false }).order("id", { ascending: false }).limit(2000),
        sb.from("partner_moves").select("*").order("move_date", { ascending: false }).order("id", { ascending: false }).limit(2000),
        sb.rpc("hq_summary", { p_from: null, p_to: null }),
        sb.from("cash_counts").select("*").order("counted_at", { ascending: false }).limit(200),
        sb.from("taggings").select("tag_id,entity_id").eq("entity", "expense"),
      ]);
      const err = e.error || i.error || p.error || s.error || c.error || t.error;
      if (err) throw new Error(err.message);
      setRefs(rf); setExps(e.data as Expense[]); setIncs(i.data as Income[]); setPms(p.data as PartnerMove[]); setCounts(c.data as Count[]);
      setPartners((s.data?.partners ?? []) as Partner[]); setCash(((s.data?.cash_by_method ?? []) as CashRow[]).map((m) => (m.name.toLowerCase() === "courier cash (cod)" ? { ...m, name: "With couriers (cash on delivery)" } : m)));
      const m = new Map<number, number[]>(); (t.data ?? []).forEach((x: { tag_id: number; entity_id: number }) => m.set(Number(x.entity_id), [...(m.get(Number(x.entity_id)) ?? []), x.tag_id]));
      setTagMap(m); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load."); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const open = (s: NonNullable<typeof sheet>) => { setN((x) => x + 1); setSheet(s); };
  const done = (m: string) => { setSheet(null); setToast(m); setTimeout(() => setToast(""), 3500); load(); };
  const from = range === "all" ? "" : addDays(cairoDay(), -Number(range) + 1);
  const inRange = (d: string) => !from || d >= from;
  const vis = <T extends { voided_at: string | null }>(xs: T[], day: (x: T) => string) => xs.filter((x) => (showVoid || !x.voided_at) && inRange(day(x)));
  const E = useMemo(() => vis(exps, (x) => x.expense_date), [exps, showVoid, from]); // eslint-disable-line react-hooks/exhaustive-deps
  const I = useMemo(() => vis(incs, (x) => x.income_date), [incs, showVoid, from]); // eslint-disable-line react-hooks/exhaustive-deps
  const P = useMemo(() => vis(pms, (x) => x.move_date), [pms, showVoid, from]); // eslint-disable-line react-hooks/exhaustive-deps
  const sum = (xs: { amount: number; voided_at: string | null }[]) => xs.filter((x) => !x.voided_at).reduce((t, x) => t + Number(x.amount), 0);
  const R = refs;

  function exportCsv() {
    if (!R) return;
    const day = cairoDay();
    if (tab === "expenses") downloadCsv(`capshit-expenses-${day}.csv`, [["date", "amount_egp", "category", "payment_method", "paid_by", "event", "tags", "note", "from_restock", "status", "void_reason"],
      ...[...E].reverse().map((x) => [x.expense_date, x.amount, nameOf(R.categories, x.category_id), nameOf(R.pays, x.pay_method_id), x.paid_by ? nameOf(R.members, x.paid_by) : "Business", nameOf(R.events, x.event_id), (tagMap.get(x.id) ?? []).map((t) => nameOf(R.tags, t)).join("; "), x.note ?? "", x.restock_id ? "yes" : "", x.voided_at ? "voided" : "ok", x.void_reason ?? ""])]);
    if (tab === "income") downloadCsv(`capshit-other-income-${day}.csv`, [["date", "amount_egp", "category", "payment_method", "event", "note", "status", "void_reason"],
      ...[...I].reverse().map((x) => [x.income_date, x.amount, nameOf(R.categories, x.category_id), nameOf(R.pays, x.pay_method_id), nameOf(R.events, x.event_id), x.note ?? "", x.voided_at ? "voided" : "ok", x.void_reason ?? ""])]);
    if (tab === "partners") downloadCsv(`capshit-partner-money-${day}.csv`, [["date", "member", "kind", "amount_egp", "payment_method", "note", "status", "void_reason"],
      ...[...P].reverse().map((x) => [x.move_date, nameOf(R.members, x.member_id), KIND[x.kind], x.amount, nameOf(R.pays, x.pay_method_id), x.note ?? "", x.voided_at ? "voided" : "ok", x.void_reason ?? ""])]);
    if (tab === "cash") downloadCsv(`capshit-cash-counts-${day}.csv`, [["date", "time", "payment_method", "counted_egp", "expected_egp", "difference_egp", "counted_by", "note"],
      ...counts.map((x) => [cairoDay(x.counted_at), cairoTime(x.counted_at), nameOf(R.pays, x.pay_method_id), x.counted, x.expected, x.difference, nameOf(R.members, x.counted_by), x.note ?? ""])]);
  }

  const voidBtn = (table: string, id: number, label: string) => (
    <button className="text-xs font-extrabold text-bad hover:underline" onClick={() => open({ kind: "void", target: { table, id, label } })}>Undo</button>
  );
  const row = (key: string | number, voided: boolean, left: React.ReactNode, amount: number, sign: "+" | "−" | "", meta: React.ReactNode, extra?: React.ReactNode) => (
    <div key={key} className={cn("rounded-xl border-2 border-line bg-panel p-3", voided && "opacity-55")}>
      <div className="flex items-start gap-2"><div className={cn("min-w-0 flex-1 font-extrabold", voided && "line-through")}>{left}</div>
        <span className={cn("font-head", sign === "+" ? "text-good" : "text-yellow")}>{sign}{egp(amount)} EGP</span></div>
      <div className="mt-1 text-xs text-muted">{meta}</div>{extra}
    </div>
  );

  return (
    <div>
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}
      <div className="no-scrollbar -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1">
        {TABS.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={cn("shrink-0 rounded-full border-2 px-3.5 py-2 text-sm font-extrabold cursor-pointer", tab === k ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2")}>{l}</button>)}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {tab === "expenses" && <Button onClick={() => open({ kind: "expense" })}><Plus size={18} /> Expense</Button>}
        {tab === "income" && <Button onClick={() => open({ kind: "income" })}><Plus size={18} /> Income</Button>}
        {tab === "partners" && <Button onClick={() => open({ kind: "partner" })}><Plus size={18} /> Partner entry</Button>}
        {tab !== "cash" && <Select value={range} onChange={(e) => setRange(e.target.value as typeof range)} className="h-10 w-40" aria-label="Period">{RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}
        {tab !== "cash" && <label className="flex items-center gap-2 text-sm font-bold text-muted"><input type="checkbox" checked={showVoid} onChange={(e) => setShowVoid(e.target.checked)} className="accent-yellow" /> Show undone</label>}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={exportCsv}>⬇ CSV</Button>
      </div>

      {R && tab === "expenses" && (
        <>
          <p className="mb-3 font-extrabold text-light">{E.filter((x) => !x.voided_at).length} expenses · {egp(sum(E))} EGP</p>
          <div className="space-y-2">
            {E.map((x) => row(x.id, !!x.voided_at,
              <>{nameOf(R.categories, x.category_id)}{x.restock_id && <Badge color="#23427D" className="ml-2">from restock</Badge>}{(tagMap.get(x.id) ?? []).map((t) => <Badge key={t} color={R.tags.find((g) => g.id === t)?.color ?? "#8A8D91"} className="ml-1">#{nameOf(R.tags, t)}</Badge>)}</>,
              x.amount, "−",
              <>{niceDay(x.expense_date)} · {nameOf(R.pays, x.pay_method_id)} · {x.paid_by ? `paid by ${nameOf(R.members, x.paid_by)} (own pocket)` : "business"}{x.event_id ? ` · ${nameOf(R.events, x.event_id)}` : ""}</>,
              <>{x.note && <p className="mt-1 text-sm">{x.note}</p>}{x.voided_at && <p className="mt-1 text-sm font-bold text-bad">Undone: {x.void_reason}</p>}
                <div className="mt-1.5 flex gap-3">{x.receipt_path && <button className="text-xs font-extrabold text-light hover:underline" onClick={() => openFile(x.receipt_path!).catch((e) => setError(e.message))}><Receipt size={13} className="inline" /> Receipt</button>}
                  {!x.voided_at && (x.restock_id ? <span className="text-xs text-muted">Undo it from Stock → Restocks</span> : voidBtn("expenses", x.id, `${nameOf(R.categories, x.category_id)}: ${egp(x.amount)} EGP`))}</div></>))}
            {!E.length && <p className="py-6 text-center text-muted">No expenses in this period.</p>}
          </div>
        </>
      )}

      {R && tab === "income" && (
        <>
          <p className="mb-3 font-extrabold text-light">{egp(sum(I))} EGP other income</p>
          <div className="space-y-2">
            {I.map((x) => row(x.id, !!x.voided_at, nameOf(R.categories, x.category_id), x.amount, "+",
              <>{niceDay(x.income_date)} · {nameOf(R.pays, x.pay_method_id)}{x.event_id ? ` · ${nameOf(R.events, x.event_id)}` : ""}</>,
              <>{x.note && <p className="mt-1 text-sm">{x.note}</p>}{x.voided_at ? <p className="mt-1 text-sm font-bold text-bad">Undone: {x.void_reason}</p> : <div className="mt-1.5">{voidBtn("other_income", x.id, `${nameOf(R.categories, x.category_id)}: ${egp(x.amount)} EGP`)}</div>}</>))}
            {!I.length && <p className="py-6 text-center text-muted">No other income in this period.</p>}
          </div>
        </>
      )}

      {R && tab === "partners" && (
        <>
          <Card className="mb-4">
            <CardTitle>Balances (all time)</CardTitle>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-xs uppercase text-muted"><tr><th className="py-1.5">Member</th><th className="text-right">Put in</th><th className="text-right">Paid out of pocket</th><th className="text-right">Received back</th><th className="text-right">Owed now</th><th className="text-right">Profit shares</th></tr></thead>
                <tbody>{partners.map((p) => (
                  <tr key={p.member_id} className="border-t border-line"><td className="py-2 font-extrabold">{p.member}</td><td className="text-right">{egp(p.put_in)}</td><td className="text-right">{egp(p.paid_out_of_pocket)}</td><td className="text-right">{egp(p.received_back)}</td>
                    <td className="text-right font-head text-yellow">{egp(p.owed_now)}</td><td className="text-right">{egp(p.profit_shares)}</td></tr>))}
                  {!partners.length && <tr><td colSpan={6} className="py-3 text-muted">No partners yet. Give members the Partner title in Members.</td></tr>}</tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted">Owed now = put in + paid out of pocket − paid back. Profit shares are shown apart. None of this changes profit; it only moves cash.</p>
          </Card>
          <div className="space-y-2">
            {P.map((x) => row(x.id, !!x.voided_at, <>{nameOf(R.members, x.member_id)} · {KIND[x.kind]}</>, x.amount, x.kind === "money_in" ? "+" : "−",
              <>{niceDay(x.move_date)} · {nameOf(R.pays, x.pay_method_id)}</>,
              <>{x.note && <p className="mt-1 text-sm">{x.note}</p>}{x.voided_at ? <p className="mt-1 text-sm font-bold text-bad">Undone: {x.void_reason}</p> : <div className="mt-1.5">{voidBtn("partner_moves", x.id, `${nameOf(R.members, x.member_id)} · ${KIND[x.kind]} ${egp(x.amount)} EGP`)}</div>}</>))}
            {!P.length && <p className="py-6 text-center text-muted">No partner money in this period.</p>}
          </div>
        </>
      )}

      {R && tab === "cash" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cash.map((m) => (
              <Card key={m.id}>
                <div className="flex items-center justify-between"><CardTitle>{m.name}</CardTitle><Button size="sm" variant="blue" onClick={() => open({ kind: "count", method: m })}><Calculator size={15} /> Count</Button></div>
                <div className="font-head text-3xl text-yellow">{egp(m.expected)} <small className="text-base">EGP</small></div>
                <p className="text-xs text-muted">Expected · opening {egp(m.opening)}</p>
                {m.last_count && <p className={cn("mt-2 text-sm font-bold", Number(m.last_count.difference) === 0 ? "text-good" : "text-bad")}>
                  Last count {niceDay(cairoDay(m.last_count.at))}: {egp(m.last_count.counted)} ({Number(m.last_count.difference) >= 0 ? "+" : ""}{egp(m.last_count.difference)})</p>}
              </Card>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Expected = opening + sales + other income + partner money in − expenses the business paid − pay-backs and profit shares, all in that method. Set openings in Settings → Payment methods. A count records the gap; it never changes the numbers.</p>
          <Card className="mt-4">
            <CardTitle>Counts</CardTitle>
            {!counts.length && <p className="text-sm text-muted">No counts yet.</p>}
            {counts.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-x-3 border-t border-line py-2 text-sm first:border-t-0">
                <span className="font-bold">{nameOf(R.pays, c.pay_method_id)}</span><span className="text-muted">{niceDay(cairoDay(c.counted_at))} {cairoTime(c.counted_at)} · {nameOf(R.members, c.counted_by)}</span>
                <span className="ml-auto">counted {egp(c.counted)} · expected {egp(c.expected)} · <b className={Number(c.difference) === 0 ? "text-good" : "text-bad"}>{Number(c.difference) >= 0 ? "+" : ""}{egp(c.difference)}</b></span>
                {c.note && <p className="w-full text-muted">{c.note}</p>}
              </div>
            ))}
          </Card>
        </>
      )}

      {toast && <div role="status" className="fixed left-1/2 top-20 z-50 -translate-x-1/2 -rotate-1 rounded-xl border-2 border-ink bg-yellow px-4 py-2.5 font-extrabold text-ink shadow-[4px_4px_0_#000]">{toast}</div>}
      {R && sheet?.kind === "expense" && <EntrySheet key={n} kind="expense" refs={R} onClose={() => setSheet(null)} onDone={done} />}
      {R && sheet?.kind === "income" && <EntrySheet key={n} kind="income" refs={R} onClose={() => setSheet(null)} onDone={done} />}
      {R && sheet?.kind === "partner" && <EntrySheet key={n} kind="partner" refs={R} onClose={() => setSheet(null)} onDone={done} />}
      {sheet?.kind === "count" && sheet.method && <CountSheet key={n} m={sheet.method} onClose={() => setSheet(null)} onDone={done} />}
      {sheet?.kind === "void" && sheet.target && <VoidEntry key={n} target={sheet.target} me={me.id} onClose={() => setSheet(null)} onDone={done} />}
    </div>
  );
}

function EntrySheet({ kind, refs, onClose, onDone }: { kind: "expense" | "income" | "partner"; refs: Refs; onClose: () => void; onDone: (m: string) => void }) {
  const cats = live(refs.categories).filter((c) => c.kind === (kind === "income" ? "income" : "expense"));
  const partnersFirst = [...refs.members.filter((m) => m.active)].sort((a, b) => Number(b.is_partner) - Number(a.is_partner));
  const [date, setDate] = useState(cairoDay()); const [amount, setAmount] = useState(""); const [cat, setCat] = useState("");
  const [pay, setPay] = useState(""); const [paidBy, setPaidBy] = useState(""); const [event, setEvent] = useState("");
  const [member, setMember] = useState(""); const [pk, setPk] = useState<"money_in" | "pay_back" | "profit_share">("money_in");
  const [tags, setTagsSel] = useState<string[]>([]); const [note, setNote] = useState(""); const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const isStock = cats.find((c) => String(c.id) === cat)?.is_stock;

  async function save() {
    setError("");
    const a = Number(amount);
    if (!(a > 0) || !pay || !date) return setError("Date, amount and payment method are required.");
    if (kind !== "partner" && !cat) return setError("Pick a category.");
    if (kind === "partner" && !member) return setError("Pick the member.");
    setBusy(true);
    try {
      const sb = createClient();
      const common = { amount: Math.round(a * 100) / 100, pay_method_id: Number(pay), note: note.trim() || null };
      if (kind === "expense") {
        const receipt = file ? await uploadFile(file, "expenses") : null;
        const { data, error: e } = await sb.from("expenses").insert({ ...common, expense_date: date, category_id: Number(cat), paid_by: paidBy || null, event_id: event ? Number(event) : null, receipt_path: receipt }).select("id").single();
        if (e || !data) throw new Error(e?.message ?? "Couldn't save.");
        if (tags.length) await setTags("expense", data.id, tags.map(Number));
      } else if (kind === "income") {
        const { error: e } = await sb.from("other_income").insert({ ...common, income_date: date, category_id: Number(cat), event_id: event ? Number(event) : null });
        if (e) throw new Error(e.message);
      } else {
        const { error: e } = await sb.from("partner_moves").insert({ ...common, move_date: date, member_id: member, kind: pk });
        if (e) throw new Error(e.message);
      }
      onDone(`Saved ✓ ${egp(a)} EGP`);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't save."); }
    setBusy(false);
  }

  const title = kind === "expense" ? "💸 New expense" : kind === "income" ? "💰 Other income" : "🤝 Partner money";
  return (
    <Sheet open onClose={onClose} title={title}>
      {kind === "partner" && (
        <>
          <Label>What *</Label>
          <Chips options={(Object.keys(KIND) as (keyof typeof KIND)[]).map((k) => ({ value: k, label: KIND[k] }))} value={pk} onChange={(v) => v && setPk(v as typeof pk)} />
          <p className="mt-1 text-xs text-muted">{pk === "money_in" ? "A partner puts cash into the business." : pk === "pay_back" ? "The business returns money to a member (out-of-pocket expenses or money put in)." : "A payout of profit to a partner."} Never income or an expense.</p>
          <Label htmlFor="pm">Member *</Label>
          <Select id="pm" value={member} onChange={(e) => setMember(e.target.value)}><option value="">Pick…</option>{partnersFirst.map((m) => <option key={m.id} value={m.id}>{m.display_name}{m.is_partner ? " (Partner)" : ""}</option>)}</Select>
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div><Label htmlFor="mdate">Date *</Label><Input id="mdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div><Label htmlFor="mamt">Amount (EGP) *</Label><Input id="mamt" type="number" min={0} step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></div>
      </div>
      {kind !== "partner" && (<><Label>Category *</Label>
        <Chips size="sm" options={cats.map((c) => ({ value: String(c.id), label: c.name, color: c.color ?? undefined }))} value={cat} onChange={(v) => setCat(v as string)} /></>)}
      {isStock && <p className="mt-1 text-xs font-bold text-yellow">Buying caps? Use Stock → Restock instead, so the pieces and the cost get added too.</p>}
      <Label htmlFor="mpay">Payment method *</Label>
      <Select id="mpay" value={pay} onChange={(e) => setPay(e.target.value)}><option value="">Pick…</option>{live(refs.pays).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
      {kind === "expense" && (<><Label htmlFor="mby">Paid by</Label>
        <Select id="mby" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}><option value="">The business</option>{refs.members.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.display_name} (own pocket: the business owes them)</option>)}</Select></>)}
      {kind !== "partner" && (<><Label htmlFor="mev">Event</Label>
        <Select id="mev" value={event} onChange={(e) => setEvent(e.target.value)}><option value="">None</option>{refs.events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select></>)}
      {kind === "expense" && !!live(refs.tags).length && (<><Label>Tags</Label>
        <Chips multi size="sm" options={live(refs.tags).map((t) => ({ value: String(t.id), label: t.name, color: t.color ?? undefined }))} value={tags} onChange={(v) => setTagsSel(v as string[])} /></>)}
      <Label htmlFor="mnote">Note</Label><Textarea id="mnote" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      {kind === "expense" && (<><Label htmlFor="mfile">Receipt (photo or PDF, up to 5 MB)</Label><Input id="mfile" type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></>)}
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : "SAVE"}</Button>
    </Sheet>
  );
}

function CountSheet({ m, onClose, onDone }: { m: CashRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [counted, setCounted] = useState(""); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function save() {
    const c = Number(counted);
    if (counted === "" || !Number.isFinite(c)) return setError("Type what you counted.");
    setBusy(true);
    const { data, error: e } = await createClient().rpc("hq_count_cash", { p_method: m.id, p_counted: c, p_note: note || null });
    setBusy(false);
    if (e || data?.status !== "ok") return setError(e?.message ?? "Couldn't save.");
    const d = Number(data.difference);
    onDone(d === 0 ? `${m.name}: matches ✓` : `${m.name}: ${d > 0 ? "+" : ""}${egp(d)} EGP vs expected, logged`);
  }
  return (
    <Sheet open onClose={onClose} title={`🧮 Count ${m.name}`}>
      <p className="text-muted">Expected now: <b className="text-white">{egp(m.expected)} EGP</b></p>
      <Label htmlFor="ccount">Counted (EGP) *</Label><Input id="ccount" type="number" step="0.01" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} />
      {counted !== "" && <p className="mt-2 font-bold">Difference: {egp(Number(counted) - Number(m.expected))} EGP</p>}
      <Label htmlFor="cnote">Note</Label><Textarea id="cnote" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. counted at the end of day 2" />
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button variant="blue" size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : "SAVE COUNT"}</Button>
    </Sheet>
  );
}

function VoidEntry({ target, me, onClose, onDone }: { target: { table: string; id: number; label: string }; me: string; onClose: () => void; onDone: (m: string) => void }) {
  const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function save() {
    if (reason.trim().length < 2) return setError("Give a reason.");
    setBusy(true);
    const { error: e } = await createClient().from(target.table).update({ voided_at: new Date().toISOString(), voided_by: me, void_reason: reason.trim() }).eq("id", target.id).is("voided_at", null);
    setBusy(false);
    if (e) return setError(e.message.includes("restock") ? "This came from a restock: undo it from Stock → Restocks." : e.message);
    onDone("Undone ✓");
  }
  return (
    <Sheet open onClose={onClose} title="↩︎ Undo">
      <p className="font-bold">{target.label}</p>
      <p className="mt-1 text-sm text-muted">It stays in the list (crossed out) and in the activity log, and stops counting everywhere.</p>
      <Label htmlFor="vreason">Reason *</Label><Input id="vreason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. entered twice" />
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button variant="danger" size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "…" : "UNDO IT"}</Button>
    </Sheet>
  );
}
