"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type PwState = { error?: string };

export async function changePassword(_prev: PwState, form: FormData): Promise<PwState> {
  const pw = String(form.get("password") ?? "");
  const again = String(form.get("again") ?? "");
  if (pw.length < 8) return { error: "Use at least 8 characters." };
  if (pw !== again) return { error: "The two passwords don't match." };

  const supabase = await createClient();
  const { data: c } = await supabase.auth.getClaims();
  const uid = c?.claims?.sub;
  if (!uid) redirect("/login");

  const { error } = await supabase.auth.updateUser({ password: pw });
  if (error) return { error: error.message.includes("different") ? "Pick a password you haven't used here before." : "Couldn't save it. Try again." };

  const admin = createAdminClient();
  const { data: p } = await admin.from("profiles").select("*").eq("id", uid).single();
  await admin.rpc("hq_srv_save_profile", {
    p_actor: uid, p_id: uid, p_username: p.username, p_display_name: p.display_name, p_role: p.role,
    p_titles: p.titles, p_active: p.active, p_must_change: false,
  });
  await admin.rpc("hq_srv_log", { p_actor: uid, p_action: "password_changed", p_area: "auth", p_row: p.username, p_detail: null });
  redirect("/");
}
