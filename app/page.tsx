import { AuthPanel } from "./auth-panel";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center gap-6 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">ShareLinks</h1>
      <p className="text-lg leading-8 text-zinc-600 dark:text-zinc-400">
        A community for sharing, tagging, and voting on links. Sign in with a
        magic link to test authentication.
      </p>
      <AuthPanel />
    </main>
  );
}
