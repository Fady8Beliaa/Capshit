"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type PwState = { error?: string };

export async function changePassword(_prev: PwState, form: FormData): Promise<PwState> {
  const pw = String(form.get("password") ?? "");
  const again = String(form.get("again") ?? "");
  if (pw.length < 8) return { error: "Use at least 8 characters." };
  if (pw !== again) return { error: "The two passwords don't match." };

  const supabase = await createClient();
  const { data: c } = await supabase.auth.getClaims();
  if (!c?.claims?.sub) redirect("/login");

  const { error } = await supabase.auth.updateUser({ password: pw });
  if (error) return { error: error.message.includes("different") ? "Pick a password you haven't used here before." : "Couldn't save it. Try again." };

  await supabase.rpc("hq_password_changed"); // clears the first-sign-in flag (logged as you)
  redirect("/");
}
