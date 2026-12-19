"use server";
import { revalidatePath } from "next/cache";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, normalizeUsername } from "@/lib/supabase/admin";
import { createMember, parseTitles, SET_MEMBER_MSG } from "@/lib/members";
import type { Role } from "@/lib/types";

export type MemberState = { error?: string; ok?: string; values?: Record<string, string | string[]> };

async function adminOnly() {
  const me = await getMe();
  if (!me || me.role !== "admin" || me.must_change_password) throw new Error("Admins only");
  return me;
}

export async function addMember(_p: MemberState, form: FormData): Promise<MemberState> {
  await adminOnly();
  const username = normalizeUsername(form.get("username"));
  const res = await createMember({
    username,
    display_name: String(form.get("display_name") ?? ""),
    role: String(form.get("role")) as Role,
    titles: parseTitles(form.getAll("titles")),
    password: String(form.get("password") ?? ""),
  });
  revalidatePath("/members");
  if (res.error) return { error: res.error, values: { username, display_name: String(form.get("display_name") ?? ""), role: String(form.get("role") ?? "staff"), titles: form.getAll("titles").map(String) } };
  return { ok: `${username} added. Send them the username and temporary password; they pick their own on first sign-in.` };
}

export async function saveMember(_p: MemberState, form: FormData): Promise<MemberState> {
  const me = await adminOnly();
  const id = String(form.get("id"));
  const sb = await createClient();
  const { data: p } = await sb.from("profiles").select("*").eq("id", id).single();
  if (!p) return { error: "Member not found." };

  const intent = String(form.get("intent"));
  let role = p.role as Role, titles = p.titles as string[], active = p.active as boolean, display = p.display_name as string;

  if (intent === "reset") {
    const pw = String(form.get("password") ?? "");
    if (pw.length < 8) return { error: "Temporary password: at least 8 characters." };
    const admin = createAdminClient();
    const { error } = await admin.auth.admin.updateUserById(id, { password: pw });
    if (error) return { error: "Couldn't reset: " + error.message };
    await admin.from("profiles").update({ must_change_password: true }).eq("id", id);
    revalidatePath("/members");
    return { ok: `Temporary password set for ${p.username}. They pick their own at next sign-in.` };
  }
  if (intent === "save") {
    role = String(form.get("role")) as Role;
    titles = parseTitles(form.getAll("titles"));
    display = String(form.get("display_name") ?? "").trim();
    if (!display || display.length > 60) return { error: "Display name is required (max 60)." };
  } else if (intent === "deactivate") active = false;
  else if (intent === "reactivate") active = true;
  else return { error: "Unknown action." };

  if (id === me.id && (role !== "admin" || !active)) return { error: "You can't remove your own admin access. Ask another admin." };

  // as the signed-in admin, so the activity log shows who changed it (the database also guards the last admin)
  const { data: res, error } = await sb.rpc("hq_set_member", {
    p_id: id, p_display_name: display, p_role: role, p_titles: titles, p_is_partner: titles.includes("Partner"), p_active: active,
  });
  if (error) return { error: error.message };
  if (res?.status !== "ok") return { error: SET_MEMBER_MSG[res?.status] ?? "Couldn't save." };
  // a deactivated member can't sign in again (their name stays on every sale)
  if (intent === "deactivate" || intent === "reactivate") {
    await createAdminClient().auth.admin.updateUserById(id, { ban_duration: intent === "deactivate" ? "876000h" : "none" });
  }
  revalidatePath("/members");
  return { ok: intent === "save" ? "Saved." : intent === "deactivate" ? `${p.display_name} deactivated.` : `${p.display_name} is back.` };
}
