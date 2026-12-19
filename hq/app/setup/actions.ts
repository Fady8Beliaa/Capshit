"use server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient, normalizeUsername } from "@/lib/supabase/admin";
import { createMember, parseTitles } from "@/lib/members";

export type SetupState = { error?: string; done?: string[]; values?: { username: string; display_name: string; titles: string[] } };

const codeOk = (given: string) => {
  const real = process.env.SETUP_CODE ?? "";
  if (real.length < 12) return false;
  const a = Buffer.from(given), b = Buffer.from(real);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Works only while SETUP_CODE is set and fewer than 3 admins exist. Creates admins with their own passwords. */
export async function setupAdmin(prev: SetupState, form: FormData): Promise<SetupState> {
  const values = { username: String(form.get("username") ?? ""), display_name: String(form.get("display_name") ?? ""), titles: form.getAll("titles").map(String) };
  prev = { ...prev, values };
  if (!codeOk(String(form.get("code") ?? ""))) return { ...prev, error: "Wrong setup code." };
  const admin = createAdminClient();
  const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin");
  if ((count ?? 0) >= 3) return { ...prev, error: "Setup is closed: the admins already exist. Add people from Members." };

  const username = normalizeUsername(form.get("username"));
  const res = await createMember(null, {
    username,
    display_name: String(form.get("display_name") ?? ""),
    role: "admin",
    titles: parseTitles(form.getAll("titles")),
    password: String(form.get("password") ?? ""),
    must_change: false,
  });
  if (res.error) return { ...prev, error: res.error };
  await admin.rpc("hq_srv_log", { p_actor: res.id, p_action: "setup_admin_created", p_area: "auth", p_row: username, p_detail: "created through /setup" });
  return { done: [...(prev.done ?? []), username] };
}
