import "server-only";
import { createAdminClient, emailFor, USERNAME_RE } from "@/lib/supabase/admin";
import type { Role } from "@/lib/types";

export const TITLE_OPTIONS = ["Administrator", "Technician", "Partner", "Cashier", "Designer", "Marketing"];

export function parseTitles(raw: FormDataEntryValue[]): string[] {
  return [...new Set(raw.map((t) => String(t).trim()).filter((t) => t && t.length <= 30))].slice(0, 8);
}

/** Creates the sign-in account and the member profile together (undoes the account if the profile fails). */
export async function createMember(actor: string | null, m: {
  username: string; display_name: string; role: Role; titles: string[]; password: string; must_change: boolean;
}): Promise<{ error?: string; id?: string }> {
  if (!USERNAME_RE.test(m.username)) return { error: "Username: 2–30 lowercase letters, numbers, dot, dash or underscore." };
  if (!m.display_name.trim() || m.display_name.length > 60) return { error: "Display name is required (max 60)." };
  if (m.role !== "admin" && m.role !== "staff") return { error: "Pick a role." };
  if (m.password.length < 8) return { error: "Temporary password: at least 8 characters." };

  const admin = createAdminClient();
  const { data: taken } = await admin.from("profiles").select("id").eq("username", m.username).maybeSingle();
  if (taken) return { error: "That username is taken." };

  const { data, error } = await admin.auth.admin.createUser({
    email: emailFor(m.username), password: m.password, email_confirm: true, user_metadata: { username: m.username },
  });
  if (error || !data.user) return { error: error?.message?.includes("already") ? "That username is taken." : `Couldn't create the account: ${error?.message ?? "unknown error"}` };

  const { error: pErr } = await admin.rpc("hq_srv_save_profile", {
    p_actor: actor ?? data.user.id, p_id: data.user.id, p_username: m.username, p_display_name: m.display_name.trim(),
    p_role: m.role, p_titles: m.titles, p_active: true, p_must_change: m.must_change,
  });
  if (pErr) {
    await admin.auth.admin.deleteUser(data.user.id);
    return { error: `Couldn't save the member: ${pErr.message}` };
  }
  return { id: data.user.id };
}
