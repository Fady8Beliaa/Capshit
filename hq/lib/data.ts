"use client";
import { createClient } from "@/lib/supabase/client";
import type { CashierState } from "@/lib/types";

/** Everything the Cashier needs in one call. Staff get their own history and no costs. */
export async function loadCashier(): Promise<CashierState> {
  const { data, error } = await createClient().rpc("hq_cashier_state");
  if (error) throw new Error(error.message);
  if (data?.status !== "ok") throw new Error("You're signed out or not active. Sign in again.");
  return data as CashierState;
}

export const byName = <T extends { name: string }>(xs: T[]) => new Map(xs.map((x) => [x.name, x]));

/** The phone remembers the last source, event and payment method so a sale stays under 10 seconds. */
export const memory = {
  get: (k: string) => { try { return localStorage.getItem("hq_last_" + k) ?? ""; } catch { return ""; } },
  set: (k: string, v: string) => { try { localStorage.setItem("hq_last_" + k, v); } catch {} },
};
