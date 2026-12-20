import { Brand } from "@/components/brand";
import { LoginForm } from "./form";
import { InstallApp } from "@/components/install-app";

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <div className="w-full max-w-sm rounded-3xl border-2 border-line bg-panel p-6 shadow-[6px_6px_0_#23427d]">
        <Brand />
        <p className="mt-3 -rotate-1 inline-block rounded-md bg-yellow px-2 py-0.5 text-sm font-extrabold text-ink">Team only. Standards down, security up.</p>
        <LoginForm />
        <p className="mt-5 text-center text-sm text-muted">No account? Ask an admin to add you.</p>
        <InstallApp className="mt-3 border-t-2 border-line pt-3" />
      </div>
    </main>
  );
}
