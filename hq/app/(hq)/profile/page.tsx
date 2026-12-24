import { requireMember } from "@/lib/auth";
import { PageTitle } from "@/components/shell";
import { MyProfile } from "@/components/profile";

export const metadata = { title: "My profile · cap'S,hit HQ" };

export default async function ProfilePage() {
  await requireMember();
  return (
    <>
      <PageTitle sub="Your name, bio, phone and avatar. Only you can change these.">My profile</PageTitle>
      <MyProfile />
    </>
  );
}
