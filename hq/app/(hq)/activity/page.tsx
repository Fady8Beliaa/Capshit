import { requireAdmin } from "@/lib/auth";
import { PageTitle } from "@/components/shell";
import { Activity } from "@/components/activity";

export const metadata = { title: "Activity · cap'S,hit HQ" };

export default async function ActivityPage() {
  await requireAdmin();
  return (
    <>
      <PageTitle sub="Every create, edit, void and sign-in, with before and after. Nobody can edit or delete it.">Activity log</PageTitle>
      <Activity />
    </>
  );
}
