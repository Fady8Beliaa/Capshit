import { requireAdmin } from "@/lib/auth";
import { PageTitle } from "@/components/shell";
import { Returns } from "@/components/returns/returns";

export const metadata = { title: "Returns · cap'S,hit HQ" };

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  await requireAdmin();
  const { id } = await searchParams;
  return (
    <>
      <PageTitle sub="Problems customers reported from “track my order”. Production defects first: approve, get the cap back, then replace, refund or repair.">Returns</PageTitle>
      <Returns focusId={id && /^\d+$/.test(id) ? Number(id) : null} />
    </>
  );
}
