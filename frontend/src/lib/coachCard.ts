/**
 * Card lifecycle rules.
 *
 * A pending card ("still thinking") must be cleared when the move resolves to silence, or
 * its spinner keeps running forever. Reported bug: playing the engine's own move ended in a
 * silent verdict, which left the pending card on screen permanently.
 */

export interface CardLike {
  pending?: boolean;
  nodeId: string | null;
}

/** Should a resolved verdict clear the card that is currently on screen? */
export function shouldClearCard(severity: string, card: CardLike | null, nodeId: string | null): boolean {
  if (!card) return false;
  // Only a still-pending card for the same move is stale: an answered card must stay.
  return severity === "silent" && Boolean(card.pending) && card.nodeId === nodeId;
}
