/**
 * Retry policy for a move whose analysis had not converged.
 *
 * Kept as a pure function so it can be tested without a DOM: the bug this guards against is
 * an unbounded retry loop that left the coach spinner running forever.
 */

export const COACH_RETRY_BACKOFF_MS = [500, 1500, 3500, 7000] as const;

/** Returns the delay for the next attempt, or null when we should settle. */
export function nextRetryDelay(attempt: number): number | null {
  if (attempt < 1) return COACH_RETRY_BACKOFF_MS[0];
  if (attempt > COACH_RETRY_BACKOFF_MS.length) return null;
  return COACH_RETRY_BACKOFF_MS[attempt - 1];
}

/** Whether another evaluation will be scheduled after this many attempts. */
export function willRetry(attempt: number): boolean {
  return nextRetryDelay(attempt) !== null;
}
