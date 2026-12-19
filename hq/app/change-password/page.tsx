import { redirect } from "next/navigation";
import { getMe } from "@/lib/auth";
import { Brand } from "@/components/brand";
import { ChangePasswordForm } from "./form";

export default async function ChangePasswordPage() {
  const me = await getMe();
  if (!me) redirect("/login");
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <div className="w-full max-w-sm rounded-3xl border-2 border-line bg-panel p-6 shadow-[6px_6px_0_#23427d]">
        <Brand />
        <h1 className="mt-5 font-head text-2xl">Hey {me.display_name} 👋</h1>
        <p className="mt-1 text-muted">
          {me.must_change_password ? "You signed in with a temporary password. Pick your own to continue." : "Change your password."}
        </p>
        <ChangePasswordForm />
      </div>
    </main>
  );
}
