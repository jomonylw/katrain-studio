/** Profile / growth archive / problems / battle report types and helpers (P5 memory layer). */

export interface ProfileDimension {
  key: string;
  label: string;
  value: number;
  count: number;
}

export interface ProfileSuggestion {
  tag: string;
  count: number;
  text: string;
  evidence: { game_id?: string; move_number?: number; points_lost?: number; played?: string; best?: string }[];
}

export interface ProfileTrendPoint {
  game_id: string;
  moves: number;
  mean_loss: number;
  max_loss: number;
}

export interface GrowthSummary {
  total_games: number;
  wins: number;
  losses: number;
  win_rate: number | null;
  analyzed_games: number;
  reviewed_games: number;
  action_rules_count: number;
  overall_mean_loss: number;
  recent_mean_loss: number | null;
  prev_mean_loss: number | null;
  mean_loss_delta: number | null;
  recent_blunders: number | null;
  prev_blunders: number | null;
  blunders_delta: number | null;
}

export interface GrowthCurvePoint {
  game_id: string;
  updated_at: number | null;
  board_size: number;
  human_color: "B" | "W" | null;
  ai_rank: string | null;
  result: string | null;
  outcome: "win" | "loss" | "unknown";
  move_count: number;
  mean_loss: number;
  ma_loss: number;
  blunder_count: number;
  ma_blunders: number;
}

export interface ActionRuleEntry {
  game_id: string;
  updated_at: number | null;
  board_size: number;
  rule: string;
}

export interface GrowthGameRow {
  game_id: string;
  updated_at: number | null;
  board_size: number;
  human_color: "B" | "W" | null;
  ai_rank: string | null;
  result: string | null;
  outcome: "win" | "loss" | "unknown";
  move_count: number;
  mean_loss: number | null;
  blunder_count: number;
  review_status: string;
  action_rule: string | null;
  feel?: {
    best_count: number;
    brilliant_count: number;
    divine_count: number;
    max_streak: number;
  } | null;
}

export interface GrowthMilestone {
  board_size: number;
  games_on_size: number;
  current_rank: string | null;
  current_kyu?: number | null;
  next_kyu?: number | null;
  next_board_size?: number | null;
  recent_wins: number;
  wins_target: number;
  recent_3_loss: number | null;
  loss_target: number;
  ready: boolean;
  next_goal: "rank_up" | "try_13" | "try_19";
  progress_pct: number;
}

export interface CoachProfile {
  has_data: boolean;
  board_size_filter?: number | null;
  available_board_sizes?: number[];
  games: number;
  events: number;
  radar: ProfileDimension[];
  tags: Record<string, number>;
  trend: ProfileTrendPoint[];
  suggestions: ProfileSuggestion[];
  mean_loss: number;
  updated: number | null;
  summary?: GrowthSummary;
  curve?: GrowthCurvePoint[];
  milestone?: GrowthMilestone | null;
  action_rules?: ActionRuleEntry[];
  history_games?: GrowthGameRow[];
}

export interface CoachProblem {
  id: string;
  game_id: string;
  move_number: number;
  player: "B" | "W";
  points_lost: number;
  difficulty: "easy" | "medium" | "hard";
  region: [number, number, number, number] | null;
  best: string | null;
  played: string | null;
  pv?: string[];
  alternatives?: string[];
  stones: { x: number; y: number; player: "B" | "W" }[];
  board_size: [number, number];
  komi: number;
  ease: number;
  interval: number;
  due: number;
  reviews: number;
  last_result: number | null;
}

export interface BattleReport {
  player: "B" | "W";
  moves: number;
  mean_loss: number;
  total_loss: number;
  worst: { move_number?: number; points_lost: number; played?: string; best?: string } | null;
  top_tag: string | null;
  headline: string;
}

export const EMPTY_PROFILE: CoachProfile = {
  has_data: false,
  board_size_filter: null,
  available_board_sizes: [],
  games: 0,
  events: 0,
  radar: [],
  tags: {},
  trend: [],
  suggestions: [],
  mean_loss: 0,
  updated: null,
  curve: [],
  action_rules: [],
  history_games: [],
};
