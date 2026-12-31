"use client";

import { LOGIN_BOX_ID, shouldShowStartLogin } from "@/lib/nav";
import { AuthPanel } from "./auth-panel";
import type { SessionState } from "./use-session";

export function StartLogin({ session }: { session: SessionState }) {
  if (!shouldShowStartLogin(session.status)) {
    return null;
  }

  return (
    <section
      id={LOGIN_BOX_ID}
      className="sl-card flex flex-col gap-3 p-4"
      aria-labelledby="logga-in-rubrik"
    >
      <h2 id="logga-in-rubrik" className="text-lg font-medium">
        Logga in
      </h2>
      <AuthPanel session={session} />
    </section>
  );
}
