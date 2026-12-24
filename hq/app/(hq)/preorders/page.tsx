import { requireAdmin } from "@/lib/auth";
import { PageTitle } from "@/components/shell";
import { Preorders } from "@/components/preorders/preorders";

export const metadata = { title: "Online orders · cap'S,hit HQ" };

export default async function PreordersPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  await requireAdmin();
  const { id } = await searchParams;
  return (
    <>
      <PageTitle sub="Orders from the website. Call or WhatsApp, move them along, and complete the sale at pickup in the Cashier.">Online orders</PageTitle>
      <Preorders focusId={id && /^\d+$/.test(id) ? Number(id) : null} />
    </>
  );
}
