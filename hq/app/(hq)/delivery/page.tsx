import { requireMember } from "@/lib/auth";
import { PageTitle } from "@/components/shell";
import { DeliveryAdmin } from "@/components/delivery/delivery";
import { CourierRuns } from "@/components/delivery/courier";

export const metadata = { title: "Delivery · cap'S,hit HQ" };

/** Admins: the delivery board. Staff: their own runs (only if their login is linked to a courier). */
export default async function DeliveryPage({ searchParams }: { searchParams: Promise<{ id?: string; tab?: string; card?: string }> }) {
  const me = await requireMember();
  const { id, tab, card } = await searchParams;
  if (me.role !== "admin")
    return (<>
      <PageTitle sub="Your runs. Call before you go, collect the money, tap delivered.">My runs</PageTitle>
      <CourierRuns />
    </>);
  return (
    <>
      <PageTitle sub="Website and phone orders on their way. Confirm website orders from Online orders.">Delivery</PageTitle>
      <DeliveryAdmin focusId={id && /^\d+$/.test(id) ? Number(id) : null} cardId={card && /^\d+$/.test(card) ? Number(card) : null} initialTab={tab === "cash" ? "cash" : tab === "dashboard" ? "dashboard" : "board"} />
    </>
  );
}
