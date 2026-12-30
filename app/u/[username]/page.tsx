import { Suspense } from "react";
import { ProfileApp } from "./profile-app";

async function Profile({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  let decoded = username;
  try {
    decoded = decodeURIComponent(username);
  } catch {
    decoded = username;
  }
  return <ProfileApp username={decoded} />;
}

export default function ProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  return (
    <Suspense
      fallback={
        <p className="mx-auto max-w-3xl px-4 py-8 text-sm text-zinc-600 dark:text-zinc-400">
          Laddar profil…
        </p>
      }
    >
      <Profile params={params} />
    </Suspense>
  );
}
