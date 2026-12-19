"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, emailFor, normalizeUsername } from "@/lib/supabase/admin";

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

export type SignInState = { error?: string; username?: string };

export async function signIn(_prev: SignInState, form: FormData): Promise<SignInState> {
  const username = normalizeUsername(form.get("username"));
  const password = String(form.get("password") ?? "");
  if (!username || !password) return { error: "Enter your username and password.", username };

  const admin = createAdminClient();
  const { data: att } = await admin.from("login_attempts").select("fails, locked_until").eq("username", username).maybeSingle();
  if (att?.locked_until && new Date(att.locked_until) > new Date()) {
    const mins = Math.ceil((new Date(att.locked_until).getTime() - Date.now()) / 60000);
    return { error: `Too many wrong passwords. Try again in ${mins} min.`, username };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: emailFor(username), password });

  if (error || !data.user) {
    const fails = (att?.fails ?? 0) + 1;
    const locked = fails >= MAX_FAILS;
    await admin.from("login_attempts").upsert({
      username,
      fails: locked ? 0 : fails,
      locked_until: locked ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null,
    });
    await admin.rpc("hq_srv_log", {
      p_actor: null, p_action: "sign_in_failed", p_area: "auth", p_row: username,
      p_detail: locked ? `locked for ${LOCK_MINUTES} min after ${MAX_FAILS} wrong passwords` : `wrong password (${fails}/${MAX_FAILS})`,
    });
    return { error: locked ? `Too many wrong passwords. Locked for ${LOCK_MINUTES} min.` : "Wrong username or password.", username };
  }

  const { data: profile } = await admin.from("profiles").select("active, must_change_password").eq("id", data.user.id).maybeSingle();
  if (!profile?.active) {
    await supabase.auth.signOut();
    await admin.rpc("hq_srv_log", { p_actor: data.user.id, p_action: "sign_in_failed", p_area: "auth", p_row: username, p_detail: "account deactivated or not set up" });
    return { error: "This account isn't active. Ask an admin.", username };
  }

  await admin.from("login_attempts").delete().eq("username", username);
  await admin.rpc("hq_srv_log", { p_actor: data.user.id, p_action: "sign_in", p_area: "auth", p_row: username, p_detail: null });
  redirect(profile.must_change_password ? "/change-password" : "/");
}

export async function signOut() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (data?.claims?.sub) {
    await createAdminClient().rpc("hq_srv_log", { p_actor: data.claims.sub, p_action: "sign_out", p_area: "auth", p_row: null, p_detail: null });
  }
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
