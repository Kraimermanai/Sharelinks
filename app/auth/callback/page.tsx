import { Suspense } from "react";
import { AuthCallbackClient } from "./callback-client";

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-6 py-16">
          <p>Finishing sign-in…</p>
        </main>
      }
    >
      <AuthCallbackClient />
    </Suspense>
  );
}
