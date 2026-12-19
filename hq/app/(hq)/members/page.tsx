import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TITLE_OPTIONS } from "@/lib/members";
import { PageTitle } from "@/components/shell";
import { AddMember, MemberRow } from "./ui";

export const metadata = { title: "Members · cap'S,hit HQ" };

export default async function MembersPage() {
  const me = await requireAdmin();
  const sb = await createClient();
  const { data: members } = await sb.from("profiles").select("id, username, display_name, role, titles, is_partner, active, must_change_password, created_at").order("active", { ascending: false }).order("role").order("display_name");
  return (
    <>
      <PageTitle sub="Admins see and do everything. Staff see the Cashier and a small dashboard. Members are deactivated, never deleted.">Members</PageTitle>
      <AddMember titles={TITLE_OPTIONS} />
      <div className="mt-5 space-y-3">
        {(members ?? []).map((m) => <MemberRow key={m.id} m={m} isMe={m.id === me.id} titles={TITLE_OPTIONS} />)}
      </div>
    </>
  );
}
