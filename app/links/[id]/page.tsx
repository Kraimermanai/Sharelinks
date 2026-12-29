import { Suspense } from "react";
import { LinkDetailApp } from "./link-detail-app";

async function LinkDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <LinkDetailApp linkId={id} />;
}

export default function LinkDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <p className="mx-auto max-w-3xl px-4 py-8 text-sm text-zinc-600 dark:text-zinc-400">
          Laddar länk…
        </p>
      }
    >
      <LinkDetail params={params} />
    </Suspense>
  );
}
