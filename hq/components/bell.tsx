"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell as BellIcon, CheckCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cairoDay, cairoTime, cn, niceDay } from "@/lib/utils";
import { useMe } from "@/components/me";

type Note = { id: number; kind: string; severity: "info" | "warning" | "critical"; title: string; body: string | null; link: string | null; created_at: string; actor: string; read: boolean };

/** Where a notification's link goes in HQ. Staff can't open admin pages, so their stock alerts go to the Cashier. */
function hrefFor(link: string | null, admin: boolean): string {
  const [area, id] = (link ?? "").split("/");
  if (!admin) return "/cashier";
  switch (area) {
    case "stock": return "/stock";
    case "preorders": return id ? `/preorders?id=${id}` : "/preorders";
    case "delivery": return id === "cash" ? "/delivery?tab=cash" : id ? `/delivery?id=${id}` : "/delivery";
    case "returns": return id ? `/returns?id=${id}` : "/returns";
    case "money": return "/money";
    case "sales": return "/cashier";
    case "members": return "/members";
    case "activity": return "/activity";
    case "pipeline": return "/pipeline";
    default: return "/";
  }
}

/** Icons for the delivery + returns alerts (the others read fine without). */
const ICON: Record<string, string> = {
  delivery_failed: "🛵", delivery_returned: "↩️", delivery_done: "✅", courier_cash: "💵", delivery_stuck: "⏳", return_new: "🧢",
};

const SEV = {
  critical: "border-l-bad bg-bad/10",
  warning: "border-l-yellow bg-yellow/5",
  info: "border-l-line",
};

export function Bell() {
  const me = useMe();
  const admin = me.role === "admin";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Note[]>([]);
  const [unread, setUnread] = useState(0);
  const [bump, setBump] = useState(false);
  const last = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const uid = useId(); // the bell sits in both the laptop and the phone header: each needs its own live channel

  const load = useCallback(async () => {
    const { data } = await createClient().rpc("hq_notifications", { p_limit: 30 });
    if (data?.status !== "ok") return;
    setItems(data.items as Note[]);
    setUnread(data.unread);
    if (data.unread > last.current) { setBump(true); setTimeout(() => setBump(false), 700); }
    last.current = data.unread;
  }, []);

  useEffect(() => {
    const sb = createClient();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    // live: the database already limits which rows each member can see
    let ch: ReturnType<typeof sb.channel> | null = null;
    try {
      ch = sb.channel(`hq-bell-${uid}`).on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, () => load()).subscribe();
    } catch { ch = null; } // live updates are a bonus: the 30 s check below still runs
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 30000);   // fallback
    return () => { clearInterval(t); if (ch) sb.removeChannel(ch); };
  }, [load, uid]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  async function markRead(ids: number[] | null) {
    await createClient().rpc("hq_notifications_read", { p_ids: ids });
    load();
  }
  function go(n: Note) {
    setOpen(false);
    if (!n.read) markRead([n.id]);
    router.push(hrefFor(n.link, admin));
  }

  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} aria-expanded={open}
        className={cn("relative grid h-10 w-10 place-items-center rounded-xl border-2 border-line bg-panel-2 hover:border-light", bump && "animate-bounce")}>
        <BellIcon size={19} />
        {unread > 0 && <span className="absolute -right-2 -top-2 grid h-5 min-w-5 place-items-center rounded-full border-2 border-ink bg-bad px-1 text-[11px] font-extrabold text-white">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-50 w-[min(380px,calc(100vw-24px))] overflow-hidden rounded-2xl border-2 border-line bg-panel shadow-2xl">
          <div className="flex items-center justify-between border-b-2 border-line px-4 py-3">
            <span className="font-head">Notifications</span>
            {unread > 0 && <button onClick={() => markRead(null)} className="flex items-center gap-1 text-xs font-bold text-light hover:underline"><CheckCheck size={14} /> Mark all read</button>}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {!items.length && <p className="p-6 text-center text-sm text-muted">Nothing yet. Low stock, new online orders and other news land here.</p>}
            {items.map((n) => (
              <button key={n.id} onClick={() => go(n)} className={cn("block w-full border-b border-l-4 border-b-line px-4 py-3 text-left hover:bg-white/5", SEV[n.severity])}>
                <div className="flex items-start gap-2">
                  {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-yellow" aria-label="unread" />}
                  {ICON[n.kind] && <span className="text-sm" aria-hidden>{ICON[n.kind]}</span>}
                  <span className={cn("text-sm", n.read ? "text-white/70" : "font-extrabold text-white", n.severity === "critical" && "text-bad")}>{n.title}</span>
                </div>
                {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{n.body}</p>}
                <p className="mt-1 text-[11px] text-muted">{niceDay(cairoDay(n.created_at))}, {cairoTime(n.created_at)} · {n.actor}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
