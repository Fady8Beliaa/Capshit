"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, KeyRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cairoDay, cn, egp, niceDay } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/field";
import { useMe } from "@/components/me";

type Profile = {
  status: "ok"; id: string; username: string; display_name: string; role: "admin" | "staff" | "courier"; titles: string[];
  bio: string | null; phone: string | null; avatar_color: string | null; member_since: string;
  stats: { caps_today: number; caps_month: number; egp_month: number; caps_all: number; kept_all: number; orders_all: number };
};
/** Brand colours first, then a few that read well on the dark header. */
export const AVATAR_COLORS = ["#23427D", "#FCFC62", "#A6CFD5", "#F49AC1", "#6B7A3A", "#7B4BB7", "#E76624", "#B23A3A", "#2E8B57", "#8A8D91"];
export const DEFAULT_AVATAR = "#23427D";
/** Dark text on light avatars, white on dark ones. */
export const avatarInk = (hex: string) => {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#070707" : "#ffffff";
};

export function Avatar({ name, color, size = 36 }: { name: string; color?: string | null; size?: number }) {
  const c = color || DEFAULT_AVATAR;
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-head ring-2 ring-light" aria-hidden
      style={{ width: size, height: size, background: c, color: avatarInk(c), fontSize: size * 0.42 }}>
      {name.trim().slice(0, 1).toUpperCase() || "?"}
    </span>
  );
}

export function MyProfile() {
  const me = useMe();
  const router = useRouter();
  const [p, setP] = useState<Profile | null>(null);
  const [missing, setMissing] = useState(false);
  const [name, setName] = useState(me.display_name);
  const [bio, setBio] = useState(""); const [phone, setPhone] = useState(""); const [color, setColor] = useState(DEFAULT_AVATAR);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    createClient().rpc("hq_my_profile").then(({ data, error }) => {
      if (error) { setMissing(error.code === "PGRST202" || /Could not find the function/i.test(error.message)); return }
      if (data?.status !== "ok") return;
      const d = data as Profile; setP(d);
      setName(d.display_name); setBio(d.bio ?? ""); setPhone(d.phone ?? ""); setColor(d.avatar_color ?? DEFAULT_AVATAR);
    });
  }, []);

  const dirty = !!p && (name.trim() !== p.display_name || bio.trim() !== (p.bio ?? "") || phone.trim() !== (p.phone ?? "") || color !== (p.avatar_color ?? DEFAULT_AVATAR));
  async function save() {
    setMsg(null);
    if (!name.trim()) return setMsg({ ok: false, text: "Your name can't be empty." });
    setBusy(true);
    const { data, error } = await createClient().rpc("hq_update_my_profile", { p_display_name: name.trim(), p_bio: bio.trim(), p_phone: phone.trim(), p_avatar_color: color });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: "Couldn't save: " + error.message });
    if (data?.status !== "ok") return setMsg({ ok: false, text: ({ display_name: "Name: 1 to 60 characters.", bio: "Bio: 280 characters max.", phone: "Phone: digits only, like 010 1234 5678.", avatar_color: "Pick a colour." } as Record<string, string>)[data?.field] ?? "Couldn't save." });
    setP(p && { ...p, display_name: name.trim(), bio: bio.trim() || null, phone: phone.trim() || null, avatar_color: color });
    setMsg({ ok: true, text: "Saved ✓" });
    router.refresh();   // the header picks up the new name + colour
  }

  if (missing) return (
    <Card className="border-yellow/60"><h2 className="font-head text-xl">Profiles aren&apos;t switched on yet</h2>
      <p className="mt-1 text-sm text-muted">An admin runs <b className="text-white">26-hq-profile.sql</b> in Supabase → SQL Editor once. This page works the moment it&apos;s in.</p></Card>
  );

  const s = p?.stats;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card>
        <div className="flex items-center gap-4">
          <Avatar name={name || me.display_name} color={color} size={72} />
          <div className="min-w-0">
            <div className="truncate font-head text-2xl">{name || me.display_name}</div>
            <div className="text-sm text-muted">@{me.username} · {me.role === "admin" ? "Admin" : me.role === "courier" ? "Courier" : "Staff"}{me.titles.length ? ` · ${me.titles.join(", ")}` : ""}</div>
            {p && <div className="text-xs text-muted">In HQ since {niceDay(cairoDay(p.member_since))}</div>}
          </div>
        </div>

        <Label>Avatar colour</Label>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Avatar colour">
          {AVATAR_COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)}
              className={cn("grid h-11 w-11 place-items-center rounded-full border-2", color === c ? "border-white" : "border-line")} style={{ background: c }}>
              {color === c && <Check size={18} style={{ color: avatarInk(c) }} />}
            </button>
          ))}
        </div>

        <Label htmlFor="pn">Name *</Label>
        <Input id="pn" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" />
        <p className="mt-1 text-xs text-muted">What the team sees on sales, deliveries and the activity log.</p>

        <Label htmlFor="pb">Bio</Label>
        <Textarea id="pb" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={280} placeholder="e.g. stand lead at events, ask me about the Xmas drop" />
        <p className="mt-1 text-right text-xs text-muted">{bio.length}/280</p>

        <Label htmlFor="pp">Phone / WhatsApp</Label>
        <Input id="pp" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} placeholder="010 1234 5678" autoComplete="tel" />
        <p className="mt-1 text-xs text-muted">So the team can reach you during events and deliveries.</p>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button onClick={save} disabled={busy || !dirty || !p}>{busy ? "Saving…" : "SAVE"}</Button>
          {msg && <span className={cn("text-sm font-bold", msg.ok ? "text-good" : "text-bad")} role={msg.ok ? "status" : "alert"}>{msg.text}</span>}
        </div>
      </Card>

      <div className="space-y-4">
        <Card>
          <CardTitle>My numbers</CardTitle>
          {!s ? <p className="text-sm text-muted">Loading…</p> : (
            <div className="grid grid-cols-2 gap-2">
              {[["Caps today", s.caps_today], ["Caps this month", s.caps_month], ["EGP this month", egp(s.egp_month)], ["Caps all time", s.caps_all], ["Sales", s.orders_all], ["Kept / gifted", s.kept_all]].map(([k, v]) => (
                <div key={k as string} className="rounded-xl bg-panel-2 p-2.5"><div className="font-head text-xl text-yellow">{v}</div><div className="text-[11px] font-extrabold uppercase text-muted">{k}</div></div>
              ))}
            </div>)}
          <p className="mt-2 text-xs text-muted">Sales you rang up in the Cashier. Voided ones don&apos;t count.</p>
        </Card>
        <Card>
          <CardTitle>Account</CardTitle>
          <Link href="/change-password" className="flex items-center gap-2 rounded-xl border-2 border-line px-3 py-2.5 font-bold hover:border-light"><KeyRound size={17} /> Change password</Link>
          <p className="mt-2 text-xs text-muted">Your username, role and titles are set by an admin in Members.</p>
        </Card>
      </div>
    </div>
  );
}
