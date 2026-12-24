"use client";
import { useCallback, useEffect, useState } from "react";
import { Archive, ArchiveRestore, Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/field";
import { notInstalled, type Courier, type Method, type Refs, type Zone } from "./types";

type Member = { id: string; display_name: string; username: string; active: boolean };
const KEYS = ["delivery_enabled", "delivery_fee_mode", "delivery_flat_fee", "delivery_free_over_qty", "delivery_cash_alert_egp", "delivery_cash_alert_hrs", "return_defect_days", "return_change_days"] as const;
type Key = (typeof KEYS)[number];
const LABEL: Record<Key, string> = {
  delivery_enabled: "Delivery on the website", delivery_fee_mode: "Delivery fee", delivery_flat_fee: "Flat fee (EGP)", delivery_free_over_qty: "Free from (caps)",
  delivery_cash_alert_egp: "Cash alert above (EGP)", delivery_cash_alert_hrs: "…held longer than (hours)", return_defect_days: "Defect returns (days)", return_change_days: "Other returns (days)",
};
const SAVE_ERR: Record<string, string> = { duplicate: "That name already exists.", invalid: "Check the values.", forbidden: "Admins only.", not_found: "Not found. Refresh." };

/** Settings → Delivery: zones with fees, methods, couriers (+ their logins) and the delivery switches. */
export function DeliverySettings() {
  const [refs, setRefs] = useState<Refs | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [missing, setMissing] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    const sb = createClient();
    const [r, m] = await Promise.all([sb.rpc("hq_delivery_refs"), sb.from("profiles").select("id,display_name,username,active").order("display_name")]);
    if (notInstalled(r.error)) return setMissing(true);
    if (r.data?.status === "ok") setRefs(r.data as Refs);
    if (m.data) setMembers(m.data as Member[]);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load() }, [load]);
  const say = (ok: boolean, text: string) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 3500) };
  async function save(table: "zone" | "method" | "courier", id: number | null, row: Record<string, unknown>) {
    const { data, error } = await createClient().rpc("hq_delivery_save", { p_table: table, p_id: id, p_row: row });
    if (error || data?.status !== "ok") { say(false, error?.message ?? SAVE_ERR[data?.status] ?? "Couldn't save."); return false }
    say(true, "Saved."); load(); return true;
  }

  if (missing) return <Card className="mb-4"><h2 className="font-head text-xl">Delivery</h2><p className="text-sm text-muted">Run 24-hq-delivery.sql in Supabase to switch on delivery settings.</p></Card>;
  if (!refs) return <Card className="mb-4"><p className="text-muted">Loading delivery settings…</p></Card>;
  return (
    <Card className="mb-4 border-light/50" id="delivery">
      <h2 className="font-head text-xl">Delivery</h2>
      <p className="mb-2 text-sm text-muted">Areas and fees the website shows, how you deliver, your couriers, and the alerts.</p>
      {msg && <p className={cn("mb-2 text-sm font-bold", msg.ok ? "text-good" : "text-bad")} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      <Switches settings={refs.settings ?? {}} onSaved={(ok, t) => { say(ok, t); if (ok) load() }} />
      <Zones zones={refs.zones} onSave={save} />
      <Methods methods={refs.methods} onSave={save} />
      <Couriers couriers={refs.couriers} methods={refs.methods} members={members} onSave={save} />
    </Card>
  );
}

function Switches({ settings, onSaved }: { settings: Record<string, string>; onSaved: (ok: boolean, t: string) => void }) {
  const [s, setS] = useState<Record<string, string>>(settings);
  const [busy, setBusy] = useState(false);
  const dirty = KEYS.some((k) => (s[k] ?? "") !== (settings[k] ?? ""));
  async function save(patch?: Record<string, string>) {
    const next = { ...s, ...patch };
    setBusy(true);
    for (const k of KEYS.filter((k) => (next[k] ?? "") !== (settings[k] ?? ""))) {
      const { data, error } = await createClient().rpc("hq_set_setting", { p_key: k, p_value: next[k] });
      if (error || data?.status !== "ok") { setBusy(false); return onSaved(false, error?.message ?? (data?.status === "invalid" ? `Check “${LABEL[k]}”.` : "Couldn't save.")) }
    }
    setBusy(false); setS(next); onSaved(true, "Saved. The website picks it up on the next page load.");
  }
  const on = s.delivery_enabled !== "false";
  return (
    <div className="rounded-2xl border-2 border-line bg-panel-2 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => save({ delivery_enabled: on ? "false" : "true" })} disabled={busy} aria-pressed={on}
          className={cn("rounded-xl border-2 px-4 py-2.5 font-extrabold", on ? "border-good bg-good/20 text-good" : "border-bad bg-bad/15 text-bad")}>
          {on ? "🛵 Delivery ON" : "🛵 Delivery OFF (pickup only)"}</button>
        <div className="flex gap-1.5" role="radiogroup" aria-label={LABEL.delivery_fee_mode}>
          {[["flat", "One fee"], ["zone", "Fee per area"], ["free", "Free"]].map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={(s.delivery_fee_mode ?? "flat") === v} onClick={() => setS({ ...s, delivery_fee_mode: v })}
              className={cn("rounded-full border-2 px-3 py-1.5 text-sm font-extrabold", (s.delivery_fee_mode ?? "flat") === v ? "border-yellow bg-yellow text-ink" : "border-line bg-panel")}>{l}</button>))}
        </div>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {(["delivery_flat_fee", "delivery_free_over_qty", "delivery_cash_alert_egp", "delivery_cash_alert_hrs", "return_defect_days", "return_change_days"] as Key[]).map((k) => (
          <div key={k}><Label htmlFor={k} className="mt-1 text-xs">{LABEL[k]}</Label><Input id={k} type="number" min={0} value={s[k] ?? ""} onChange={(e) => setS({ ...s, [k]: e.target.value })} /></div>
        ))}
      </div>
      <p className="mt-1 text-xs text-muted">“Free from” 0 = off. Cash alert: the 🔔 pings when a courier holds more than this for longer than that. Returns: production defects get the defect window (30 days by law); change of mind, wrong cap and damaged in delivery get the other window (14 days).</p>
      <Button className="mt-2" size="sm" onClick={() => save()} disabled={busy || !dirty}>{busy ? "Saving…" : "SAVE"}</Button>
    </div>
  );
}

type SaveFn = (t: "zone" | "method" | "courier", id: number | null, row: Record<string, unknown>) => Promise<boolean>;

function Zones({ zones, onSave }: { zones: Zone[]; onSave: SaveFn }) {
  const [n, setN] = useState({ governorate: "Cairo", name: "", fee: "80", eta: "" });
  return (
    <section className="mt-4">
      <h3 className="mb-1 font-extrabold">Areas</h3>
      <p className="mb-2 text-xs text-muted">What the website lists. The fee here is used when “Fee per area” is on.</p>
      {(["Cairo", "Giza"] as const).map((g) => (
        <div key={g} className="mb-2">
          <div className="text-xs font-extrabold uppercase tracking-wide text-light">{g}</div>
          {zones.filter((z) => z.governorate === g).map((z) => <ZoneRow key={z.id + String(z.archived) + z.fee + z.name} z={z} onSave={onSave} />)}
        </div>
      ))}
      <div className="mt-2 flex flex-wrap items-end gap-2 rounded-xl border-2 border-dashed border-line p-2">
        <Select value={n.governorate} onChange={(e) => setN({ ...n, governorate: e.target.value })} className="w-28" aria-label="City"><option>Cairo</option><option>Giza</option></Select>
        <Input value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} placeholder="New area" className="min-w-40 flex-1" aria-label="New area name" />
        <Input type="number" value={n.fee} onChange={(e) => setN({ ...n, fee: e.target.value })} className="w-24" aria-label="Fee" />
        <Input value={n.eta} onChange={(e) => setN({ ...n, eta: e.target.value })} placeholder="1–2 days" className="w-28" aria-label="ETA" />
        <Button size="sm" className="h-11" onClick={async () => { if (n.name.trim().length < 2) return; if (await onSave("zone", null, { ...n, fee: Number(n.fee) || 0 })) setN({ ...n, name: "" }) }}><Plus size={16} /> Add</Button>
      </div>
    </section>
  );
}
function ZoneRow({ z, onSave }: { z: Zone; onSave: SaveFn }) {
  const [r, setR] = useState({ name: z.name, fee: String(z.fee), eta: z.eta ?? "" });
  const dirty = r.name !== z.name || r.fee !== String(z.fee) || r.eta !== (z.eta ?? "");
  return (
    <div className={cn("flex flex-wrap items-center gap-2 border-b border-line py-1.5", z.archived && "opacity-50")}>
      <Input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} className="h-9 min-w-40 flex-1" aria-label="Area" disabled={z.archived} />
      <Input type="number" value={r.fee} onChange={(e) => setR({ ...r, fee: e.target.value })} className="h-9 w-20" aria-label={`${z.name} fee`} disabled={z.archived} />
      <Input value={r.eta} onChange={(e) => setR({ ...r, eta: e.target.value })} className="h-9 w-28" aria-label={`${z.name} ETA`} disabled={z.archived} />
      {dirty && <Button size="sm" onClick={() => onSave("zone", z.id, { name: r.name, fee: Number(r.fee) || 0, eta: r.eta })}>Save</Button>}
      <button onClick={() => onSave("zone", z.id, { archived: !z.archived })} className="p-1.5 text-muted hover:text-white" aria-label={z.archived ? `Restore ${z.name}` : `Archive ${z.name}`}>
        {z.archived ? <ArchiveRestore size={17} /> : <Archive size={17} />}</button>
    </div>
  );
}

const KIND: Record<Method["kind"], string> = { in_house: "Our courier", company: "Courier company", ride_hailing: "Uber / InDrive", pickup: "Pickup" };
function Methods({ methods, onSave }: { methods: Method[]; onSave: SaveFn }) {
  const [n, setN] = useState({ name: "", kind: "company", default_cost: "0" });
  return (
    <section className="mt-4">
      <h3 className="mb-1 font-extrabold">Methods</h3>
      <p className="mb-2 text-xs text-muted">“Costs us” is the default per run (a courier&apos;s own pay overrides it). Non in-house methods are booked as a “Delivery” expense when delivered.</p>
      {methods.map((m) => (
        <div key={m.id + String(m.archived)} className={cn("flex flex-wrap items-center gap-2 border-b border-line py-1.5", m.archived && "opacity-50")}>
          <span className="min-w-40 flex-1 font-bold">{m.name}</span><span className="text-sm text-muted">{KIND[m.kind]}</span>
          <span className="text-sm">costs us {m.default_cost ?? 0}</span>
          <button onClick={() => onSave("method", m.id, { archived: !m.archived })} className="p-1.5 text-muted hover:text-white" aria-label={m.archived ? `Restore ${m.name}` : `Archive ${m.name}`}>
            {m.archived ? <ArchiveRestore size={17} /> : <Archive size={17} />}</button>
        </div>))}
      <div className="mt-2 flex flex-wrap items-end gap-2 rounded-xl border-2 border-dashed border-line p-2">
        <Input value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} placeholder="New method" className="min-w-40 flex-1" aria-label="New method name" />
        <Select value={n.kind} onChange={(e) => setN({ ...n, kind: e.target.value })} className="w-44" aria-label="Kind">{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Input type="number" value={n.default_cost} onChange={(e) => setN({ ...n, default_cost: e.target.value })} className="w-24" aria-label="Costs us" />
        <Button size="sm" className="h-11" onClick={async () => { if (n.name.trim().length < 2) return; if (await onSave("method", null, { ...n, default_cost: Number(n.default_cost) || 0 })) setN({ ...n, name: "" }) }}><Plus size={16} /> Add</Button>
      </div>
    </section>
  );
}

function Couriers({ couriers, methods, members, onSave }: { couriers: Courier[]; methods: Method[]; members: Member[]; onSave: SaveFn }) {
  const [n, setN] = useState({ name: "", phone: "", pay_per_run: "0", profile_id: "", method_id: String(methods.find((m) => m.kind === "in_house")?.id ?? "") });
  return (
    <section className="mt-4">
      <h3 className="mb-1 font-extrabold">Couriers</h3>
      <p className="mb-2 text-xs text-muted">Link a courier to a staff login: they get “My runs” in HQ, see only their own runs and never see costs.</p>
      {couriers.map((c) => <CourierRow key={c.id + String(c.active) + c.profile_id + c.pay_per_run} c={c} members={members} onSave={onSave} />)}
      <div className="mt-2 flex flex-wrap items-end gap-2 rounded-xl border-2 border-dashed border-line p-2">
        <Input value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} placeholder="Courier name" className="min-w-36 flex-1" aria-label="Courier name" />
        <Input value={n.phone} onChange={(e) => setN({ ...n, phone: e.target.value })} placeholder="Phone" className="w-36" aria-label="Courier phone" />
        <Input type="number" value={n.pay_per_run} onChange={(e) => setN({ ...n, pay_per_run: e.target.value })} className="w-24" aria-label="Pay per run" />
        <Select value={n.profile_id} onChange={(e) => setN({ ...n, profile_id: e.target.value })} className="w-40" aria-label="Login"><option value="">No login</option>{members.filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select>
        <Button size="sm" className="h-11" onClick={async () => { if (n.name.trim().length < 2) return; if (await onSave("courier", null, { ...n, pay_per_run: Number(n.pay_per_run) || 0 })) setN({ ...n, name: "", phone: "", profile_id: "" }) }}><Plus size={16} /> Add</Button>
      </div>
    </section>
  );
}
function CourierRow({ c, members, onSave }: { c: Courier; members: Member[]; onSave: SaveFn }) {
  const [r, setR] = useState({ phone: c.phone ?? "", pay_per_run: String(c.pay_per_run), profile_id: c.profile_id ?? "" });
  const dirty = r.phone !== (c.phone ?? "") || r.pay_per_run !== String(c.pay_per_run) || r.profile_id !== (c.profile_id ?? "");
  return (
    <div className={cn("flex flex-wrap items-center gap-2 border-b border-line py-1.5", !c.active && "opacity-50")} data-courier={c.name}>
      <span className="min-w-28 flex-1 font-bold">{c.name}</span>
      <Input value={r.phone} onChange={(e) => setR({ ...r, phone: e.target.value })} className="h-9 w-36" aria-label={`${c.name} phone`} />
      <Input type="number" value={r.pay_per_run} onChange={(e) => setR({ ...r, pay_per_run: e.target.value })} className="h-9 w-20" aria-label={`${c.name} pay per run`} />
      <Select value={r.profile_id} onChange={(e) => setR({ ...r, profile_id: e.target.value })} className="h-9 w-40" aria-label={`${c.name} login`}>
        <option value="">No login</option>{members.filter((m) => m.active || m.id === c.profile_id).map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select>
      {dirty && <Button size="sm" onClick={() => onSave("courier", c.id, { phone: r.phone, pay_per_run: Number(r.pay_per_run) || 0, profile_id: r.profile_id })}>Save</Button>}
      <button onClick={() => onSave("courier", c.id, { active: !c.active })} className="text-xs font-bold text-muted hover:text-white">{c.active ? "Deactivate" : "Activate"}</button>
    </div>
  );
}
