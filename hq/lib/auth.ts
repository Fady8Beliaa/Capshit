import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Me } from "@/lib/types";

/** The signed-in, active member, or null. */
export async function getMe(): Promise<Me | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const uid = data?.claims?.sub;
  if (!uid) return null;
  const { data: p } = await supabase
    .from("profiles")
    .select("id, username, display_name, role, titles, is_partner, active, must_change_password")
    .eq("id", uid)
    .maybeSingle();
  if (!p || !p.active) return null;
  return {
    id: p.id,
    username: p.username,
    display_name: p.display_name,
    role: p.role,
    titles: p.titles ?? [],
    is_partner: !!p.is_partner,
    must_change_password: p.must_change_password,
  };
}

/** For pages: signed-in member who already set their own password. */
export async function requireMember(): Promise<Me> {
  const me = await getMe();
  if (!me) redirect("/login");
  if (me.must_change_password) redirect("/change-password");
  return me;
}

/** Pages couriers don't use (Dashboard, Cashier): they go to their runs instead. */
export async function requireDesk(): Promise<Me> {
  const me = await requireMember();
  if (me.role === "courier") redirect("/delivery");
  return me;
}

export async function requireAdmin(): Promise<Me> {
  const me = await requireMember();
  if (me.role !== "admin") redirect("/");
  return me;
}
