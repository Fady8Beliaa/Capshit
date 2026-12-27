"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LayoutDashboard, ShoppingBag, ClipboardList, Boxes, Wallet, KanbanSquare, FileBarChart, Users, History, Settings, LogOut, Menu, X, Store, KeyRound, Truck, Undo2, ChevronDown,
} from "lucide-react";
import { Brand } from "@/components/brand";
import { Bell } from "@/components/bell";
import { InstallApp } from "@/components/install-app";
import { signOut } from "@/app/login/actions";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/profile";
import type { Me } from "@/lib/types";

type NavItem = { href: string; label: string; icon: React.ElementType; admin?: boolean; courier?: boolean; soon?: string };
type NavGroup = { id: string; label: string | null; items: NavItem[] };
/** The sidebar, in groups. A group opens and closes; the one you're in is always open. */
const NAV: NavGroup[] = [
  { id: "home", label: null, items: [{ href: "/", label: "Dashboard", icon: LayoutDashboard }] },
  { id: "sell", label: "Sell", items: [
    { href: "/cashier", label: "Cashier", icon: ShoppingBag },
    { href: "/preorders", label: "Online orders", icon: ClipboardList, admin: true },
    { href: "/delivery", label: "Delivery", icon: Truck, admin: true, courier: true },
    { href: "/returns", label: "Returns", icon: Undo2, admin: true },
  ] },
  { id: "money", label: "Stock & money", items: [
    { href: "/stock", label: "Stock", icon: Boxes, admin: true },
    { href: "/money", label: "Money", icon: Wallet, admin: true },
    { href: "/reports", label: "Reports", icon: FileBarChart, admin: true },
  ] },
  { id: "grow", label: "Growth", items: [{ href: "/pipeline", label: "Pipeline", icon: KanbanSquare, admin: true }] },
  { id: "team", label: "Team & setup", items: [
    { href: "/members", label: "Members", icon: Users, admin: true },
    { href: "/activity", label: "Activity", icon: History, admin: true },
    { href: "/settings", label: "Settings", icon: Settings, admin: true },
  ] },
];
const isActive = (href: string, path: string) => (href === "/" ? path === "/" : path.startsWith(href));
const CLOSED_KEY = "hq_nav_closed";

export function Shell({ me, siteUrl, courier = false, avatarColor = null, children }: { me: Me; siteUrl: string; courier?: boolean; avatarColor?: string | null; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const isCourier = me.role === "courier";
  const groups = NAV.map((g) => ({ ...g, items: g.items
    .filter((n) => (isCourier ? n.href === "/delivery" : !n.admin || me.role === "admin" || (n.courier && courier)))
    .map((n) => (n.href === "/delivery" && me.role !== "admin" ? { ...n, label: "My runs" } : n)) }))
    .filter((g) => g.items.length);
  // staff see a short menu: no groups, just the links
  const flat = me.role !== "admin";
  // which groups are closed is remembered on this device
  const [closed, setClosed] = useState<string[]>([]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { setClosed(JSON.parse(localStorage.getItem(CLOSED_KEY) ?? "[]")) } catch {} }, []);
  const toggle = (id: string) => setClosed((c) => { const next = c.includes(id) ? c.filter((x) => x !== id) : [...c, id];
    try { localStorage.setItem(CLOSED_KEY, JSON.stringify(next)) } catch {} return next });

  const link = (n: NavItem) => {
        const active = isActive(n.href, path);
        const Icon = n.icon;
        if (n.soon)
          return (
            <span key={n.href} className="flex items-center gap-3 rounded-xl px-3 py-2.5 font-bold text-muted/60" title={`Coming in ${n.soon}`}>
              <Icon size={19} /> {n.label}
              <span className="ml-auto rounded-full border border-line px-2 py-0.5 text-[10px] font-extrabold uppercase">{n.soon}</span>
            </span>
          );
        return (
          <Link key={n.href} href={n.href} onClick={() => setOpen(false)}
            className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 font-bold transition",
              active ? "bg-yellow text-ink shadow-[3px_3px_0_#000]" : "text-white/90 hover:bg-white/5")}>
            <Icon size={19} /> {n.label}
          </Link>
        );
  };
  const nav = (
    <nav className="hq-nav -mx-2 min-h-0 flex-1 overflow-y-auto px-2" aria-label="HQ menu">
      <div className="flex flex-col gap-1 pb-2">
        {flat ? groups.flatMap((g) => g.items).map(link) : groups.map((g) => {
          if (!g.label) return <div key={g.id} className="flex flex-col gap-1">{g.items.map(link)}</div>;
          const here = g.items.some((n) => isActive(n.href, path));
          const isOpen = here || !closed.includes(g.id);
          return (
            <div key={g.id} className="mt-2" data-group={g.id}>
              <button type="button" onClick={() => toggle(g.id)} aria-expanded={isOpen} aria-controls={`nav-${g.id}`} disabled={here}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-muted hover:text-white disabled:cursor-default disabled:hover:text-muted">
                {g.label}
                <ChevronDown size={15} className={cn("ml-auto transition-transform", !isOpen && "-rotate-90")} aria-hidden />
              </button>
              <div id={`nav-${g.id}`} hidden={!isOpen} className="mt-1 flex flex-col gap-1">{g.items.map(link)}</div>
            </div>
          );
        })}
      </div>
    </nav>
  );

  const footer = (
    <div className="mt-auto shrink-0 space-y-1 border-t-2 border-line pt-3">
      <InstallApp />
      {siteUrl && !isCourier && (
        <a href={siteUrl + "/staff"} className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold text-light hover:bg-white/5">
          <Store size={17} /> Stand portal (/staff)
        </a>
      )}
      <Link href="/change-password" onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold text-white/80 hover:bg-white/5">
        <KeyRound size={17} /> Change password
      </Link>
      <form action={signOut}>
        <button className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold text-white/80 hover:bg-white/5 cursor-pointer">
          <LogOut size={17} /> Sign out
        </button>
      </form>
    </div>
  );

  const who = (
    <Link href="/profile" onClick={() => setOpen(false)} title="My profile" aria-label={`My profile: ${me.display_name}`}
      className={cn("-m-1.5 flex items-center gap-2.5 rounded-xl p-1.5 hover:bg-white/5", path.startsWith("/profile") && "bg-white/5")}>
      <Avatar name={me.display_name} color={avatarColor} size={36} />
      <span className="min-w-0 leading-tight">
        <span className="block truncate font-extrabold">{me.display_name}</span>
        <span className="block text-xs text-muted">{me.role === "admin" ? "Admin" : me.role === "courier" ? "Courier" : "Staff"}{me.titles.length ? " · " + me.titles.join(", ") : ""}</span>
      </span>
    </Link>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[250px_minmax(0,1fr)]">
      {/* desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-4 border-r-2 border-line bg-panel p-4 lg:flex">
        <Link href={isCourier ? "/delivery" : "/"}><Brand small /></Link>
        {nav}
        {footer}
      </aside>

      {/* phone top bar + menu */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b-2 border-line bg-ink/95 px-4 py-3 backdrop-blur lg:hidden">
        <Link href={isCourier ? "/delivery" : "/"}><Brand small /></Link>
        <div className="flex items-center gap-2"><Bell /><button onClick={() => setOpen(true)} className="rounded-xl border-2 border-line p-2" aria-label="Open menu"><Menu size={20} /></button></div>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal>
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[280px] flex-col gap-5 border-r-2 border-line bg-panel p-4">
            <div className="flex items-center justify-between"><Brand small /><button onClick={() => setOpen(false)} aria-label="Close menu" className="p-2"><X size={20} /></button></div>
            {who}
            {nav}
            {footer}
          </div>
        </div>
      )}

      <div className="min-w-0">
        <div className="hidden items-center justify-end gap-4 border-b-2 border-line px-6 py-3 lg:flex"><Bell />{who}</div>
        <main className={cn("mx-auto w-full px-4 py-5 sm:px-6", path.startsWith("/pipeline") ? "max-w-none" : "max-w-6xl")}>{children}</main>
      </div>
    </div>
  );
}

export function PageTitle({ children, sub, right }: { children: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-head text-3xl -rotate-1">{children}</h1>
        {sub && <p className="mt-1 text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
