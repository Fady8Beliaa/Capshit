import { PageTitle } from "@/components/shell";
import { Dashboard } from "@/components/dashboard/dashboard";
import { requireMember } from "@/lib/auth";

export default async function Home() {
  const me = await requireMember();
  return (
    <>
      <PageTitle sub="How are we doing? Days follow Cairo time.">Yo {me.display_name.split(" ")[0]} 👋</PageTitle>
      <Dashboard />
    </>
  );
}
