import { PageTitle } from "@/components/shell";
import { requireDesk } from "@/lib/auth";
import { Cashier } from "@/components/cashier/cashier";

export const metadata = { title: "Cashier · cap'S,hit HQ" };

export default async function CashierPage({ searchParams }: { searchParams: Promise<{ lead?: string; po?: string }> }) {
  await requireDesk();
  const { lead, po } = await searchParams;
  const leadId = lead && /^\d+$/.test(lead) ? Number(lead) : null;
  return (
    <>
      <PageTitle sub="Tap SELL to build a basket, then checkout. Everything is saved with your name.">Cashier</PageTitle>
      <Cashier leadId={leadId} po={po && /^PO-[A-Z0-9]{5}$/i.test(po) ? po.toUpperCase() : null} />
    </>
  );
}
