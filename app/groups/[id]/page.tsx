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
        <p className="mx-auto max-w-3xl px-4 py-8 text-sm text-zinc-600 dark:text-zinc-400">
          Laddar grupp…
        </p>
      }
    >
      <GroupDetail params={params} />
    </Suspense>
  );
}
