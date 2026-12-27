import "server-only";
import { createAdminClient, emailFor, USERNAME_RE } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/types";

export const TITLE_OPTIONS = ["Administrator", "Technician", "Partner", "Cashier", "Designer", "Marketing"];

export function parseTitles(raw: FormDataEntryValue[]): string[] {
  return [...new Set(raw.map((t) => String(t).trim()).filter((t) => t && t.length <= 30))].slice(0, 8);
}

export const SET_MEMBER_MSG: Record<string, string> = {
  forbidden: "Admins only.", invalid: "Check the name and role.", not_found: "Member not found.",
  last_admin: "HQ needs at least one active admin.",
};

/**
 * New member: the login is made with the secret key; the database then gives it a profile (inactive, staff).
 * The signed-in admin sets role, titles and switches it on with hq_set_member, so the log shows who did it.
 */
export async function createMember(m: {
  username: string; display_name: string; role: Role; titles: string[]; password: string;
}): Promise<{ error?: string; id?: string }> {
  if (!USERNAME_RE.test(m.username)) return { error: "Username: 3–30 lowercase letters, numbers, dot, dash or underscore." };
  const display = m.display_name.trim();
  if (!display || display.length > 60) return { error: "Display name is required (max 60)." };
  if (m.role !== "admin" && m.role !== "staff" && m.role !== "courier") return { error: "Pick a role." };
  if (m.password.length < 8) return { error: "Temporary password: at least 8 characters." };

  const admin = createAdminClient();
  const { data: taken } = await admin.from("profiles").select("id").eq("username", m.username).maybeSingle();
  if (taken) return { error: "That username is taken." };

  const { data, error } = await admin.auth.admin.createUser({
    email: emailFor(m.username), password: m.password, email_confirm: true,
    user_metadata: { username: m.username, display_name: display },
  });
  if (error || !data.user) return { error: error?.message?.includes("already") ? "That username is taken." : `Couldn't create the login: ${error?.message ?? "unknown error"}` };

  const sb = await createClient();
  const { data: res, error: e } = await sb.rpc("hq_set_member", {
    p_id: data.user.id, p_display_name: display, p_role: m.role, p_titles: m.titles,
    p_is_partner: m.titles.includes("Partner"), p_active: true,
  });
  if (e || res?.status !== "ok") {
    // the login exists but stays switched off; an admin can fix it from the list
    return { error: `Login made, but couldn't switch it on: ${e?.message ?? SET_MEMBER_MSG[res?.status] ?? res?.status}. Edit them below.` };
  }
  return { id: data.user.id };
}
