/**
 * Player / game-type identifiers.
 *
 * These MUST match `katrain/core/constants.py` byte for byte:
 *
 *   PLAYER_HUMAN, PLAYER_AI = "player:human", "player:ai"
 *   PLAYING_NORMAL, PLAYING_TEACHING = "game:normal", "game:teach"
 *
 * They used to be written as inline string literals, and one of them was misspelled as
 * "game:teaching" — the backend silently stored it, `Player.being_taught` returned False
 * forever, and the "Teaching" button did nothing at all. `tests/test_player_type_parity.py`
 * now fails if these drift from the Python constants.
 */

export const PLAYER_HUMAN = "player:human";
export const PLAYER_AI = "player:ai";

/** Ordinary human game: bad moves are kept. */
export const PLAYING_NORMAL = "game:normal";
/** Teaching game: moves that lose too many points are taken back so you can retry. */
export const PLAYING_TEACHING = "game:teach";

export type PlayerRole = "human" | "ai";
export type PlayerKind = PlayerRole | "teaching";

/** Map the UI role onto the (player_type, player_subtype) pair the backend expects. */
export function playerPayload(kind: PlayerKind, aiSubtype = "ai:default"): {
  player_type: string;
  player_subtype: string;
} {
  if (kind === "ai") return { player_type: PLAYER_AI, player_subtype: aiSubtype };
  return {
    player_type: PLAYER_HUMAN,
    player_subtype: kind === "teaching" ? PLAYING_TEACHING : PLAYING_NORMAL,
  };
}

/** Inverse of `playerPayload`, used to preselect the right button from live state. */
export function playerKind(isAi: boolean, isTeaching: boolean): PlayerKind {
  if (isAi) return "ai";
  return isTeaching ? "teaching" : "human";
}
