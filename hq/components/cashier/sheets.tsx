"use client";
import { useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { reservedMessage } from "@/lib/data";
import { egp } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { CapIcon } from "@/components/cap-icon";
import { sellError } from "./checkout";
import type { CashierState, StockItem } from "@/lib/types";

export function KeepSheet({ item, st, onClose, onSaved }: {
  item: StockItem | null; st: CashierState; onClose: () => void; onSaved: (msg: string) => void;
}) {
  const [qty, setQty] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const names = useMemo(() => new Map(st.items.map((s) => [s.id, s.name])), [st]);
  if (!item) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;

  async function save() {
    setBusy(true); setError("");
    const { data, error: e } = await createClient().rpc("hq_sell", {
      p_kind: "kept", p_lines: [{ item_id: item!.id, qty }], p_tag_ids: picked.map(Number), p_note: note || null,
    });
    setBusy(false);
    if (e) return setError(reservedMessage(e.message) ?? "Couldn't save: " + e.message);
    if (data?.status === "ok") return onSaved(`Kept ${qty} × ${item!.name} ✓`);
    setError(sellError(data, names));
  }

  return (
    <Sheet open onClose={onClose} title={<span className="flex items-center gap-2"><CapIcon color={item.color} size={30} /> Keep {item.name}</span>}>
      <p className="text-muted">Pieces that leave stock without money: gifts, samples, own use.</p>
      <Label>Quantity <span className="text-muted">({item.left} left)</span></Label>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="One less"><Minus size={18} /></Button>
        <span className="w-10 text-center font-head text-2xl">{qty}</span>
        <Button type="button" variant="outline" size="icon" onClick={() => setQty(Math.min(item.left, qty + 1))} disabled={qty >= item.left} aria-label="One more"><Plus size={18} /></Button>
      </div>
      <Label>Reason</Label>
      <Chips multi size="sm" options={st.tags.map((t) => ({ value: String(t.id), label: t.name, color: t.color ?? undefined }))} value={picked} onChange={(v) => setPicked(v as string[])} />
      <Label htmlFor="knote">Note</Label>
      <Textarea id="knote" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. for the DJ" />
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button variant="blue" size="lg" className="mt-5 w-full" onClick={save} disabled={busy || item.left < 1}>{busy ? "Saving…" : "🎁 SAVE KEEP"}</Button>
    </Sheet>
  );
}

const RESTOCK_MSG: Record<string, string> = {
  set_opening_cost_first: "Set the cost per piece first (above), so the caps already in stock get their real cost.",
  invalid: "Check quantity, cost and payment method.", forbidden: "Admins only.", no_stock_category: "The Stock expense category is missing.",
};

/** Admins: name, price and color; cost per piece; restock (adds stock + a Stock expense in one step). */
export function EditCapSheet({ item, st, onClose, onSaved }: { item: StockItem | null; st: CashierState; onClose: () => void; onSaved: (msg: string) => void }) {
  const [name, setName] = useState(item?.name ?? ""); const [price, setPrice] = useState(item?.price ?? 0);
  const [color, setColor] = useState(item?.color ?? "#23427D");
  const [cost, setCost] = useState(item?.cost_per_piece ? String(item.cost_per_piece) : "");
  const [rq, setRq] = useState(""); const [rc, setRc] = useState(""); const [rp, setRp] = useState("");
  const [busy, setBusy] = useState(""); const [error, setError] = useState("");
  if (!item) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;

  async function saveBasics() {
    if (!name.trim()) return setError("Name is required.");
    setBusy("basics"); setError("");
    const { error: e } = await createClient().from("inventory_items").update({ name: name.trim(), price, color }).eq("id", item!.id);
    setBusy("");
    if (e) return setError(e.code === "23514" ? "Check the name and price." : "Couldn't save: " + e.message);
    onSaved(`${name.trim()} saved ✓`);
  }
  async function saveCost() {
    const c = Number(cost);
    if (!cost || !Number.isFinite(c) || c < 0) return setError("Cost per piece: a number of EGP.");
    setBusy("cost"); setError("");
    const { data, error: e } = await createClient().rpc("hq_set_opening_cost", { p_item: item!.id, p_cost: c });
    setBusy("");
    if (e || data?.status !== "ok") return setError("Couldn't save the cost: " + (e?.message ?? data?.status));
    onSaved(`${item!.name}: cost ${egp(c)} EGP/pc ✓${data.old_entries_stamped ? ` (${data.old_entries_stamped} earlier entries updated)` : ""}`);
  }
  async function restock() {
    const q = Math.round(Number(rq)), c = Number(rc);
    if (!(q >= 1) || !(c >= 0) || rc === "" || !rp) return setError("Restock: quantity, cost per piece and who paid how.");
    setBusy("restock"); setError("");
    const { data, error: e } = await createClient().rpc("hq_restock", { p_item: item!.id, p_qty: q, p_cost: c, p_pay_method_id: Number(rp) });
    setBusy("");
    if (e) return setError("Couldn't restock: " + e.message);
    if (data?.status !== "ok") return setError(RESTOCK_MSG[data?.status] ?? "Couldn't restock.");
    onSaved(`+${q} ${item!.name} ✓ · ${data.left} left · ${egp(data.expense_amount)} EGP logged as Stock expense`);
  }

  return (
    <Sheet open onClose={onClose} title={<span className="flex items-center gap-2"><CapIcon color={color} size={32} /> {item.name}</span>}>
      <p className="text-sm text-muted">{item.total} total · {item.sold} sold · {item.kept} kept · <b className="text-white">{item.left} left</b></p>

      <Label htmlFor="cn">Name</Label>
      <Input id="cn" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <div className="grid grid-cols-[1fr_auto] items-end gap-3">
        <div><Label htmlFor="cp">Price per piece (EGP)</Label><Input id="cp" type="number" min={0} value={price} onChange={(e) => setPrice(Math.max(0, Math.round(Number(e.target.value) || 0)))} /></div>
        <div className="flex items-center gap-2"><input id="cc" type="color" value={color} onChange={(e) => setColor(e.target.value.toUpperCase())} className="h-11 w-14 cursor-pointer rounded-xl border-2 border-line bg-panel-2" aria-label="Cap color" /><CapIcon color={color} size={44} /></div>
      </div>
      <Button className="mt-3 w-full" onClick={saveBasics} disabled={!!busy}>{busy === "basics" ? "Saving…" : "SAVE NAME, PRICE, COLOR"}</Button>

      <div className="mt-6 border-t-2 border-line pt-3">
        <h3 className="font-head text-lg">Cost per piece</h3>
        <p className="text-sm text-muted">What one cap cost you. Used for real profit; sales logged without a cost get it too.</p>
        <div className="mt-2 flex gap-2">
          <Input type="number" min={0} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="e.g. 160" aria-label="Cost per piece" />
          <Button variant="blue" onClick={saveCost} disabled={!!busy}>{busy === "cost" ? "…" : "SET"}</Button>
        </div>
      </div>

      <div className="mt-6 border-t-2 border-line pt-3">
        <h3 className="font-head text-lg">Restock</h3>
        <p className="text-sm text-muted">Adds the pieces and logs what you paid as a Stock expense.</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div><Label htmlFor="rq">Pieces</Label><Input id="rq" type="number" min={1} value={rq} onChange={(e) => setRq(e.target.value)} placeholder="24" /></div>
          <div><Label htmlFor="rc">Cost / piece (EGP)</Label><Input id="rc" type="number" min={0} step="0.01" value={rc} onChange={(e) => setRc(e.target.value)} placeholder="160" /></div>
        </div>
        <Label htmlFor="rp">Paid with</Label>
        <Select id="rp" value={rp} onChange={(e) => setRp(e.target.value)}><option value="">Pick…</option>{st.payment_methods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        <Button variant="blue" className="mt-3 w-full" onClick={restock} disabled={!!busy}>{busy === "restock" ? "Saving…" : "ADD STOCK"}</Button>
      </div>
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
    </Sheet>
  );
}

export type VoidTarget = { order: number | null; move: number | null; label: string } | null;

export function VoidSheet({ target, onClose, onSaved }: { target: VoidTarget; onClose: () => void; onSaved: (msg: string) => void }) {
  const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  if (!target) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;
  const QUICK = ["Wrong cap", "Wrong quantity", "Wrong price", "Customer changed mind", "Test entry"];

  async function save() {
    if (reason.trim().length < 2) return setError("Give a reason.");
    setBusy(true); setError("");
    const sb = createClient();
    const { data, error: e } = target!.order
      ? await sb.rpc("hq_void_order", { p_order_id: target!.order, p_reason: reason.trim() })
      : await sb.rpc("hq_void_move", { p_move_id: target!.move, p_reason: reason.trim() });
    setBusy(false);
    if (e && /delivery_sale/.test(e.message)) return setError("This sale came from a delivered order, so it can't be voided here. Use Returns (refund, replacement or repair) so the delivery, the fee and the cash stay right.");
    if (e) return setError("Couldn't void: " + e.message);
    if (data?.status === "ok") return onSaved("Voided ✓ pieces are back in stock");
    if (data?.status === "forbidden") return setError("Staff can only void their own sales from today. Ask an admin.");
    if (data?.status === "already_voided") return setError("Already voided.");
    setError("Couldn't void. Try again.");
  }

  return (
    <Sheet open onClose={onClose} title="↩︎ Void">
      <p className="font-bold">{target.label}</p>
      <p className="mt-1 text-sm text-muted">It stays in history (crossed out) and in the activity log, and stops counting in totals. Any promo code on it becomes usable again.</p>
      <Label htmlFor="vr">Reason *</Label>
      <Chips size="sm" options={QUICK.map((q) => ({ value: q, label: q }))} value={QUICK.includes(reason) ? reason : ""} onChange={(v) => setReason(v as string)} />
      <Input id="vr" className="mt-2" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Or type a reason" />
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button variant="danger" size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Voiding…" : "VOID IT"}</Button>
    </Sheet>
  );
}
