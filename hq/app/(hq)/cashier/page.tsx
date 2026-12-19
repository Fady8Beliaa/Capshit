import { PageTitle } from "@/components/shell";
import { Cashier } from "@/components/cashier/cashier";

export const metadata = { title: "Cashier · cap'S,hit HQ" };

export default function CashierPage() {
  return (
    <>
      <PageTitle sub="Tap SELL to build a basket, then checkout. Everything is saved with your name.">Cashier</PageTitle>
      <Cashier />
    </>
  );
}
