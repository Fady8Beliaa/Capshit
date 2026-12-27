"use client";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { notInstalled, type Refs } from "@/components/delivery/types";
import type { PO } from "./types";

const FIELD_ERR: Record<string, string> = {
  name: "Name: 2 to 80 characters.", phone: "Check the phone number.", maps_url: "The maps link must start with https://",
  zone: "Pick the area again.", fulfillment: "Pick delivery or pickup.",
};

/** Fix an order's details (name, phone, area, address, landmark…). If it already has a delivery, the courier's card follows. */
export function EditOrderSheet({ po, onClose, onDone }: { po: PO; onClose: () => void; onDone: (m: string) => void }) {
  const [refs, setRefs] = useState<Refs | null>(null);
  const [ship, setShip] = useState<"delivery" | "pickup">(po.fulfillment === "delivery" || po.address ? "delivery" : "pickup");
  const [name, setName] = useState(po.name); const [phone, setPhone] = useState(po.phone); const [ig, setIg] = useState(po.instagram ?? "");
  const [gov, setGov] = useState<"Cairo" | "Giza">(po.governorate === "Giza" ? "Giza" : "Cairo");
  const [zone, setZone] = useState(po.zone_id ? String(po.zone_id) : "");
  const [address, setAddress] = useState(po.address ?? ""); const [landmark, setLandmark] = useState(po.landmark ?? "");
  const [maps, setMaps] = useState(po.maps_url ?? ""); const [slot, setSlot] = useState(po.preferred_slot ?? ""); const [note, setNote] = useState(po.note ?? "");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");

  useEffect(() => {
    createClient().rpc("hq_delivery_refs").then(({ data }) => { if (data?.status === "ok") setRefs(data as Refs) });
  }, []);
  const zones = useMemo(() => (refs?.zones ?? []).filter((z) => !z.archived && z.governorate === gov), [refs, gov]);

  async function save() {
    setError("");
    if (name.trim().length < 2) return setError(FIELD_ERR.name);
    if (maps.trim() && !/^https:\/\//i.test(maps.trim())) return setError(FIELD_ERR.maps_url);
    setBusy(true);
    // only what changed: details this screen didn't load are never blanked out
    const now: Record<string, unknown> = { name: name.trim(), phone: phone.trim(), instagram: ig.trim(), note: note.trim(), fulfillment: ship,
      zone_id: zone ? Number(zone) : "", address: address.trim(), landmark: landmark.trim(), maps_url: maps.trim(), preferred_slot: slot.trim() };
    const was: Record<string, unknown> = { name: po.name, phone: po.phone, instagram: po.instagram ?? "", note: po.note ?? "", fulfillment: po.fulfillment ?? (po.address ? "delivery" : "pickup"),
      zone_id: po.zone_id ?? "", address: po.address ?? "", landmark: po.landmark ?? "", maps_url: po.maps_url ?? "", preferred_slot: po.preferred_slot ?? "" };
    const patch = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== was[k] && (ship === "delivery" || !["zone_id", "address", "landmark", "maps_url", "preferred_slot"].includes(k))));
    if (!Object.keys(patch).length) { setBusy(false); return onDone(`${po.ref}: nothing changed`) }
    const { data, error: e } = await createClient().rpc("hq_preorder_update", { p_id: po.id, p_patch: patch });
    setBusy(false);
    if (notInstalled(e)) return setError("Run 28-hq-edit-orders.sql in Supabase to switch on editing.");
    if (e) return setError("Couldn't save: " + e.message);
    if (data?.status !== "ok") return setError(data?.status === "locked" ? "This order is closed: it can't be edited." : data?.status === "forbidden" ? "Admins only." : FIELD_ERR[data?.field] ?? "Check the details.");
    onDone(`${po.ref} updated${po.delivery_id ? " · courier card too" : ""}`);
  }

  return (
    <Sheet open onClose={onClose} title={`✎ Edit ${po.ref}`}>
      <div className="grid grid-cols-2 gap-2">
        <div><Label htmlFor="en">Name *</Label><Input id="en" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
        <div><Label htmlFor="ep">Phone *</Label><Input id="ep" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
      </div>
      <Label htmlFor="ei">Instagram</Label><Input id="ei" value={ig} onChange={(e) => setIg(e.target.value)} placeholder="@handle" maxLength={60} />
      <Label>How do they get it?</Label>
      <Chips options={[{ value: "delivery", label: "🛵 Delivery" }, { value: "pickup", label: "🤝 Pickup" }]} value={ship} onChange={(v) => v && setShip(v as "delivery" | "pickup")} />
      {ship === "delivery" && (<>
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <div><Label>City</Label><Chips size="sm" options={[{ value: "Cairo", label: "Cairo" }, { value: "Giza", label: "Giza" }]} value={gov} onChange={(v) => { if (v) { setGov(v as "Cairo" | "Giza"); setZone("") } }} /></div>
          <div><Label htmlFor="ez">Area</Label><Select id="ez" value={zone} onChange={(e) => setZone(e.target.value)}><option value="">Pick…</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</Select></div>
        </div>
        <Label htmlFor="ea">Address</Label>
        <Input id="ea" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} placeholder="street, building, floor, apartment" />
        <div className="grid grid-cols-2 gap-2">
          <div><Label htmlFor="el">Landmark / how to find it</Label><Input id="el" value={landmark} onChange={(e) => setLandmark(e.target.value)} maxLength={150} placeholder="e.g. blue gate, next to the pharmacy" /></div>
          <div><Label htmlFor="es">Best time</Label><Input id="es" value={slot} onChange={(e) => setSlot(e.target.value)} maxLength={60} placeholder="e.g. after 6pm" /></div>
        </div>
        <Label htmlFor="em">Google Maps link</Label><Input id="em" value={maps} onChange={(e) => setMaps(e.target.value)} placeholder="https://maps.app.goo.gl/…" />
      </>)}
      <Label htmlFor="eo">Note</Label>
      <Textarea id="eo" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Anything the team should know" />
      {po.delivery_id && <p className="mt-2 text-xs text-muted">This order already has a delivery: the courier&apos;s card gets the new details too.</p>}
      {error && <p role="alert" className="mt-3 font-bold text-bad">{error}</p>}
      <Button size="lg" className={cn("mt-5 w-full")} onClick={save} disabled={busy}>{busy ? "Saving…" : "SAVE"}</Button>
    </Sheet>
  );
}
