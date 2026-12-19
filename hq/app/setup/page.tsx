import { connection } from "next/server";
import { Brand } from "@/components/brand";
import { TITLE_OPTIONS } from "@/lib/members";
import { SetupForm } from "./form";

export default async function SetupPage() {
  await connection(); // read SETUP_CODE per request, not at build time
  const open = (process.env.SETUP_CODE ?? "").length >= 12;
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <div className="w-full max-w-md rounded-3xl border-2 border-line bg-panel p-6 shadow-[6px_6px_0_#23427d]">
        <Brand />
        <h1 className="mt-5 font-head text-2xl">First-time setup</h1>
        {open ? (
          <>
            <p className="mt-1 text-muted">Create the admins (Fady, Youssef, Ibrahim). Each sets their own password here. Closes once 3 admins exist.</p>
            <SetupForm titles={TITLE_OPTIONS} />
          </>
        ) : (
          <p className="mt-2 text-muted">Setup is closed. Sign in, or ask an admin to add you from Members.</p>
        )}
      </div>
    </main>
  );
}
