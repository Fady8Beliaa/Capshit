import { requireAdmin } from "@/lib/auth";
import { PageTitle } from "@/components/shell";
import { Reports } from "@/components/reports";

export const metadata = { title: "Reports · cap'S,hit HQ" };

export default async function ReportsPage() {
  await requireAdmin();
  return (
    <>
      <PageTitle sub="Monthly profit and loss, and every list as a CSV for Excel. Days follow Cairo time.">Reports</PageTitle>
      <Reports />
    </>
  );
}
