import { requireMember } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { MeProvider } from "@/components/me";
import { SITE_URL } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export default async function HQLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMember();
  // staff linked to a courier get "My runs" (until 24-hq-delivery.sql is run, the call fails and nobody is a courier)
  let courier = false;
  const sb = await createClient();
  if (me.role !== "admin") {
    const { data } = await sb.rpc("hq_delivery_refs");
    courier = !!data?.my_courier;
  }
  // avatar colour from My profile (26-hq-profile.sql; before it's run everyone keeps the default)
  const { data: prof } = await sb.rpc("hq_my_profile");
  const avatarColor: string | null = prof?.status === "ok" ? prof.avatar_color : null;
  return (
    <MeProvider me={me}>
      <Shell me={me} siteUrl={SITE_URL} courier={courier} avatarColor={avatarColor}>{children}</Shell>
    </MeProvider>
  );
}
