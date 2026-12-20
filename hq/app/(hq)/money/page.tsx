import { requireAdmin } from "@/lib/auth";
import { PageTitle } from "@/components/shell";
import { Money } from "@/components/money/money";

export const metadata = { title: "Money · cap'S,hit HQ" };

export default async function MoneyPage() {
  await requireAdmin();
  return (
    <>
      <PageTitle sub="Everything that isn't a cap sale: expenses, other income, partner money, and the cash in each payment method.">Money</PageTitle>
      <Money />
    </>
  );
}
