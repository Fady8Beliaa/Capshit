"use client";
import { createClient } from "@/lib/supabase/client";
import type { CashierState } from "@/lib/types";

/** Everything the Cashier needs in one call. Staff get their own history and no costs. */
export async function loadCashier(): Promise<CashierState> {
  const { data, error } = await createClient().rpc("hq_cashier_state");
  if (error) throw new Error(error.message);
  if (data?.status !== "ok") throw new Error("You're signed out or not active. Sign in again.");
  const st = data as CashierState;
  // "Courier cash (COD)" is only for deliveries: staff never pick it at the stand
  st.payment_methods = st.payment_methods.filter((p) => p.name.toLowerCase() !== "courier cash (cod)");
  // caps held for deliveries (24-hq-delivery.sql; before it's run nothing is reserved)
  const { data: r } = await createClient().rpc("hq_reserved_caps");
  const reserved = new Map<number, number>(r?.status === "ok" ? (r.items as { item_id: number; reserved: number }[]).map((x) => [x.item_id, x.reserved]) : []);
  st.items = st.items.map((it) => ({ ...it, reserved: reserved.get(it.id) ?? 0, free: Math.max(0, it.left - (reserved.get(it.id) ?? 0)) }));
  return st;
}

/** The database refuses a sale that would use caps reserved for deliveries. */
export const reservedMessage = (message: string) => {
  const m = message.match(/reserved_for_delivery: only (\d+)/);
  return m ? `Only ${m[1]} free, the rest are reserved for deliveries.` : null;
};

export const byName = <T extends { name: string }>(xs: T[]) => new Map(xs.map((x) => [x.name, x]));

/** The phone remembers the last source, event and payment method so a sale stays under 10 seconds. */
export const memory = {
  get: (k: string) => { try { return localStorage.getItem("hq_last_" + k) ?? ""; } catch { return ""; } },
  set: (k: string, v: string) => { try { localStorage.setItem("hq_last_" + k, v); } catch {} },
};
