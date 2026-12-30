import { Suspense } from "react";
import { ShareLinksApp } from "./sharelinks-app";
import { FeedSkeleton } from "./status-views";

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="sl-shell">
          <FeedSkeleton />
        </div>
      }
    >
      <ShareLinksApp />
    </Suspense>
  );
}
