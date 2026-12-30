export type VoteValue = -1 | 0 | 1;

export function nextVoteValue(current: VoteValue, clicked: 1 | -1): VoteValue {
  return current === clicked ? 0 : clicked;
}

export function applyVoteToScore(
  score: number,
  previous: VoteValue,
  next: VoteValue,
): number {
  return score - previous + next;
}

export function asVoteValue(value: unknown): VoteValue {
  if (value === 1 || value === -1) {
    return value;
  }
  return 0;
}

export function scoreAfterVoteSave(
  optimisticScore: number,
  refreshedScore: number | null,
): number {
  return refreshedScore ?? optimisticScore;
}

export function voteClickUpdate(
  score: number,
  ownVote: VoteValue,
  clicked: 1 | -1,
): { ownVote: VoteValue; score: number } {
  const previous = asVoteValue(ownVote);
  const next = nextVoteValue(previous, clicked);
  return {
    ownVote: next,
    score: applyVoteToScore(score, previous, next),
  };
}
