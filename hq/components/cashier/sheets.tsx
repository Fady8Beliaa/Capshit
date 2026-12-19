"use client";
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { live, type Lists } from "@/lib/data";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { CapIcon } from "@/components/cap-icon";
import type { StockItem } from "@/lib/types";

export function KeepSheet({ item, lists, onClose, onSaved }: {
  item: StockItem | null; lists: Lists; onClose: () => void; onSaved: (msg: string) => void;
}) {
  const [qty, setQty] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!item) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;

  async function save() {
    setBusy(true); setError("");
    const { data, error: e } = await createClient().rpc("hq_keep", { p_item: item!.id, p_qty: qty, p_tags: picked.map(Number), p_note: note });
    setBusy(false);
    if (e) return setError("Couldn't save: " + e.message);
    if (data?.status === "ok") return onSaved(`Kept ${qty} × ${item!.name} ✓`);
    if (data?.status === "not_enough") return setError(`Only ${data.left} left.`);
    setError("Couldn't save. Try again.");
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
      <Chips multi size="sm" options={live(lists.tags).map((t) => ({ value: String(t.id), label: t.name, color: t.color }))} value={picked} onChange={(v) => setPicked(v as string[])} />
      <Label htmlFor="knote">Note</Label>
      <Textarea id="knote" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. for the DJ" />
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button variant="blue" size="lg" className="mt-5 w-full" onClick={save} disabled={busy || item.left < 1}>{busy ? "Saving…" : "🎁 SAVE KEEP"}</Button>
    </Sheet>
  );
}

export function EditCapSheet({ item, onClose, onSaved }: { item: StockItem | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const [name, setName] = useState(item?.name ?? ""); const [price, setPrice] = useState(item?.price ?? 0);
  const [stock, setStock] = useState(item?.start_qty ?? 0); const [color, setColor] = useState(item?.color ?? "#23427D");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  if (!item) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;
  const used = item.sold + item.kept;

  async function save() {
    setBusy(true); setError("");
    const { data, error: e } = await createClient().rpc("hq_update_item", { p_item: item!.id, p_name: name, p_price: price, p_start_qty: stock, p_color: color });
    setBusy(false);
    if (e) return setError("Couldn't save: " + e.message);
    if (data?.status === "ok") return onSaved(`${name} saved ✓`);
    if (data?.status === "below_used") return setError(`Total stock can't be below ${data.used} (already sold + kept).`);
    setError("Check the fields.");
  }

  return (
    <Sheet open onClose={onClose} title={<span className="flex items-center gap-2"><CapIcon color={color} size={32} /> Edit cap</span>}>
      <Label htmlFor="cn">Name</Label>
      <Input id="cn" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <div><Label htmlFor="cp">Price per piece (EGP)</Label><Input id="cp" type="number" min={0} value={price} onChange={(e) => setPrice(Math.max(0, Math.round(Number(e.target.value) || 0)))} /></div>
        <div><Label htmlFor="cs">Total stock</Label><Input id="cs" type="number" min={used} value={stock} onChange={(e) => setStock(Math.max(0, Math.round(Number(e.target.value) || 0)))} /></div>
      </div>
      <p className="mt-1.5 text-xs text-muted">{used} already sold or kept. Restocks with cost come in Stock (phase 3); for now raise total stock here.</p>
      <Label htmlFor="cc">Cap color</Label>
      <div className="flex items-center gap-3"><input id="cc" type="color" value={color} onChange={(e) => setColor(e.target.value.toUpperCase())} className="h-11 w-16 cursor-pointer rounded-xl border-2 border-line bg-panel-2" /><CapIcon color={color} size={56} /></div>
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : "SAVE"}</Button>
    </Sheet>
  );
}

export type VoidTarget = { order: number | null; move: number | null; label: string } | null;

export function VoidSheet({ target, onClose, onSaved }: { target: VoidTarget; onClose: () => void; onSaved: (msg: string) => void }) {
  const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  if (!target) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;
  const QUICK = ["Wrong cap", "Wrong quantity", "Wrong price", "Customer changed mind", "Test entry"];

  async function save() {
    if (!reason.trim()) return setError("Give a reason.");
    setBusy(true); setError("");
    const { data, error: e } = await createClient().rpc("hq_void", { p_order: target!.order, p_move: target!.move, p_reason: reason });
    setBusy(false);
    if (e) return setError("Couldn't void: " + e.message);
    if (data?.status === "ok") return onSaved("Voided ✓ pieces are back in stock");
    if (data?.status === "not_allowed") return setError("Staff can only void their own sales from today. Ask an admin.");
    if (data?.status === "already_void") return setError("Already voided.");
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
