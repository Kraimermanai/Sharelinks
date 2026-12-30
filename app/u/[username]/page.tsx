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
        <div className="sl-shell">
          <p className="text-sm sl-muted">Laddar profil…</p>
        </div>
      }
    >
      <Profile params={params} />
    </Suspense>
  );
}
