"use client";
import { useMemo, useState } from "react";
import { Camera, ExternalLink, MapPin, MessageCircle, Phone } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { openFile, uploadFile } from "@/lib/admin-data";
import { SITE_URL } from "@/lib/env";
import { cairoDay, cairoTime, cn, egp, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { CapIcon } from "@/components/cap-icon";
import {
  ACTION, COURIER_MOVES, NEEDS_REASON, NEXT, STATUS, deliveryError, mapsLink, telLink, waLink, waMessage,
  notInstalled, type DStatus, type Delivery, type Refs,
} from "./types";

const REASONS: Partial<Record<DStatus, string[]>> = {
  failed: ["No answer", "Wrong address", "Not home", "Refused at the door", "Couldn't find the place"],
  returned: ["Customer refused", "Too many failed tries", "Wrong order", "Customer cancelled"],
  cancelled: ["Customer cancelled", "Out of stock", "Fake order", "Ordered twice"],
};

/** Call / WhatsApp / Maps buttons: big enough for a thumb on a bike. */
export function ContactButtons({ d, big = false }: { d: Delivery; big?: boolean }) {
  const cls = cn("inline-flex items-center justify-center gap-1.5 rounded-xl font-extrabold", big ? "h-12 px-4 text-base" : "h-9 px-3 text-sm");
  return (
    <div className={cn("flex flex-wrap gap-2", big && "grid grid-cols-3")}>
      <a href={telLink(d.phone)} className={cn(cls, "bg-light text-ink")}><Phone size={big ? 19 : 15} /> Call</a>
      <a href={waLink(d.phone)} target="_blank" rel="noopener noreferrer" className={cn(cls, "bg-[#25D366] text-ink")}><MessageCircle size={big ? 19 : 15} /> WhatsApp</a>
      <a href={mapsLink(d)} target="_blank" rel="noopener noreferrer" className={cn(cls, "border-2 border-line bg-panel-2")}><MapPin size={big ? 19 : 15} /> Maps</a>
    </div>
  );
}

export function DeliveryDrawer({ d, refs, admin, onClose, onChanged }: {
  d: Delivery; refs: Refs; admin: boolean; onClose: () => void; onChanged: (msg: string) => void;
}) {
  const [move, setMove] = useState<DStatus | null>(null);
  const [edit, setEdit] = useState(false);
  const [details, setDetails] = useState(false);
  const openRun = ["confirmed", "processing", "out_for_delivery", "failed"].includes(d.status);
  const names = useMemo(() => new Map((d.lines ?? []).map((l) => [l.item_id, l.item])), [d]);
  const next = NEXT[d.status].filter((s) => admin || COURIER_MOVES.includes(s));
  const editable = admin && ["confirmed", "processing", "failed"].includes(d.status);
  const msgKind = d.status === "delivered" ? "delivered" : d.status === "failed" ? "failed" : d.status === "out_for_delivery" ? "out_for_delivery" : ["confirmed", "processing"].includes(d.status) ? "confirmed" : null;

  return (
    <Sheet open onClose={onClose} title={<span className="flex items-center gap-2">{d.ref} <Badge color={STATUS[d.status].color}>{STATUS[d.status].label}</Badge></span>}>
      {/* customer */}
      <section className="space-y-1.5">
        <div className="font-head text-xl">{d.customer_name}</div>
        <div className="text-sm text-muted">{d.phone}</div>
        {d.address && <div className="font-bold">{d.address}</div>}
        {(d.zone || d.governorate) && <div className="text-sm text-light">{[d.zone, d.governorate].filter(Boolean).join(", ")}</div>}
        {d.landmark && <div className="text-sm">📍 {d.landmark}</div>}
        {d.preferred_slot && <div className="text-sm">🕒 {d.preferred_slot}</div>}
        {d.note && <p className="rounded-lg border-l-4 border-yellow bg-panel-2 px-3 py-1.5 text-sm">{d.note}</p>}
        <div className="flex flex-wrap items-center gap-2 pt-1.5"><ContactButtons d={d} />
          {openRun && admin && <button onClick={() => setDetails(true)} className="text-sm font-bold text-light hover:underline">✎ Edit details</button>}</div>
        {msgKind && (
          <a href={waLink(d.phone, waMessage(msgKind, d, SITE_URL))} target="_blank" rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1.5 text-sm font-bold text-[#25D366] hover:underline">
            <MessageCircle size={15} /> Send the “{msgKind.replace(/_/g, " ")}” message <ExternalLink size={13} />
          </a>
        )}
      </section>

      {/* order */}
      <section className="mt-4 rounded-2xl border-2 border-line bg-panel-2 p-3">
        {(d.lines ?? []).map((l) => (
          <div key={l.item_id} className="flex items-center gap-2 py-1"><CapIcon color={l.color} size={24} /><span className="font-bold">{l.qty}× {l.item}</span><span className="ml-auto text-muted">{egp(l.price * l.qty)}</span></div>
        ))}
        <div className="flex justify-between border-t border-line pt-1.5 text-sm"><span className="text-muted">Delivery fee</span><span>{egp(d.fee_charged)}</span></div>
        <div className="mt-1 flex items-baseline justify-between">
          <span className="text-sm font-bold">{d.payment_timing === "prepaid" ? `Prepaid${d.pay_method ? ` · ${d.pay_method}` : ""}` : "To collect (cash on delivery)"}</span>
          <span className="font-head text-2xl text-yellow">{egp(d.payment_timing === "prepaid" ? 0 : d.to_collect)} <small className="text-sm">EGP</small></span>
        </div>
        <div className="mt-1 text-xs text-muted">
          {d.method}{d.courier ? ` · ${d.courier}` : " · no courier yet"}{d.scheduled_for ? ` · ${niceDay(d.scheduled_for)}` : ""}
          {admin && d.courier_cost != null ? ` · costs us ${egp(d.courier_cost)}` : ""}{d.attempts > 1 ? ` · ${d.attempts} tries` : ""}
        </div>
        {d.collected != null && <div className="mt-1 text-sm font-bold text-good">Collected {egp(d.collected)} EGP{d.collected_method ? ` · ${d.collected_method === "Courier cash (COD)" ? "cash, with the courier" : d.collected_method}` : ""}{d.settlement_id ? " · settled" : ""}</div>}
      </section>

      {/* actions */}
      {(next.length > 0 || editable) && (
        <section className="mt-4 flex flex-wrap gap-2">
          {next.map((s) => (
            <Button key={s} size="sm" variant={s === "delivered" ? "primary" : s === "out_for_delivery" || s === "processing" ? "blue" : NEEDS_REASON.includes(s) ? "danger" : "outline"} onClick={() => setMove(s)}>
              {ACTION[s]}
            </Button>
          ))}
          {editable && <Button size="sm" variant="ghost" onClick={() => setEdit(true)}>✎ Edit courier / date / fee</Button>}
        </section>
      )}

      {/* timeline */}
      <section className="mt-5">
        <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-muted">Timeline</h3>
        <ol className="space-y-2 border-l-2 border-line pl-4">
          {(d.timeline ?? []).map((e, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full" style={{ background: STATUS[e.status as DStatus]?.color ?? "#9aa0a6" }} />
              <div className="text-sm"><b>{STATUS[e.status as DStatus]?.label ?? e.status}</b>{e.note ? <span className="text-muted"> · {e.note}</span> : null}</div>
              <div className="text-xs text-muted">{niceDay(cairoDay(e.at))}, {cairoTime(e.at)}{e.by ? ` · ${e.by}` : ""}</div>
              {e.proof && <button onClick={() => openFile(e.proof!).catch(() => {})} className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-light underline"><Camera size={13} /> proof photo</button>}
            </li>
          ))}
        </ol>
      </section>

      {move && <MoveSheet key={move} d={d} to={move} refs={refs} admin={admin} names={names} onClose={() => setMove(null)} onDone={(m) => { setMove(null); onChanged(m) }} />}
      {details && <DetailsSheet d={d} refs={refs} admin={admin} onClose={() => setDetails(false)} onDone={(m) => { setDetails(false); onChanged(m) }} />}
      {edit && <EditSheet d={d} refs={refs} onClose={() => setEdit(false)} onDone={(m) => { setEdit(false); onChanged(m) }} />}
    </Sheet>
  );
}

/** Reason for failed / returned / cancelled; "collected how much, how?" + proof photo for delivered. */
export function MoveSheet({ d, to, refs, admin = false, names, onClose, onDone }: {
  d: Delivery; to: DStatus; refs: Refs; admin?: boolean; names: Map<number, string>; onClose: () => void; onDone: (m: string) => void;
}) {
  const due = d.payment_timing === "prepaid" ? 0 : d.to_collect;
  const cash = refs.pay_methods.find((p) => p.name.toLowerCase() === "cash");
  const [reason, setReason] = useState("");
  const [collected, setCollected] = useState(String(Math.round(due)));
  const [method, setMethod] = useState(cash ? String(cash.id) : "");
  const [file, setFile] = useState<File | null>(null);
  // admins: the courier already gave me the cash → it goes straight to Cash (needs 31-hq-delivery-numbers.sql)
  const [handed, setHanded] = useState(admin);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const needReason = NEEDS_REASON.includes(to);
  // any of the shop's saved payment methods can be taken at the door (not the internal "with couriers" bucket)
  const COLLECT = refs.pay_methods.filter((p) => p.id !== refs.cod_method_id && !/courier cash/i.test(p.name));

  async function save() {
    setError("");
    if (needReason && reason.trim().length < 2) return setError("Give a reason.");
    const amount = Number(collected);
    if (to === "delivered" && d.payment_timing === "cod" && (!Number.isFinite(amount) || amount < 0)) return setError("How much did you collect?");
    setBusy(true);
    let proof: string | null = null;
    if (file) { try { proof = await uploadFile(file, `deliveries/${d.id}`) } catch (e) { setBusy(false); return setError(e instanceof Error ? e.message : "Upload failed.") } }
    const args: Record<string, unknown> = {
      p_id: d.id, p_status: to, p_note: reason.trim() || null, p_proof_path: proof,
      p_collected: to === "delivered" ? (d.payment_timing === "prepaid" ? 0 : amount) : null,
      p_collected_method: to === "delivered" && d.payment_timing === "cod" && method ? Number(method) : null,
    };
    const cashHanded = admin && handed && to === "delivered" && d.payment_timing === "cod" && method === String(cash?.id);
    let { data, error: e } = await createClient().rpc("hq_delivery_set_status", cashHanded ? { ...args, p_handed: true } : args);
    if (cashHanded && e && notInstalled(e)) {   // 31 not run yet: save it the old way (cash stays with the courier)
      ({ data, error: e } = await createClient().rpc("hq_delivery_set_status", args));
    }
    setBusy(false);
    if (e) return setError(/reserved_for_delivery/.test(e.message) ? e.message.replace(/^.*reserved_for_delivery: /, "") : "Couldn't save: " + e.message);
    if (data?.status !== "ok") return setError(deliveryError(data, names));
    onDone(`${d.ref} → ${STATUS[to].label}`);
  }

  return (
    <Sheet open onClose={onClose} title={`${ACTION[to]} · ${d.ref}`}>
      {needReason && (<>
        <Label>Why? *</Label>
        <Chips size="sm" options={(REASONS[to] ?? []).map((r) => ({ value: r, label: r }))} value={(REASONS[to] ?? []).includes(reason) ? reason : ""} onChange={(v) => setReason(v as string)} />
        <Input className="mt-2" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Or type the reason" aria-label="Reason" />
        {to === "failed" && <p className="mt-2 text-xs text-muted">The caps stay reserved. Try again with “Out for delivery”, or mark it returned.</p>}
        {to !== "failed" && <p className="mt-2 text-xs text-muted">The caps go back to free stock.</p>}
      </>)}
      {to === "delivered" && (<>
        {d.payment_timing === "cod" ? (<>
          <Label htmlFor="col">Collected how much? (EGP) *</Label>
          <Input id="col" type="number" inputMode="numeric" min={0} value={collected} onChange={(e) => setCollected(e.target.value)} className="font-head text-xl" />
          {Number(collected) !== Math.round(due) && <p className="mt-1 text-xs font-bold text-yellow">Expected {egp(due)}. The difference shows when the cash is handed over.</p>}
          <Label>How? *</Label>
          <Chips options={COLLECT.map((p) => ({ value: String(p.id), label: p.name }))} value={method} onChange={(v) => setMethod(v as string)} />
          {admin && method === String(cash?.id) ? (
            <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border-2 border-line bg-panel-2 px-3 py-2 text-sm font-bold">
              <input type="checkbox" checked={handed} onChange={(e) => setHanded(e.target.checked)} className="h-5 w-5 accent-yellow" />
              The courier already handed me the cash (it goes straight to Cash)
            </label>
          ) : null}
          {!(admin && handed && method === String(cash?.id)) && <p className="mt-1 text-xs text-muted">Cash stays “with the courier” until it&apos;s handed over (Delivery → Cash).</p>}
        </>) : <p className="text-sm text-muted">Prepaid: nothing to collect.</p>}
        <Label htmlFor="proof">Proof photo (optional)</Label>
        <Input id="proof" type="file" accept="image/*" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="pt-2" />
      </>)}
      {!needReason && to !== "delivered" && <p className="text-muted">Move {d.ref} to “{STATUS[to].label}”?</p>}
      {to === "out_for_delivery" && (<>
        <Label htmlFor="note">Note (optional)</Label>
        <Textarea id="note" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. leaving now, ETA 30 min" />
      </>)}
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button size="lg" variant={needReason ? "danger" : "primary"} className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : ACTION[to]?.toUpperCase()}</Button>
    </Sheet>
  );
}

/** Courier, method, date, fee, courier cost (before it goes out). */
function EditSheet({ d, refs, onClose, onDone }: { d: Delivery; refs: Refs; onClose: () => void; onDone: (m: string) => void }) {
  const [courier, setCourier] = useState(d.courier_id ? String(d.courier_id) : "");
  const [method, setMethod] = useState(String(refs.methods.find((m) => m.name === d.method)?.id ?? ""));
  const [date, setDate] = useState(d.scheduled_for ?? "");
  const [fee, setFee] = useState(String(d.fee_charged));
  const [cost, setCost] = useState(String(d.courier_cost ?? 0));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function save() {
    setBusy(true); setError("");
    const { data, error: e } = await createClient().rpc("hq_delivery_assign", {
      p_id: d.id, p_courier_id: courier ? Number(courier) : null, p_method_id: method ? Number(method) : null, p_scheduled_for: date || null,
      p_fee: fee === "" ? null : Math.round(Number(fee)), p_courier_cost: cost === "" ? null : Math.round(Number(cost)), p_note: note.trim() || null,
    });
    setBusy(false);
    if (e) return setError("Couldn't save: " + e.message);
    if (data?.status !== "ok") return setError(deliveryError(data));
    onDone(`${d.ref} updated`);
  }
  return (
    <Sheet open onClose={onClose} title={`✎ ${d.ref}`}>
      <Label htmlFor="ec">Courier</Label>
      <Select id="ec" value={courier} onChange={(e) => { setCourier(e.target.value); const c = refs.couriers.find((x) => String(x.id) === e.target.value); if (c) setCost(String(c.pay_per_run)); }}>
        <option value="">No courier yet</option>
        {refs.couriers.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
      <Label htmlFor="em">Method</Label>
      <Select id="em" value={method} onChange={(e) => setMethod(e.target.value)}>
        {refs.methods.filter((m) => !m.archived).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </Select>
      <div className="grid grid-cols-3 gap-2">
        <div><Label htmlFor="ed">Date</Label><Input id="ed" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div><Label htmlFor="ef">Fee (EGP)</Label><Input id="ef" type="number" min={0} value={fee} onChange={(e) => setFee(e.target.value)} /></div>
        <div><Label htmlFor="ek">Costs us</Label><Input id="ek" type="number" min={0} value={cost} onChange={(e) => setCost(e.target.value)} /></div>
      </div>
      <Label htmlFor="en">Note</Label>
      <Textarea id="en" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Optional" />
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : "SAVE"}</Button>
    </Sheet>
  );
}

/** Name, phone, area, address, landmark, maps link, best time, note. Couriers: only how to find the place. */
function DetailsSheet({ d, refs, admin, onClose, onDone }: { d: Delivery; refs: Refs; admin: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [name, setName] = useState(d.customer_name); const [phone, setPhone] = useState(d.phone);
  const [gov, setGov] = useState<"Cairo" | "Giza">(d.governorate === "Giza" ? "Giza" : "Cairo");
  const [zone, setZone] = useState(String(refs.zones.find((z) => z.name === d.zone && z.governorate === d.governorate)?.id ?? ""));
  const [address, setAddress] = useState(d.address ?? ""); const [landmark, setLandmark] = useState(d.landmark ?? "");
  const [maps, setMaps] = useState(d.maps_url ?? ""); const [slot, setSlot] = useState(d.preferred_slot ?? ""); const [note, setNote] = useState(d.note ?? "");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const zones = refs.zones.filter((z) => !z.archived && z.governorate === gov);
  async function save() {
    setError("");
    if (maps.trim() && !/^https:\/\//i.test(maps.trim())) return setError("The maps link must start with https://");
    const patch: Record<string, unknown> = { address: address.trim(), landmark: landmark.trim(), maps_url: maps.trim(), preferred_slot: slot.trim(), note: note.trim() };
    if (admin) Object.assign(patch, { name: name.trim(), phone, zone_id: zone ? Number(zone) : "" });
    setBusy(true);
    const { data, error: e } = await createClient().rpc("hq_delivery_update", { p_id: d.id, p_patch: patch });
    setBusy(false);
    if (e) return setError(/Could not find the function/i.test(e.message) ? "Run 28-hq-edit-orders.sql in Supabase to switch on editing." : "Couldn't save: " + e.message);
    if (data?.status !== "ok") return setError(({ name: "Name: 2 to 80 characters.", phone: "Check the phone number.", maps_url: "The maps link must start with https://", zone: "Pick the area again." } as Record<string, string>)[data?.field] ?? deliveryError(data));
    onDone(`${d.ref} details saved`);
  }
  return (
    <Sheet open onClose={onClose} title={`✎ ${d.ref}`}>
      {admin && (<>
        <div className="grid grid-cols-2 gap-2">
          <div><Label htmlFor="dn2">Name</Label><Input id="dn2" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
          <div><Label htmlFor="dp2">Phone</Label><Input id="dp2" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        </div>
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <div><Label>City</Label><Chips size="sm" options={[{ value: "Cairo", label: "Cairo" }, { value: "Giza", label: "Giza" }]} value={gov} onChange={(v) => { if (v) { setGov(v as "Cairo" | "Giza"); setZone("") } }} /></div>
          <div><Label htmlFor="dz2">Area</Label><Select id="dz2" value={zone} onChange={(e) => setZone(e.target.value)}><option value="">Pick…</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</Select></div>
        </div>
      </>)}
      <Label htmlFor="da2">Address</Label><Input id="da2" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} />
      <Label htmlFor="dl2">Landmark / how to find it</Label><Input id="dl2" value={landmark} onChange={(e) => setLandmark(e.target.value)} maxLength={150} placeholder="e.g. blue gate, next to the pharmacy" />
      <div className="grid grid-cols-2 gap-2">
        <div><Label htmlFor="dm2">Google Maps link</Label><Input id="dm2" value={maps} onChange={(e) => setMaps(e.target.value)} placeholder="https://…" /></div>
        <div><Label htmlFor="ds2">Best time</Label><Input id="ds2" value={slot} onChange={(e) => setSlot(e.target.value)} maxLength={60} /></div>
      </div>
      <Label htmlFor="dt2">Note</Label><Textarea id="dt2" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      {d.ref.startsWith("PO-") && <p className="mt-2 text-xs text-muted">The website order gets the same details.</p>}
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button size="lg" className="mt-5 w-full" onClick={save} disabled={busy}>{busy ? "Saving…" : "SAVE"}</Button>
    </Sheet>
  );
}

