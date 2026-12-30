"use client";

import { useRef, useState } from "react";
import { swedishError } from "@/lib/errors";
import { loadLinkScore } from "@/lib/feed-data";
import { setOwnVote } from "@/lib/links";
import {
  asVoteValue,
  scoreAfterVoteSave,
  voteClickUpdate,
  type VoteValue,
} from "@/lib/vote";

export function VoteButtons({
  linkId,
  score,
  ownVote,
  signedIn,
  onNeedSignIn,
  onScore,
  onOwnVote,
}: {
  linkId: string;
  score: number;
  ownVote: VoteValue;
  signedIn: boolean;
  onNeedSignIn: (message: string) => void;
  onScore: (score: number) => void;
  onOwnVote: (value: VoteValue) => void;
}) {
  const [votePending, setVotePending] = useState(false);
  const voteLock = useRef(false);
  const [message, setMessage] = useState<string | null>(null);

  async function onVote(clicked: 1 | -1) {
    if (!signedIn) {
      onNeedSignIn("Logga in för att rösta.");
      return;
    }
    if (voteLock.current) {
      return;
    }
    voteLock.current = true;
    setVotePending(true);
    setMessage(null);

    const previousVote = asVoteValue(ownVote);
    const previousScore = score;
    const next = voteClickUpdate(previousScore, previousVote, clicked);
    onOwnVote(next.ownVote);
    onScore(next.score);

    try {
      await setOwnVote(linkId, next.ownVote);
    } catch (error) {
      onOwnVote(previousVote);
      onScore(previousScore);
      setMessage(swedishError(error, "Rösten kunde inte sparas."));
      voteLock.current = false;
      setVotePending(false);
      return;
    }

    try {
      const freshScore = await loadLinkScore(linkId);
      onScore(scoreAfterVoteSave(next.score, freshScore));
    } catch {
      // The vote is already saved. Keep the optimistic score if refresh fails.
    } finally {
      voteLock.current = false;
      setVotePending(false);
    }
  }

  return (
    <div className="flex items-center gap-2 sm:w-20 sm:flex-col sm:items-center">
      <button
        type="button"
        aria-pressed={ownVote === 1}
        aria-label="Rösta upp"
        disabled={votePending}
        onClick={() => void onVote(1)}
        className={`min-h-10 rounded-md border px-3 py-2 text-sm disabled:opacity-60 ${
          ownVote === 1
            ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
            : "border-zinc-300 dark:border-zinc-700"
        }`}
      >
        Upp
      </button>
      <span className="min-w-8 text-center text-sm font-medium" aria-live="polite">
        {score}
      </span>
      <button
        type="button"
        aria-pressed={ownVote === -1}
        aria-label="Rösta ned"
        disabled={votePending}
        onClick={() => void onVote(-1)}
        className={`min-h-10 rounded-md border px-3 py-2 text-sm disabled:opacity-60 ${
          ownVote === -1
            ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
            : "border-zinc-300 dark:border-zinc-700"
        }`}
      >
        Ned
      </button>
      {ownVote !== 0 ? (
        <span className="text-xs text-zinc-600 dark:text-zinc-400">
          {ownVote === 1 ? "Din röst: upp" : "Din röst: ned"}
        </span>
      ) : null}
      {message ? (
        <p className="text-sm text-red-700 dark:text-red-400">{message}</p>
      ) : null}
    </div>
  );
}
