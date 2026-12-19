"use server";
import { revalidatePath } from "next/cache";
import { getMe } from "@/lib/auth";
import { createAdminClient, normalizeUsername } from "@/lib/supabase/admin";
import { createMember, parseTitles } from "@/lib/members";
import type { Role } from "@/lib/types";

export type MemberState = { error?: string; ok?: string; values?: Record<string, string | string[]> };

async function adminOnly() {
  const me = await getMe();
  if (!me || me.role !== "admin" || me.must_change_password) throw new Error("Admins only");
  return me;
}

export async function addMember(_p: MemberState, form: FormData): Promise<MemberState> {
  const me = await adminOnly();
  const username = normalizeUsername(form.get("username"));
  const res = await createMember(me.id, {
    username,
    display_name: String(form.get("display_name") ?? ""),
    role: String(form.get("role")) as Role,
    titles: parseTitles(form.getAll("titles")),
    password: String(form.get("password") ?? ""),
    must_change: true,
  });
  if (res.error) return { error: res.error, values: { username, display_name: String(form.get("display_name") ?? ""), role: String(form.get("role") ?? "staff"), titles: form.getAll("titles").map(String) } };
  revalidatePath("/members");
  return { ok: `${username} added. Send them the username and temporary password; they pick their own on first sign-in.` };
}

export async function saveMember(_p: MemberState, form: FormData): Promise<MemberState> {
  const me = await adminOnly();
  const id = String(form.get("id"));
  const admin = createAdminClient();
  const { data: p } = await admin.from("profiles").select("*").eq("id", id).single();
  if (!p) return { error: "Member not found." };

  const intent = String(form.get("intent"));
  let role = p.role as Role, titles = p.titles as string[], active = p.active as boolean, display = p.display_name as string;
  let mustChange = p.must_change_password as boolean;

  if (intent === "save") {
    role = String(form.get("role")) as Role;
    titles = parseTitles(form.getAll("titles"));
    display = String(form.get("display_name") ?? "").trim();
    if (!display || display.length > 60) return { error: "Display name is required (max 60)." };
  } else if (intent === "deactivate") active = false;
  else if (intent === "reactivate") active = true;
  else if (intent === "reset") {
    const pw = String(form.get("password") ?? "");
    if (pw.length < 8) return { error: "Temporary password: at least 8 characters." };
    const { error } = await admin.auth.admin.updateUserById(id, { password: pw });
    if (error) return { error: "Couldn't reset: " + error.message };
    mustChange = true;
    await admin.from("login_attempts").delete().eq("username", p.username);
    await admin.rpc("hq_srv_log", { p_actor: me.id, p_action: "password_reset", p_area: "auth", p_row: p.username, p_detail: "temporary password set by admin" });
  } else return { error: "Unknown action." };

  // never lock the team out: keep at least one active admin, and don't demote/deactivate yourself
  if (id === me.id && (role !== "admin" || !active)) return { error: "You can't remove your own admin access. Ask another admin." };
  if (p.role === "admin" && p.active && (role !== "admin" || !active)) {
    const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin").eq("active", true);
    if ((count ?? 0) <= 1) return { error: "HQ needs at least one active admin." };
  }

  const { error } = await admin.rpc("hq_srv_save_profile", {
    p_actor: me.id, p_id: id, p_username: p.username, p_display_name: display, p_role: role, p_titles: titles,
    p_active: active, p_must_change: mustChange,
  });
  if (error) return { error: error.message };
  // a deactivated member is blocked from signing in again (rows stay; their name stays on every sale)
  if (intent === "deactivate" || intent === "reactivate") {
    await admin.auth.admin.updateUserById(id, { ban_duration: intent === "deactivate" ? "876000h" : "none" });
  }
  revalidatePath("/members");
  return { ok: intent === "reset" ? `Temporary password set for ${p.username}.` : intent === "save" ? "Saved." : intent === "deactivate" ? `${p.display_name} deactivated.` : `${p.display_name} is back.` };
}
