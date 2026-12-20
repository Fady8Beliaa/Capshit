import { requireAdmin } from "@/lib/auth";
import { PageTitle } from "@/components/shell";
import { Pipeline } from "@/components/pipeline/pipeline";

export const metadata = { title: "Pipeline · cap'S,hit HQ" };

export default async function PipelinePage() {
  await requireAdmin();
  return (
    <>
      <PageTitle sub="Special orders, one card per request. Drag a card across the stages. Won opens the Cashier to make the sale; Lost asks why.">Pipeline</PageTitle>
      <Pipeline />
    </>
  );
}
