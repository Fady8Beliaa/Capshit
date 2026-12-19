import { requireAdmin } from "@/lib/auth";
import { PageTitle } from "@/components/shell";
import { SettingsLists } from "@/components/settings";

export const metadata = { title: "Settings · cap'S,hit HQ" };

export default async function SettingsPage() {
  await requireAdmin();
  return (
    <>
      <PageTitle sub="Add, rename, recolor or archive. Archived labels stay on old entries but can't be picked anymore.">Settings</PageTitle>
      <SettingsLists />
    </>
  );
}
