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
        <div className="sl-shell">
          <p className="text-sm sl-muted">Laddar länk…</p>
        </div>
      }
    >
      <LinkDetail params={params} />
    </Suspense>
  );
}
