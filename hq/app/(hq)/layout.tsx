import { requireMember } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { MeProvider } from "@/components/me";
import { SITE_URL } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export default async function HQLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMember();
  // staff linked to a courier get "My runs" (until 24-hq-delivery.sql is run, the call fails and nobody is a courier)
  let courier = false;
  if (me.role !== "admin") {
    const { data } = await (await createClient()).rpc("hq_delivery_refs");
    courier = !!data?.my_courier;
  }
  return (
    <MeProvider me={me}>
      <Shell me={me} siteUrl={SITE_URL} courier={courier}>{children}</Shell>
    </MeProvider>
  );
}
