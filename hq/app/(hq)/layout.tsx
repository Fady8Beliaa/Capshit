import { requireMember } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { MeProvider } from "@/components/me";
import { SITE_URL } from "@/lib/env";

export default async function HQLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMember();
  return (
    <MeProvider me={me}>
      <Shell me={me} siteUrl={SITE_URL}>{children}</Shell>
    </MeProvider>
  );
}
