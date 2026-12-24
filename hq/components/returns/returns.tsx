"use client";
import { useCallback, useEffect, useState } from "react";
import { Camera, MessageCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { openFile, uploadFile } from "@/lib/admin-data";
import { cairoDay, cairoTime, cn, egp, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { NotInstalled, Toast } from "@/components/delivery/delivery";
import { deliveryError, notInstalled, waLink } from "@/components/delivery/types";

type RStatus = "requested" | "approved" | "rejected" | "received" | "resolved";
type Ret = {
  id: number; ref: string; preorder_ref: string | null; customer: string | null; phone: string; item: string | null; item_id: number | null; qty: number;
  reason: "production_defect" | "wrong_item" | "damaged_in_delivery" | "change_of_mind"; description: string | null; photos: string[] | null;
  status: RStatus; resolution: "replacement" | "refund" | "repair" | null; refund_amount: number | null; admin_note: string | null;
  order_id: number | null; created_at: string; updated_at: string | null;
};
const REASON: Record<Ret["reason"], { label: string; color: string }> = {
  production_defect: { label: "Production defect", color: "#FF6B6B" }, wrong_item: { label: "Wrong cap", color: "#e76624" },
  damaged_in_delivery: { label: "Damaged in delivery", color: "#FCFC62" }, change_of_mind: { label: "Changed their mind", color: "#A6CFD5" },
};
const STATUS: Record<RStatus, { label: string; color: string }> = {
  requested: { label: "Requested", color: "#FCFC62" }, approved: { label: "Approved", color: "#338ced" }, received: { label: "Received", color: "#A6CFD5" },
  resolved: { label: "Resolved", color: "#4ade80" }, rejected: { label: "Rejected", color: "#8A8D91" },
};
const TABS: (RStatus | "open")[] = ["open", "requested", "approved", "received", "resolved", "rejected"];

export function Returns({ focusId }: { focusId: number | null }) {
  const [rows, setRows] = useState<Ret[] | null>(null);
  const [missing, setMissing] = useState(false); const [error, setError] = useState("");
  const [tab, setTab] = useState<(typeof TABS)[number]>("open");
  const [open, setOpen] = useState<number | null>(focusId);
  const [toast, setToast] = useState("");
  const load = useCallback(async () => {
    const { data, error: e } = await createClient().rpc("hq_returns", { p_status: null });
    if (notInstalled(e)) return setMissing(true);
    if (e) return setError(e.message);
    if (data?.status !== "ok") return setError("Admins only.");
    setRows(data.returns as Ret[]); setError("");
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t) }, [load]);
  if (missing) return <NotInstalled />;
  const all = rows ?? [];
  const isOpen = (r: Ret) => ["requested", "approved", "received"].includes(r.status);
  const shown = all.filter((r) => (tab === "open" ? isOpen(r) : r.status === tab));
  const current = all.find((r) => r.id === open) ?? null;
  const count = (t: (typeof TABS)[number]) => all.filter((r) => (t === "open" ? isOpen(r) : r.status === t)).length;

  return (
    <div>
      {error && <p className="mb-4 rounded-xl bg-bad/15 p-3 font-bold text-bad">{error}</p>}
      <div className="no-scrollbar -mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cn("shrink-0 rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold", tab === t ? "border-yellow bg-yellow text-ink" : "border-line bg-panel-2")}>
            {t === "open" ? "Open" : STATUS[t].label} <span className="opacity-60">{count(t)}</span>
          </button>
        ))}
      </div>
      <div className="space-y-2">
        {shown.map((r) => (
          <button key={r.id} onClick={() => setOpen(r.id)} data-ref={r.ref}
            className={cn("block w-full rounded-2xl border-2 bg-panel p-4 text-left hover:border-light", r.reason === "production_defect" && isOpen(r) ? "border-bad" : r.id === focusId ? "border-yellow" : "border-line")}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-yellow px-2 py-0.5 font-head text-sm text-ink">{r.ref}</span>
              <Badge color={REASON[r.reason].color}>{r.reason === "production_defect" ? "⚠ " : ""}{REASON[r.reason].label}</Badge>
              <Badge color={STATUS[r.status].color}>{STATUS[r.status].label}</Badge>
              <span className="ml-auto text-xs text-muted">{niceDay(cairoDay(r.created_at))}, {cairoTime(r.created_at)}</span>
            </div>
            <div className="mt-1.5 font-extrabold">{r.customer ?? r.phone} <span className="font-normal text-muted">· {r.qty}× {r.item ?? "cap not picked"} · {r.preorder_ref}</span></div>
            {r.description && <p className="mt-1 line-clamp-2 text-sm text-white/80">{r.description}</p>}
            {!!r.photos?.length && <p className="mt-1 text-xs font-bold text-light">📷 {r.photos.length} photo{r.photos.length > 1 ? "s" : ""}</p>}
          </button>
        ))}
        {rows && !shown.length && <p className="py-8 text-center text-muted">{all.length ? "Nothing here." : "No returns yet. When a customer reports a problem from “track my order”, it lands here (and in the 🔔)."}</p>}
      </div>
      {current && <ReturnSheet key={current.id + current.status + (current.photos?.length ?? 0)} r={current} onClose={() => setOpen(null)}
        onChanged={(m) => { setToast(m); setTimeout(() => setToast(""), 3000); load() }} />}
      <Toast text={toast} />
    </div>
  );
}

function ReturnSheet({ r, onClose, onChanged }: { r: Ret; onClose: () => void; onChanged: (m: string) => void }) {
  const [act, setAct] = useState<RStatus | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const next: RStatus[] = r.status === "requested" ? ["approved", "rejected"] : r.status === "approved" ? ["received", "resolved", "rejected"] : r.status === "received" ? ["resolved"] : [];
  async function addPhoto(f: File | undefined) {
    if (!f) return; setBusy(true); setError("");
    try {
      const path = await uploadFile(f, `returns/${r.id}`);
      const { data, error: e } = await createClient().rpc("hq_return_add_photo", { p_id: r.id, p_path: path });
      if (e || data?.status !== "ok") throw new Error(e?.message ?? deliveryError(data));
      onChanged("Photo added");
    } catch (e) { setError(e instanceof Error ? e.message : "Upload failed.") }
    setBusy(false);
  }
  return (
    <Sheet open onClose={onClose} title={<span className="flex items-center gap-2">{r.ref} <Badge color={STATUS[r.status].color}>{STATUS[r.status].label}</Badge></span>}>
      <Badge color={REASON[r.reason].color} className="text-sm">{REASON[r.reason].label}</Badge>
      <div className="mt-2 font-head text-xl">{r.customer ?? "Customer"}</div>
      <div className="text-sm text-muted">{r.phone} · order {r.preorder_ref}{r.order_id ? ` · sale #${r.order_id}` : ""}</div>
      <div className="mt-1 font-bold">{r.qty}× {r.item ?? "cap not picked"}</div>
      {r.description && <p className="mt-2 rounded-xl border-l-4 border-yellow bg-panel-2 px-3 py-2">{r.description}</p>}
      <a href={waLink(r.phone, `hey, about your cap'S,hit report ${r.ref}: `)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-1.5 text-sm font-extrabold text-ink"><MessageCircle size={15} /> WhatsApp</a>

      <h3 className="mb-2 mt-5 text-sm font-extrabold uppercase tracking-wide text-muted">Photos</h3>
      <div className="flex flex-wrap gap-2">
        {(r.photos ?? []).map((p, i) => <button key={p} onClick={() => openFile(p).catch(() => {})} className="inline-flex items-center gap-1 rounded-xl border-2 border-line px-3 py-1.5 text-sm font-bold hover:border-light"><Camera size={14} /> Photo {i + 1}</button>)}
        <label className={cn("inline-flex cursor-pointer items-center gap-1 rounded-xl border-2 border-dashed border-line px-3 py-1.5 text-sm font-bold hover:border-light", busy && "opacity-50")}>
          + Add a photo they sent<input type="file" accept="image/*" className="sr-only" onChange={(e) => addPhoto(e.target.files?.[0])} disabled={busy} />
        </label>
      </div>
      {r.admin_note && <p className="mt-4 text-sm"><b>Note:</b> {r.admin_note}</p>}
      {r.resolution && <p className="mt-1 text-sm font-bold text-good">Resolved by {r.resolution}{r.refund_amount ? ` · ${egp(r.refund_amount)} EGP` : ""}</p>}
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      {next.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-2">
          {next.map((s) => <Button key={s} size="sm" variant={s === "rejected" ? "danger" : s === "resolved" ? "primary" : "blue"} onClick={() => setAct(s)}>
            {{ approved: "Approve", rejected: "Reject", received: "Cap received", resolved: "Resolve", requested: "" }[s]}</Button>)}
        </div>
      )}
      {act && <ActSheet r={r} to={act} onClose={() => setAct(null)} onDone={(m) => { setAct(null); onChanged(m) }} />}
    </Sheet>
  );
}

function ActSheet({ r, to, onClose, onDone }: { r: Ret; to: RStatus; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState("");
  const [resolution, setResolution] = useState<"replacement" | "refund" | "repair" | "">(r.reason === "change_of_mind" ? "refund" : "replacement");
  const [amount, setAmount] = useState(""); const [method, setMethod] = useState("");
  const [back, setBack] = useState(false);
  const [pays, setPays] = useState<{ id: number; name: string }[]>([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  useEffect(() => { createClient().rpc("hq_delivery_refs").then(({ data }) => { if (data?.status === "ok") setPays(data.pay_methods) }) }, []);
  async function save() {
    setError("");
    if (to === "rejected" && note.trim().length < 2) return setError("Give a reason.");
    if (to === "resolved" && resolution === "refund" && (!(Number(amount) > 0) || !method)) return setError("Add the refund amount and method.");
    setBusy(true);
    const { data, error: e } = await createClient().rpc("hq_return_update", {
      p_id: r.id, p_status: to, p_note: note.trim() || null, p_resolution: to === "resolved" ? resolution : null,
      p_refund_amount: to === "resolved" && resolution === "refund" ? Number(amount) : null, p_refund_method: to === "resolved" && resolution === "refund" ? Number(method) : null,
      p_back_to_stock: to === "resolved" && back,
    });
    setBusy(false);
    if (e) return setError(/reserved_for_delivery/.test(e.message) ? e.message.replace(/^.*reserved_for_delivery: /, "") : "Couldn't save: " + e.message);
    if (data?.status !== "ok") return setError(data?.status === "not_enough" ? `No free ${r.item ?? "cap"} left to send as a replacement.` : deliveryError(data));
    onDone(`${r.ref} → ${STATUS[to].label}`);
  }
  return (
    <Sheet open onClose={onClose} title={`${{ approved: "Approve", rejected: "Reject", received: "Cap received", resolved: "Resolve", requested: "" }[to]} · ${r.ref}`}>
      {to === "resolved" && (<>
        <Label>How? *</Label>
        <Chips options={[{ value: "replacement", label: "🧢 Replacement" }, { value: "refund", label: "💸 Refund" }, { value: "repair", label: "🧵 Repair" }]} value={resolution} onChange={(v) => setResolution(v as typeof resolution)} />
        {resolution === "replacement" && <p className="mt-2 text-xs text-muted">A free {r.item ?? "cap"} goes out, booked as kept (stock goes down by {r.qty}).</p>}
        {resolution === "refund" && (
          <div className="mt-1 grid grid-cols-2 gap-2">
            <div><Label htmlFor="ra">Amount (EGP) *</Label><Input id="ra" type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div><Label>From *</Label><Chips size="sm" options={pays.map((p) => ({ value: String(p.id), label: p.name }))} value={method} onChange={(v) => setMethod(v as string)} /></div>
          </div>)}
        {r.reason === "change_of_mind" && (
          <label className="mt-3 flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={back} onChange={(e) => setBack(e.target.checked)} className="h-5 w-5" /> Put the cap back in stock (unworn, sellable)</label>)}
      </>)}
      <Label htmlFor="an">{to === "rejected" ? "Why? *" : "Note"}</Label>
      <Textarea id="an" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button size="lg" variant={to === "rejected" ? "danger" : "primary"} className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : "SAVE"}</Button>
    </Sheet>
  );
}
