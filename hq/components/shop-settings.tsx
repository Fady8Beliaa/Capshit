"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/field";

type S = { preorders_open: string; promo_pct: string; xmas_drop_date: string; notify_big_expense_egp: string; new_codes_enabled: string };

/** The website's shop switches. Saved one by one through hq_set_setting (admins, these 4 keys only). */
export function ShopSettings() {
  const [s, setS] = useState<S | null>(null);
  const [saved, setSaved] = useState<S | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    createClient().rpc("hq_shop_settings").then(({ data, error }) => {
      if (error || data?.status !== "ok") return setMsg({ ok: false, text: error?.message ?? "Admins only." });
      const v = { preorders_open: data.preorders_open, promo_pct: data.promo_pct, xmas_drop_date: data.xmas_drop_date, notify_big_expense_egp: data.notify_big_expense_egp, new_codes_enabled: data.new_codes_enabled ?? "true" };
      setS(v); setSaved(v);
    });
  }, []);

  async function save(patch?: Partial<S>) {
    if (!s || !saved) return;
    const next = { ...s, ...patch };
    const changed = (Object.keys(next) as (keyof S)[]).filter((k) => next[k] !== saved[k]);
    if (!changed.length) return;
    setBusy(true); setMsg(null);
    for (const k of changed) {
      const { data, error } = await createClient().rpc("hq_set_setting", { p_key: k, p_value: next[k] });
      if (error || data?.status !== "ok") {
        setBusy(false);
        return setMsg({ ok: false, text: error?.message ?? ({ invalid: `Check “${LABEL[k]}”.`, forbidden: "Admins only." } as Record<string, string>)[data?.status] ?? "Couldn't save." });
      }
    }
    setBusy(false); setS(next); setSaved(next);
    setMsg({ ok: true, text: "Saved. The website picks it up on the next page load." });
  }

  if (!s) return <Card className="mb-4"><p className="text-muted">{msg?.text ?? "Loading shop settings…"}</p></Card>;
  const open = s.preorders_open === "true";
  const newCodes = s.new_codes_enabled === "true";
  const dirty = saved && (Object.keys(s) as (keyof S)[]).some((k) => s[k] !== saved[k]);
  return (
    <Card className="mb-4 border-yellow/60">
      <h2 className="font-head text-xl">Website shop</h2>
      <p className="mb-3 text-sm text-muted">What the homepage does. Prices, “was” prices and which caps show are set per cap in Stock.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => save({ preorders_open: open ? "false" : "true" })} disabled={busy} aria-pressed={open} data-k="preorders"
          className={cn("rounded-xl border-2 px-4 py-2.5 font-extrabold", open ? "border-good bg-good/20 text-good" : "border-bad bg-bad/15 text-bad")}>
          {open ? "● Online orders OPEN" : "● Online orders CLOSED"}</button>
        <span className="text-sm text-muted">Tap to {open ? "close" : "open"} the checkout on the website.</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => save({ new_codes_enabled: newCodes ? "false" : "true" })} disabled={busy} aria-pressed={newCodes}
          className={cn("rounded-xl border-2 px-4 py-2.5 font-extrabold", newCodes ? "border-good bg-good/20 text-good" : "border-line bg-panel-2 text-white")}>
          {newCodes ? "🎟 New game codes: ON" : "🎟 New game codes: OFF"}</button>
        <span className="text-sm text-muted">{newCodes ? "People can still win new HIT- codes." : "Nobody can win a new code. Codes already won still work everywhere."}</span>
      </div>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <div><Label htmlFor="ppct">{LABEL.promo_pct}</Label><Input id="ppct" type="number" min={0} max={90} value={s.promo_pct} onChange={(e) => setS({ ...s, promo_pct: e.target.value })} />
          <p className="mt-1 text-xs text-muted">0 = “discount confirmed when we call you”.</p></div>
        <div><Label htmlFor="pxd">{LABEL.xmas_drop_date}</Label><Input id="pxd" type="date" value={s.xmas_drop_date} onChange={(e) => setS({ ...s, xmas_drop_date: e.target.value })} />
          <p className="mt-1 text-xs text-muted">Shows a countdown. Empty = “dropping soon”.</p></div>
        <div><Label htmlFor="pbe">{LABEL.notify_big_expense_egp}</Label><Input id="pbe" type="number" min={0} value={s.notify_big_expense_egp} onChange={(e) => setS({ ...s, notify_big_expense_egp: e.target.value })} />
          <p className="mt-1 text-xs text-muted">Expenses at or above this ping the admins’ 🔔.</p></div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button onClick={() => save()} disabled={busy || !dirty}>{busy ? "Saving…" : "SAVE"}</Button>
        {msg && <span className={cn("text-sm font-bold", msg.ok ? "text-good" : "text-bad")} role={msg.ok ? "status" : "alert"}>{msg.text}</span>}
      </div>
    </Card>
  );
}

const LABEL: Record<keyof S, string> = {
  preorders_open: "Online orders", new_codes_enabled: "New game codes", promo_pct: "Game code discount (%)", xmas_drop_date: "Xmas drop date", notify_big_expense_egp: "Big expense alert (EGP)",
};
