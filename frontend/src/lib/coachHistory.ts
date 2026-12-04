/**
 * Session-scoped coach history.
 *
 * The store used to keep a single `card` slot, so the previous verdict was overwritten on
 * every move and navigating back to an earlier move showed the *latest* card next to an
 * older board. Keeping one entry per node fixes both problems: you can flip up and down
 * through the game and still read (and continue) the conversation for each move.
 *
 * Deliberately session-only: node ids are `str(id(node))` on the backend, i.e. memory
 * addresses, so they cannot be used as keys across restarts anyway.
 */

/** Enough for a long game without letting a pathological session grow forever. */
export const COACH_HISTORY_LIMIT = 400;

export interface HistoryCard {
  nodeId: string | null;
  say: string;
  ask?: string;
  chat?: { role: string; text: string }[];
  streaming?: boolean;
  error?: string;
  /** Marker cards keep their message in `reason`, not in `say`. */
  severity?: string;
  pending?: boolean;
}

export type CoachHistory<T extends HistoryCard> = Record<string, T>;

/** A card is worth remembering once it carries something the user can read. */
export function shouldRemember(card: HistoryCard | null | undefined): boolean {
  if (!card) return false;
  if (card.streaming) return false;
  // A pending card is a "still thinking" placeholder: it will be replaced, so storing it
  // would only make navigation show a stale spinner.
  if (card.pending) return false;
  if (card.error && !card.say) return false;
  if (card.say || card.ask || (card.chat && card.chat.length > 0)) return true;
  // Settled marker cards ("亏损 2.4 目，未到开口阈值", the good-move badge) are real verdicts
  // whose text is derived from `reason` in the panel, so `say` is legitimately empty.
  return card.severity === "marker";
}

/**
 * Insert or replace the entry for this card's node, then trim to `limit` (oldest first).
 * Returns a new object so callers stay immutable.
 */
export function rememberEntry<T extends HistoryCard>(
  history: CoachHistory<T>,
  card: T | null | undefined,
  limit: number = COACH_HISTORY_LIMIT
): CoachHistory<T> {
  if (!card || !card.nodeId || !shouldRemember(card)) return history;
  const next = { ...history, [card.nodeId]: card };
  return trimHistory(next, limit);
}

/** Drop the oldest entries once the map grows past `limit`. Insertion order is preserved. */
export function trimHistory<T extends HistoryCard>(
  history: CoachHistory<T>,
  limit: number = COACH_HISTORY_LIMIT
): CoachHistory<T> {
  const keys = Object.keys(history);
  if (keys.length <= limit) return history;
  const keep = keys.slice(keys.length - limit);
  const next: CoachHistory<T> = {};
  for (const key of keep) next[key] = history[key];
  return next;
}

/** The card to show for a node: the saved one, or nothing at all. */
export function restoreCard<T extends HistoryCard>(
  history: CoachHistory<T>,
  nodeId: string | null | undefined
): T | null {
  if (!nodeId) return null;
  return history[nodeId] ?? null;
}
