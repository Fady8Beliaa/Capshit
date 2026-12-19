"use client";
import { createClient } from "@/lib/supabase/client";
import type { EventRow, PayMethod, Source, StockItem, Tag } from "@/lib/types";

export type Lists = { sources: Source[]; events: EventRow[]; pays: PayMethod[]; tags: Tag[] };

export async function loadLists(): Promise<Lists> {
  const sb = createClient();
  const [s, e, p, t] = await Promise.all([
    sb.from("sources").select("*").order("sort").order("id"),
    sb.from("events").select("*").order("starts_on", { ascending: false, nullsFirst: false }).order("id"),
    sb.from("payment_methods").select("*").order("sort").order("id"),
    sb.from("tags").select("*").order("name"),
  ]);
  const err = s.error || e.error || p.error || t.error;
  if (err) throw new Error(err.message);
  return { sources: s.data as Source[], events: e.data as EventRow[], pays: p.data as PayMethod[], tags: t.data as Tag[] };
}

export async function loadStock(): Promise<StockItem[]> {
  const { data, error } = await createClient().rpc("hq_stock");
  if (error) throw new Error(error.message);
  if (data?.status !== "ok") throw new Error("Not allowed");
  return data.items as StockItem[];
}

export const live = <T extends { archived_at: string | null }>(xs: T[]) => xs.filter((x) => !x.archived_at);
export const byId = <T extends { id: number | string }>(xs: T[]) => new Map(xs.map((x) => [String(x.id), x]));

/** The phone remembers the last source, event and payment method so a sale stays under 10 seconds. */
export const memory = {
  get: (k: string) => { try { return localStorage.getItem("hq_last_" + k) ?? ""; } catch { return ""; } },
  set: (k: string, v: string) => { try { localStorage.setItem("hq_last_" + k, v); } catch {} },
};
