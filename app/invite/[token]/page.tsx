import { Suspense } from "react";
import { InviteApp } from "./invite-app";

async function InviteDetail({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  let decoded = token;
  try {
    decoded = decodeURIComponent(token);
  } catch {
    decoded = token;
  }
  return <InviteApp token={decoded} />;
}

export default function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="sl-shell">
          <p className="text-sm sl-muted">Laddar inbjudan…</p>
        </div>
      }
    >
      <InviteDetail params={params} />
    </Suspense>
  );
}
