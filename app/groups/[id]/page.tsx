import { Suspense } from "react";
import { GroupApp } from "./group-app";

async function GroupDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <GroupApp groupId={id} />;
}

export default function GroupPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="sl-shell">
          <p className="text-sm sl-muted">Laddar grupp…</p>
        </div>
      }
    >
      <GroupDetail params={params} />
    </Suspense>
  );
}
