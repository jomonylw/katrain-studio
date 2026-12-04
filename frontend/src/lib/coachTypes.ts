/** Shared types for the coach pipeline (evidence comes from the Python backend). */

export type CoachTone = "neutral" | "blunder" | "threat" | "opportunity" | "praise";

/** How much we can trust the search (mirrors `coach_rules.certainty_state`). */
export type CertaintyState = "ok" | "insufficient-visits" | "noisy";

export interface EvidenceMoment {
  move_number: number;
  player: "B" | "W";
  /** Who played the last move, relative to the student. */
  by: "student" | "opponent" | "unknown";
  is_student_move: boolean;
  played: string | null;
  stage: string;
  severity: "silent" | "marker" | "speak";
  tone: CoachTone;
  /** True while the engine is still searching: the UI may keep a spinner and retry. */
  retryable: boolean;
  reason: string;
  points_lost: number | null;
  points_gained: number | null;
  /** Signed, student's point of view, in percentage points. */
  winrate_delta: number | null;
  winrate: [number | null, number | null];
  score: [number | null, number | null];
  certainty: {
    visits: number;
    st_wr_error: number | null;
    score_stdev: number | null;
    min_visits?: number;
    st_wr_error_max?: number;
    state?: CertaintyState;
  };
}

export interface EvidenceTactics {
  played?: {
    move: string | null;
    player: "B" | "W";
    /** Stable English id (hane, connect, ...). */
    shape: string;
    /** Localised name the model is allowed to use verbatim. */
    shape_text: string;
    /** Plain-language explanation for beginners. */
    shape_gloss: string;
    shape_stones?: [number, number][];
    merges: number;
    liberties_before: number | null;
    liberties_after: number | null;
    captures: number;
    capture_points: string[];
    region: "corner" | "side" | "center";
    region_text: string;
    distance_to_prev: number | null;
  };
  weak_groups?: { color: "B" | "W"; coords: string[]; liberties: number; size: number }[];
  /** True when the played group sits on settled territory (an approximation, not life/death). */
  settled?: boolean | null;
  recommended?: {
    move: string;
    shape: string;
    shape_text: string;
    shape_gloss: string;
    shape_stones?: [number, number][];
    liberties_after: number | null;
    captures: number;
    puts_in_atari: string[];
    splits_groups: number;
  } | null;
  continuation?: {
    move: string;
    shape: string;
    shape_text: string;
    shape_gloss: string;
    shape_stones?: [number, number][];
    liberties_after: number | null;
    captures: number;
    puts_in_atari: string[];
    splits_groups: number;
  } | null;
}

export interface MoveTactics {
  ok?: boolean;
  move: string;
  node_id?: string | null;
  legal?: boolean;
  shape: string;
  shape_text: string;
  shape_gloss: string;
  region_text: string;
  liberties_after: number | null;
  captures: number;
  is_best?: boolean;
  candidate?: {
    points_lost: number | null;
    winrate: number | null;
    score_lead: number | null;
    visits: number;
    pv: string[];
  } | null;
  error?: string;
}

export interface PlayedMoveExplanation {
  ok?: boolean;
  node_id: string;
  parent_id?: string | null;
  move: string;
  player: "B" | "W";
  move_number: number;
  shape: string;
  shape_text: string;
  shape_gloss: string;
  region_text: string;
  liberties_before: number | null;
  liberties_after: number | null;
  captures: number;
  points_lost: number | null;
  is_engine_best: boolean;
  best_move_before: string | null;
  best_line_before: string[];
  line: string[];
  candidate?: {
    points_lost: number | null;
    winrate: number | null;
    score_lead: number | null;
    visits: number;
  } | null;
  error?: string;
}

export interface UnsettledGroup {
  color: "B" | "W";
  anchor: string;
  size: number;
  region_text: string;
  area?: string;
  quadrant?: string;
  stdev: number;
  stones?: [number, number][];
}

export interface EvidencePack {
  schema: string;
  lang: string;
  student: { color: "B" | "W" | null; rank: string | null; weakness_tags: string[] };
  moment: EvidenceMoment;
  best: { move: string; score_lead: number | null; score_stdev?: number | null; winrate: number | null; visits: number; pv: string[] } | null;
  /** Best reply for `next_player` AFTER `moment.played` (used by continuation/threat scenes). */
  continuation?: { move: string; score_lead: number | null; score_stdev?: number | null; winrate: number | null; visits: number; pv: string[] } | null;
  alternatives: { move: string; points_lost: number | null; score_stdev?: number | null; pv_head: string[] }[];
  consequences: {
    groups_in_atari: { player: "B" | "W"; coords: string[]; size: number; liberties: number }[];
    student_in_atari: { player: "B" | "W"; coords: string[]; size: number; liberties: number }[];
    opponent_in_atari: { player: "B" | "W"; coords: string[]; size: number; liberties: number }[];
    territory_delta: { region: string; black: number; white: number } | null;
    territory_shift?: { regions: { region_text: string; area?: string; quadrant?: string; delta: number }[] } | null;
    territory_vs_best_shift?: { regions: { region_text: string; area?: string; quadrant?: string; delta: number }[] } | null;
    territory_student: number | null;
    played_group_liberties: number | null;
    unsettled_groups?: UnsettledGroup[];
    human_intuition?: {
      played_prob: number;
      best_prob: number | null;
      tag: "common_human_mistake" | "hard_to_find_best" | null;
    } | null;
    intent?: {
      id: "save_or_capture" | "life_and_weak_groups" | "connect_or_cut" | "territory";
      stones?: [number, number][];
    } | null;
  };
  /** Per-intersection ownership arrays (for board heatmap comparison only, stripped before LLM). */
  ownership_delta?: number[] | null;
  ownership_before?: number[] | null;
  ownership_after?: number[] | null;
  ownership_best?: number[] | null;
  ownership_vs_best?: number[] | null;
  context: {
    policy_entropy: number | null;
    played_is_best: boolean;
    thresholds: { speak: number; marker: number };
  };
  /** Code-computed tactical labels: the only source of "what happened on the board". */
  tactics?: EvidenceTactics | null;
  /** Facts about an already-played move, for "why was this move played" explanations. */
  moveExplanation?: PlayedMoveExplanation | null;
  allowed: { coords: string[]; numbers: number[] };
  constraints: { max_chars: number; max_sentences?: number; one_concept: boolean; ask_if_unsure: boolean; cite_coords: boolean };
  error?: string;
}

export interface VirtualLineResult {
  ok?: boolean;
  move?: string;
  player?: "B" | "W";
  refutation_pv?: string[];
  reply?: string | null;
  winrate_to_move?: number | null;
  score_after?: number | null;
  visits?: number;
  error?: string;
  detail?: string;
}