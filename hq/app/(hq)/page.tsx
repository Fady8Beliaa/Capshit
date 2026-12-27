import { PageTitle } from "@/components/shell";
import { Dashboard } from "@/components/dashboard/dashboard";
import { requireDesk } from "@/lib/auth";

export default async function Home() {
  const me = await requireDesk();
  return (
    <>
      <PageTitle sub="How are we doing? Days follow Cairo time.">Yo {me.display_name.split(" ")[0]} 👋</PageTitle>
      <Dashboard />
    </>
  );
}
