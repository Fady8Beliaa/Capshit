import { requireAdmin } from "@/lib/auth";
import { PageTitle } from "@/components/shell";
import { Stock } from "@/components/stock/stock";

export const metadata = { title: "Stock · cap'S,hit HQ" };

export default async function StockPage() {
  await requireAdmin();
  return (
    <>
      <PageTitle sub="Caps, what they cost, restocks and lost or found pieces. Left = opening stock + restocks − sold − kept ± fixes.">Stock</PageTitle>
      <Stock />
    </>
  );
}
