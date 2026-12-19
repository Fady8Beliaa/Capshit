"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, emailFor, normalizeUsername } from "@/lib/supabase/admin";

export type SignInState = { error?: string; username?: string };

const LOCKED = "Too many wrong passwords. Try again in 15 min.";

/** Lockout and the sign-in log live in the database (hq_auth_locked / hq_auth_attempt, secret key only). */
export async function signIn(_prev: SignInState, form: FormData): Promise<SignInState> {
  const username = normalizeUsername(form.get("username"));
  const password = String(form.get("password") ?? "");
  if (!username || !password) return { error: "Enter your username and password.", username };

  const admin = createAdminClient();
  const { data: locked } = await admin.rpc("hq_auth_locked", { p_username: username });
  if (locked) return { error: LOCKED, username };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: emailFor(username), password });
  if (error || !data.user) {
    const { data: att } = await admin.rpc("hq_auth_attempt", { p_username: username, p_ok: false, p_user_id: null });
    return { error: att?.locked ? "Too many wrong passwords. Locked for 15 min." : "Wrong username or password.", username };
  }

  const { data: profile } = await admin.from("profiles").select("active, must_change_password").eq("id", data.user.id).maybeSingle();
  if (!profile?.active) {
    await supabase.auth.signOut({ scope: "local" });
    await admin.rpc("hq_auth_attempt", { p_username: username, p_ok: false, p_user_id: data.user.id });
    return { error: "This account isn't active. Ask an admin.", username };
  }

  await admin.rpc("hq_auth_attempt", { p_username: username, p_ok: true, p_user_id: data.user.id });
  redirect(profile.must_change_password ? "/change-password" : "/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
