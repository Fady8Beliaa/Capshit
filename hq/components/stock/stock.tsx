"use client";
import { useCallback, useEffect, useState } from "react";
import { Archive, ArchiveRestore, PackagePlus, Pencil, Plus, Receipt, SlidersHorizontal } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { live, loadRefs, nameOf, openFile, uploadFile, type Refs } from "@/lib/admin-data";
import { cairoDay, cn, downloadCsv, egp, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, Badge } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { Chips } from "@/components/ui/chips";
import Link from "next/link";
import { CapIcon } from "@/components/cap-icon";

type Cap = { id: number; name: string; color: string; price: number; start_qty: number; low_stock_at: number; cost_per_piece: number; archived_at: string | null; sort: number;
  shop_status: "live" | "coming_soon" | "hidden"; compare_at_price: number | null; description: string | null };
const SHOP: Record<Cap["shop_status"], { label: string; color: string }> = { live: { label: "On website", color: "#2E8B57" }, coming_soon: { label: "Coming soon", color: "#FCFC62" }, hidden: { label: "Hidden", color: "#8A8D91" } };
type CapNums = { id: number; left: number; total: number; units_sold: number; net_sales: number; margin: number; stock_value: number };
type Restock = { id: number; item_id: number; qty: number; cost_per_piece: number; supplier: string | null; restock_date: string; pay_method_id: number | null; paid_by: string | null; note: string | null; receipt_path: string | null; voided_at: string | null; void_reason: string | null; created_at: string };
type Adjust = { id: number; item_id: number; qty: number; cost_per_piece: number; reason: string; note: string | null; voided_at: string | null; void_reason: string | null; created_at: string };

const msg = (s?: string) => ({
  forbidden: "Admins only.", invalid: "Check the fields.", not_found: "Cap not found.", not_enough: "Not that many pieces left.",
  would_go_negative: "Can't undo: those pieces were already sold or kept.", already_voided: "Already undone.",
  set_opening_cost_first: "Set this cap's cost per piece first, so the pieces already in stock get their real cost.",
}[s ?? ""] ?? "Couldn't save.");

export function Stock() {
  const [caps, setCaps] = useState<Cap[]>([]);
  const [nums, setNums] = useState(new Map<number, CapNums>());
  const [restocks, setRestocks] = useState<Restock[]>([]);
  const [adjusts, setAdjusts] = useState<Adjust[]>([]);
  const [refs, setRefs] = useState<Refs | null>(null);
  const [error, setError] = useState(""); const [toast, setToast] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [sheet, setSheet] = useState<{ kind: "new" | "edit" | "restock" | "adjust" | "void"; cap?: Cap; target?: { table: "restock" | "adjust"; id: number; label: string } } | null>(null);
  const [n, setN] = useState(0);
  // caps held for confirmed deliveries: which orders, how many (they can't be sold at the Cashier)
  const [held, setHeld] = useState<Map<number, { id: number; ref: string; qty: number; status: string }[]>>(new Map());

  const load = useCallback(async () => {
    try {
      const sb = createClient();
      const [c, s, r, a, rf] = await Promise.all([
        sb.from("inventory_items").select("id,name,color,price,start_qty,low_stock_at,cost_per_piece,archived_at,sort,shop_status,compare_at_price,description").order("sort").order("id"),
        sb.rpc("hq_summary", { p_from: null, p_to: null }),
        sb.from("stock_restocks").select("*").order("created_at", { ascending: false }).limit(500),
        sb.from("stock_adjustments").select("*").order("created_at", { ascending: false }).limit(500),
        loadRefs(),
      ]);
      const ds = await sb.rpc("hq_deliveries", { p_status: null, p_from: null, p_to: null, p_limit: 2000 });
      const hold = new Map<number, { id: number; ref: string; qty: number; status: string }[]>();
      if (!ds.error && ds.data?.status === "ok")
        for (const d of ds.data.deliveries as { id: number; ref: string; status: string; lines: { item_id: number; qty: number }[] | null }[])
          if (["confirmed", "processing", "out_for_delivery", "failed"].includes(d.status))
            for (const l of d.lines ?? []) hold.set(l.item_id, [...(hold.get(l.item_id) ?? []), { id: d.id, ref: d.ref, qty: l.qty, status: d.status }]);
      setHeld(hold);
      const err = c.error || s.error || r.error || a.error;
      if (err) throw new Error(err.message);
      setCaps(c.data as Cap[]); setRestocks(r.data as Restock[]); setAdjusts(a.data as Adjust[]); setRefs(rf);
      setNums(new Map(((s.data?.caps ?? []) as CapNums[]).map((x) => [x.id, x])));
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load."); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const open = (s: NonNullable<typeof sheet>) => { setN((x) => x + 1); setSheet(s); };
  const done = (m: string) => { setSheet(null); setToast(m); setTimeout(() => setToast(""), 3500); load(); };
  const shown = caps.filter((c) => showArchived || !c.archived_at);
  const totals = shown.filter((c) => !c.archived_at).reduce((t, c) => {
    const x = nums.get(c.id); return { left: t.left + (x?.left ?? 0), value: t.value + (x?.stock_value ?? 0) };
  }, { left: 0, value: 0 });
  const capName = (id: number) => caps.find((c) => c.id === id)?.name ?? "Cap";
  const capColor = (id: number) => caps.find((c) => c.id === id)?.color ?? "#23427D";

  function csv() {
    downloadCsv(`capshit-stock-${cairoDay()}.csv`, [
      ["cap", "price_egp", "cost_per_piece_egp", "total_in", "left", "sold", "net_sales_egp", "margin_egp", "stock_value_egp", "archived"],
      ...caps.map((c) => { const x = nums.get(c.id); return [c.name, c.price, c.cost_per_piece, x?.total ?? "", x?.left ?? "", x?.units_sold ?? "", x?.net_sales ?? "", x?.margin ?? "", x?.stock_value ?? "", c.archived_at ? "yes" : ""]; }),
    ]);
  }

  return (
    <div>
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button onClick={() => open({ kind: "new" })}><Plus size={18} /> New cap</Button>
        <Button variant="blue" onClick={() => open({ kind: "restock" })}><PackagePlus size={18} /> Restock</Button>
        <Button variant="outline" onClick={() => open({ kind: "adjust" })}><SlidersHorizontal size={18} /> Lost / found</Button>
        <Button variant="ghost" size="sm" onClick={csv} className="ml-auto">⬇ Stock CSV</Button>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:max-w-md">
        <Card><div className="font-head text-2xl text-yellow">{totals.left}</div><div className="text-xs font-extrabold uppercase text-muted">Caps left</div></Card>
        <Card><div className="font-head text-2xl text-yellow">{egp(totals.value)}</div><div className="text-xs font-extrabold uppercase text-muted">Stock value (EGP, at cost)</div></Card>
      </div>

      <div className="overflow-x-auto rounded-2xl border-2 border-line">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-panel-2 text-left text-xs uppercase tracking-wide text-muted">
            <tr><th className="p-3">Cap</th><th className="p-3 text-right">Price</th><th className="p-3 text-right">Cost / pc</th><th className="p-3 text-right">Left</th><th className="p-3 text-right">Sold</th><th className="p-3 text-right">Net sales</th><th className="p-3 text-right">Margin</th><th className="p-3" /></tr>
          </thead>
          <tbody>
            {shown.map((c) => {
              const x = nums.get(c.id);
              const low = x && x.left <= c.low_stock_at;
              return (
                <tr key={c.id} className={cn("border-t border-line bg-panel", c.archived_at && "opacity-50")}>
                  <td className="p-3"><span className="flex items-center gap-2 font-extrabold"><CapIcon color={c.color} size={28} /> {c.name}
                    {c.archived_at ? <Badge color="#8A8D91">Archived</Badge> : <Badge color={SHOP[c.shop_status]?.color}>{SHOP[c.shop_status]?.label}</Badge>}{!c.archived_at && low && <Badge color="#FF6B6B">Low stock</Badge>}</span></td>
                  <td className="p-3 text-right">{c.compare_at_price && c.compare_at_price > c.price ? <s className="mr-1 text-muted">{egp(c.compare_at_price)}</s> : null}{egp(c.price)}</td>
                  <td className={cn("p-3 text-right", !Number(c.cost_per_piece) && "font-bold text-yellow")}>{Number(c.cost_per_piece) ? egp(c.cost_per_piece) : "not set"}</td>
                  <td className="p-3 text-right font-head text-lg">{x ? `${x.left} / ${x.total}` : "—"}
                    {!!held.get(c.id)?.length && (() => {
                      const h = held.get(c.id)!, r = h.reduce((a, o) => a + o.qty, 0);
                      return (
                        <div className="mt-1 font-body text-xs font-bold text-light" data-held={r}>
                          🛵 {r} reserved online · {Math.max(0, (x?.left ?? 0) - r)} free
                          <div className="mt-0.5 flex flex-wrap justify-end gap-1">
                            {h.map((o) => <Link key={o.id + "-" + o.ref} href={`/delivery?card=${o.id}`} className="rounded-md bg-panel-2 px-1.5 py-0.5 font-head text-[11px] text-yellow hover:underline" title={`${o.qty} for ${o.ref} (${o.status.replace(/_/g, " ")})`}>{o.ref}{o.qty > 1 ? ` ×${o.qty}` : ""}</Link>)}
                          </div>
                        </div>
                      );
                    })()}
                  </td>
                  <td className="p-3 text-right">{x?.units_sold ?? "—"}</td>
                  <td className="p-3 text-right">{x ? egp(x.net_sales) : "—"}</td>
                  <td className="p-3 text-right">{x ? egp(x.margin) : "—"}</td>
                  <td className="p-3 text-right"><Button size="sm" variant="outline" onClick={() => open({ kind: "edit", cap: c })} aria-label={`Edit ${c.name}`}><Pencil size={14} /> Edit</Button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <label className="mt-2 flex items-center gap-2 text-sm font-bold text-muted"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-yellow" /> Show archived caps</label>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Restocks</CardTitle>
          {!restocks.length && <p className="text-sm text-muted">No restocks yet.</p>}
          <div className="space-y-2">
            {restocks.map((r) => (
              <div key={r.id} className={cn("rounded-xl bg-panel-2 p-3 text-sm", r.voided_at && "opacity-55")}>
                <div className="flex items-center gap-2 font-extrabold"><CapIcon color={capColor(r.item_id)} size={22} />
                  <span className={cn(r.voided_at && "line-through")}>+{r.qty} {capName(r.item_id)} at {egp(r.cost_per_piece)}</span>
                  <span className="ml-auto font-head text-yellow">{egp(r.qty * r.cost_per_piece)} EGP</span></div>
                <div className="mt-1 text-xs text-muted">{niceDay(r.restock_date)} · {nameOf(refs?.pays ?? [], r.pay_method_id)}{r.paid_by ? ` · paid by ${nameOf(refs?.members ?? [], r.paid_by)}` : ""}{r.supplier ? ` · ${r.supplier}` : ""}</div>
                {r.note && <p className="mt-1">{r.note}</p>}
                {r.voided_at && <p className="mt-1 font-bold text-bad">Undone: {r.void_reason}</p>}
                <div className="mt-1.5 flex gap-3 text-xs font-extrabold">
                  {r.receipt_path && <button className="text-light hover:underline" onClick={() => openFile(r.receipt_path!).catch((e) => setError(e.message))}><Receipt size={13} className="inline" /> Receipt</button>}
                  {!r.voided_at && <button className="text-bad hover:underline" onClick={() => open({ kind: "void", target: { table: "restock", id: r.id, label: `+${r.qty} ${capName(r.item_id)} (and its ${egp(r.qty * r.cost_per_piece)} EGP expense)` } })}>Undo</button>}
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardTitle>Lost / found</CardTitle>
          {!adjusts.length && <p className="text-sm text-muted">No fixes yet.</p>}
          <div className="space-y-2">
            {adjusts.map((a) => (
              <div key={a.id} className={cn("rounded-xl bg-panel-2 p-3 text-sm", a.voided_at && "opacity-55")}>
                <div className="flex items-center gap-2 font-extrabold"><CapIcon color={capColor(a.item_id)} size={22} />
                  <span className={cn(a.voided_at && "line-through")}>{a.qty > 0 ? `+${a.qty} found` : `${a.qty} lost`} · {capName(a.item_id)}</span>
                  <span className="ml-auto text-xs text-muted">{niceDay(cairoDay(a.created_at))}</span></div>
                <p className="mt-1">{a.reason}{a.note ? ` · ${a.note}` : ""}</p>
                {a.voided_at && <p className="mt-1 font-bold text-bad">Undone: {a.void_reason}</p>}
                {!a.voided_at && <button className="mt-1.5 text-xs font-extrabold text-bad hover:underline" onClick={() => open({ kind: "void", target: { table: "adjust", id: a.id, label: `${a.qty > 0 ? "+" : ""}${a.qty} ${capName(a.item_id)}` } })}>Undo</button>}
              </div>
            ))}
          </div>
        </Card>
      </div>

      {toast && <div role="status" className="fixed left-1/2 top-20 z-50 -translate-x-1/2 -rotate-1 rounded-xl border-2 border-ink bg-yellow px-4 py-2.5 font-extrabold text-ink shadow-[4px_4px_0_#000]">{toast}</div>}
      {refs && sheet?.kind === "new" && <CapSheet key={n} caps={caps} onClose={() => setSheet(null)} onDone={done} />}
      {refs && sheet?.kind === "edit" && sheet.cap && <CapSheet key={n} cap={sheet.cap} caps={caps} onClose={() => setSheet(null)} onDone={done} />}
      {refs && sheet?.kind === "restock" && <RestockSheet key={n} caps={live(caps)} refs={refs} onClose={() => setSheet(null)} onDone={done} />}
      {refs && sheet?.kind === "adjust" && <AdjustSheet key={n} caps={live(caps)} nums={nums} onClose={() => setSheet(null)} onDone={done} />}
      {sheet?.kind === "void" && sheet.target && <UndoSheet key={n} target={sheet.target} onClose={() => setSheet(null)} onDone={done} />}
    </div>
  );
}

function CapSheet({ cap, caps, onClose, onDone }: { cap?: Cap; caps: Cap[]; onClose: () => void; onDone: (m: string) => void }) {
  const [name, setName] = useState(cap?.name ?? ""); const [color, setColor] = useState(cap?.color ?? "#23427D");
  const [price, setPrice] = useState(String(cap?.price ?? 400)); const [cost, setCost] = useState(cap && Number(cap.cost_per_piece) ? String(cap.cost_per_piece) : "");
  const [low, setLow] = useState(String(cap?.low_stock_at ?? 3)); const [start, setStart] = useState("0");
  const [shop, setShop] = useState<Cap["shop_status"]>(cap?.shop_status ?? "hidden");
  const [was, setWas] = useState(cap?.compare_at_price ? String(cap.compare_at_price) : "");
  const [desc, setDesc] = useState(cap?.description ?? "");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");

  async function save(archive?: boolean) {
    setError("");
    if (!name.trim()) return setError("Name is required.");
    const p = Math.round(Number(price)), l = Math.round(Number(low)), s = Math.round(Number(start)), c = Number(cost), w = was === "" ? null : Math.round(Number(was));
    if (!(p >= 0) || !(l >= 0) || (!cap && !(s >= 0)) || (cost !== "" && !(c >= 0)) || (w !== null && !(w >= 0))) return setError("Check the numbers.");
    const shopFields = { shop_status: shop, compare_at_price: w, description: desc.trim() || null };
    setBusy(true);
    const sb = createClient();
    let id = cap?.id;
    if (cap) {
      const patch: Record<string, unknown> = { name: name.trim(), color, price: p, low_stock_at: l, ...shopFields };
      if (archive !== undefined) patch.archived_at = archive ? new Date().toISOString() : null;
      const { error: e } = await sb.from("inventory_items").update(patch).eq("id", cap.id);
      if (e) { setBusy(false); return setError(e.message); }
    } else {
      const sort = Math.max(0, ...caps.map((x) => x.sort)) + 1;
      const { data, error: e } = await sb.from("inventory_items").insert({ name: name.trim(), color, price: p, low_stock_at: l, start_qty: s, sort, ...shopFields }).select("id").single();
      if (e || !data) { setBusy(false); return setError(e?.message ?? "Couldn't add."); }
      id = data.id;
    }
    if (cost !== "" && (!cap || c !== Number(cap.cost_per_piece))) {
      const { data, error: e } = await sb.rpc("hq_set_opening_cost", { p_item: id, p_cost: c });
      if (e || data?.status !== "ok") { setBusy(false); return setError("Saved, but the cost didn't: " + (e?.message ?? msg(data?.status))); }
    }
    setBusy(false);
    onDone(archive === true ? `${name} archived` : archive === false ? `${name} is back` : cap ? `${name} saved ✓` : `${name} added ✓`);
  }

  return (
    <Sheet open onClose={onClose} title={<span className="flex items-center gap-2"><CapIcon color={color} size={32} /> {cap ? "Edit cap" : "New cap"}</span>}>
      <Label htmlFor="sn">Name *</Label><Input id="sn" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Red Bull" />
      <div className="grid grid-cols-2 gap-3">
        <div><Label htmlFor="sp">Selling price (EGP)</Label><Input id="sp" type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        <div><Label htmlFor="sc">Cost per piece (EGP)</Label><Input id="sc" type="number" min={0} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="e.g. 160" /></div>
        <div><Label htmlFor="sl">Low-stock alert at</Label><Input id="sl" type="number" min={0} value={low} onChange={(e) => setLow(e.target.value)} /></div>
        {!cap && <div><Label htmlFor="ss">Pieces already in hand</Label><Input id="ss" type="number" min={0} value={start} onChange={(e) => setStart(e.target.value)} /></div>}
      </div>
      {!cap && <p className="mt-1.5 text-xs text-muted">Pieces you buy from now on: use Restock, so the expense is logged too.</p>}
      {cap && <p className="mt-1.5 text-xs text-muted">Changing the cost per piece also fixes entries that had no cost. Past sales with a cost keep theirs.</p>}
      <div className="mt-5 border-t-2 border-line pt-3">
        <h3 className="font-head text-lg">On the website</h3>
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {(Object.keys(SHOP) as Cap["shop_status"][]).map((k) => (
            <button key={k} type="button" onClick={() => setShop(k)} className={cn("rounded-xl border-2 py-2 text-sm font-extrabold", shop === k ? "border-light bg-light text-ink" : "border-line bg-panel-2")}>{SHOP[k].label}</button>
          ))}
        </div>
        <p className="mt-1 text-xs text-muted">{shop === "live" ? "Shown with its price; people can pre-order it." : shop === "coming_soon" ? "Shown as “coming soon”: people can reserve it, price TBA." : "Not on the website."}</p>
        <div className="grid grid-cols-2 gap-3">
          <div><Label htmlFor="swas">“Was” price (EGP)</Label><Input id="swas" type="number" min={0} value={was} onChange={(e) => setWas(e.target.value)} placeholder="e.g. 800" /></div>
        </div>
        <p className="mt-1 text-xs text-muted">Shown crossed out next to the price, with the % off. Leave empty for no sale.</p>
        <Label htmlFor="sdesc">Description</Label><Textarea id="sdesc" value={desc} maxLength={300} onChange={(e) => setDesc(e.target.value)} placeholder="Shown on the coming-soon card" />
      </div>
      <Label htmlFor="scol">Color</Label>
      <div className="flex items-center gap-3"><input id="scol" type="color" value={color} onChange={(e) => setColor(e.target.value.toUpperCase())} className="h-11 w-16 cursor-pointer rounded-xl border-2 border-line bg-panel-2" /><CapIcon color={color} size={52} /></div>
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button size="lg" className="mt-5 w-full" onClick={() => save()} disabled={busy}>{busy ? "Saving…" : cap ? "SAVE" : "ADD CAP"}</Button>
      {cap && <Button variant="ghost" className="mt-2 w-full" onClick={() => save(!cap.archived_at)} disabled={busy}>
        {cap.archived_at ? <><ArchiveRestore size={16} /> Bring back</> : <><Archive size={16} /> Archive (stays in history and reports)</>}</Button>}
    </Sheet>
  );
}

function RestockSheet({ caps, refs, onClose, onDone }: { caps: Cap[]; refs: Refs; onClose: () => void; onDone: (m: string) => void }) {
  const [item, setItem] = useState(""); const [qty, setQty] = useState(""); const [cost, setCost] = useState("");
  const [supplier, setSupplier] = useState(""); const [date, setDate] = useState(cairoDay()); const [pay, setPay] = useState("");
  const [paidBy, setPaidBy] = useState(""); const [note, setNote] = useState(""); const [file, setFile] = useState<File | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const cap = caps.find((c) => String(c.id) === item);
  const q = Math.round(Number(qty)), c = Number(cost);

  async function save() {
    setError("");
    if (!cap || !(q >= 1) || cost === "" || !(c >= 0) || !pay) return setError("Cap, pieces, cost per piece and payment method are required.");
    setBusy(true);
    try {
      const receipt = file ? await uploadFile(file, "restocks") : null;
      const { data, error: e } = await createClient().rpc("hq_restock", {
        p_item: cap.id, p_qty: q, p_cost: c, p_pay_method_id: Number(pay), p_paid_by: paidBy || null, p_supplier: supplier || null,
        p_date: date || null, p_note: note || null, p_receipt_path: receipt, p_tag_ids: tags.map(Number),
      });
      if (e) throw new Error(e.message);
      if (data?.status !== "ok") throw new Error(msg(data?.status));
      onDone(`+${q} ${cap.name} ✓ · ${data.left} left · ${egp(data.expense_amount)} EGP logged as Stock expense · cost now ${egp(data.new_cost_per_piece)}/pc`);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't save."); }
    setBusy(false);
  }

  return (
    <Sheet open onClose={onClose} title="📦 Restock">
      <Label htmlFor="rcap">Cap *</Label>
      <Select id="rcap" value={item} onChange={(e) => setItem(e.target.value)}><option value="">Pick…</option>{caps.map((x) => <option key={x.id} value={x.id}>{x.name}{Number(x.cost_per_piece) ? "" : " (no cost set yet)"}</option>)}</Select>
      <div className="grid grid-cols-2 gap-3">
        <div><Label htmlFor="rqty">Pieces *</Label><Input id="rqty" type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} placeholder="24" /></div>
        <div><Label htmlFor="rcost">Cost per piece (EGP) *</Label><Input id="rcost" type="number" min={0} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="160" /></div>
        <div><Label htmlFor="rdate">Date</Label><Input id="rdate" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div><Label htmlFor="rsup">Supplier</Label><Input id="rsup" value={supplier} maxLength={80} onChange={(e) => setSupplier(e.target.value)} /></div>
        <div><Label htmlFor="rpay">Paid with *</Label><Select id="rpay" value={pay} onChange={(e) => setPay(e.target.value)}><option value="">Pick…</option>{live(refs.pays).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
        <div><Label htmlFor="rby">Paid by</Label><Select id="rby" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}><option value="">The business</option>{refs.members.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.display_name} (own pocket)</option>)}</Select></div>
      </div>
      {q >= 1 && c >= 0 && cost !== "" && <p className="mt-2 font-bold text-yellow">Expense: {egp(q * c)} EGP in the Stock category</p>}
      {!!live(refs.tags).length && <><Label>Tags</Label><Chips multi size="sm" options={live(refs.tags).map((t) => ({ value: String(t.id), label: t.name, color: t.color ?? undefined }))} value={tags} onChange={(v) => setTags(v as string[])} /></>}
      <Label htmlFor="rnote">Note</Label><Textarea id="rnote" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      <Label htmlFor="rfile">Receipt (photo or PDF, up to 5 MB)</Label>
      <Input id="rfile" type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button variant="blue" size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : "ADD STOCK"}</Button>
    </Sheet>
  );
}

function AdjustSheet({ caps, nums, onClose, onDone }: { caps: Cap[]; nums: Map<number, CapNums>; onClose: () => void; onDone: (m: string) => void }) {
  const [item, setItem] = useState(""); const [dir, setDir] = useState<"lost" | "found">("lost"); const [qty, setQty] = useState("1");
  const [reason, setReason] = useState(""); const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const cap = caps.find((c) => String(c.id) === item);
  const REASONS = ["Damaged", "Lost", "Stolen", "Counted wrong", "Found in storage"];

  async function save() {
    setError("");
    const q = Math.round(Number(qty));
    if (!cap || !(q >= 1) || reason.trim().length < 2) return setError("Cap, how many and a reason are required.");
    setBusy(true);
    const { data, error: e } = await createClient().rpc("hq_adjust_stock", { p_item: cap.id, p_qty: dir === "lost" ? -q : q, p_reason: reason.trim(), p_note: note || null });
    setBusy(false);
    if (e) return setError(e.message);
    if (data?.status !== "ok") return setError(data?.status === "not_enough" ? `Only ${data.left} left.` : msg(data?.status));
    onDone(`${cap.name}: ${dir === "lost" ? "−" : "+"}${q} ✓ · ${data.left} left`);
  }

  return (
    <Sheet open onClose={onClose} title="🔧 Lost / found">
      <Label htmlFor="acap">Cap *</Label>
      <Select id="acap" value={item} onChange={(e) => setItem(e.target.value)}><option value="">Pick…</option>{caps.map((x) => <option key={x.id} value={x.id}>{x.name} ({nums.get(x.id)?.left ?? 0} left)</option>)}</Select>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {(["lost", "found"] as const).map((d) => <button key={d} type="button" onClick={() => setDir(d)} className={cn("rounded-xl border-2 py-2.5 font-extrabold", dir === d ? "border-light bg-light text-ink" : "border-line bg-panel-2")}>{d === "lost" ? "➖ Lost / damaged" : "➕ Found"}</button>)}
      </div>
      <Label htmlFor="aqty">How many *</Label><Input id="aqty" type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} />
      <Label>Reason *</Label>
      <Chips size="sm" options={REASONS.map((r) => ({ value: r, label: r }))} value={REASONS.includes(reason) ? reason : ""} onChange={(v) => setReason(v as string)} />
      <Input className="mt-2" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Or type a reason" aria-label="Reason" />
      <Label htmlFor="anote">Note</Label><Textarea id="anote" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      <p className="mt-2 text-xs text-muted">Lost pieces count at cost in real profit.</p>
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : "SAVE"}</Button>
    </Sheet>
  );
}

function UndoSheet({ target, onClose, onDone }: { target: { table: "restock" | "adjust"; id: number; label: string }; onClose: () => void; onDone: (m: string) => void }) {
  const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function save() {
    if (reason.trim().length < 2) return setError("Give a reason.");
    setBusy(true);
    const fn = target.table === "restock" ? "hq_void_restock" : "hq_void_adjustment";
    const { data, error: e } = await createClient().rpc(fn, { p_id: target.id, p_reason: reason.trim() });
    setBusy(false);
    if (e) return setError(e.message);
    if (data?.status !== "ok") return setError(msg(data?.status));
    onDone("Undone ✓");
  }
  return (
    <Sheet open onClose={onClose} title="↩︎ Undo">
      <p className="font-bold">{target.label}</p>
      <p className="mt-1 text-sm text-muted">It stays in the list (crossed out) and in the activity log, and stops counting.</p>
      <Label htmlFor="ureason">Reason *</Label><Input id="ureason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. typed the wrong quantity" />
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button variant="danger" size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "…" : "UNDO IT"}</Button>
    </Sheet>
  );
}
