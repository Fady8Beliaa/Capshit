import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/env";

/**
 * Secret-key client. Server only: creating and resetting members, sign-in lockouts, sign-in logging.
 * The key comes from the SUPABASE_SECRET_KEY environment variable and never reaches the browser.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not set");
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const emailFor = (username: string) =>
  `${username}@${process.env.HQ_EMAIL_DOMAIN || "hq.capshit.local"}`;

export const normalizeUsername = (u: unknown) =>
  String(u ?? "").trim().toLowerCase();

export const USERNAME_RE = /^[a-z0-9._-]{2,30}$/;
