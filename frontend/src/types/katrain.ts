export type StoneColor = "B" | "W";
export type PlayMode = "play" | "analyze";
export type AppTheme = "obsidian" | "hinoki";
export type BoardThemeId = "kaya" | "walnut" | "bamboo" | "slate";

export interface Stone {
  x: number;
  y: number;
  player: StoneColor;
}

export interface MoveInfo {
  coords: [number, number] | null;
  player: StoneColor;
  gtp: string;
  is_pass: boolean;
}

export interface AiCoachHoldSnapshot {
  active: boolean;
  enabled: boolean;
  node_id: string | null;
  player: StoneColor | null;
}

export interface PlayerInfo {
  player: StoneColor;
  player_type: "player:human" | "player:ai";
  player_subtype: string;
  name: string;
  sgf_rank: string | null;
  calculated_rank: number | null;
  ai_strength: number | null;
  strength_label: string | null;
  rank_label: string | null;
  periods_used: number;
  is_ai: boolean;
  is_human: boolean;
  being_taught: boolean;
}

export interface ChildPreview {
  id: string;
  move: MoveInfo | null;
  auto_undo: boolean | null;
}

export interface GameStateSnapshot {
  has_game: boolean;
  game_id?: string;
  board_size: [number, number];
  komi: number;
  rules: string;
  sgf_filename: string | null;
  end_result: string | null;
  mode: PlayMode;
  contributing: boolean;
  pondering: boolean;
  insert_mode: boolean;
  game_paused?: boolean;
  insert_after_id: string | null;
  mistakes?: {
    total: number;
    current: number | null;
    has_prev: boolean;
    has_next: boolean;
    threshold: number;
  } | null;
  region_of_interest: [number, number, number, number] | null;
  current_node_id: string;
  parent_node_id: string | null;
  move_number: number;
  next_player: StoneColor;
  last_player: StoneColor;
  stones: Stone[];
  move_numbers: Record<string, number>;
  last_move: MoveInfo | null;
  last_moves: MoveInfo[];
  prisoners: Record<StoneColor, number>;
  players: Record<StoneColor, PlayerInfo>;
  note: string;
  info_text: string;
  info_basic: string;
  children: ChildPreview[];
  eval_thresholds: number[];
  ai_coach_hold?: AiCoachHoldSnapshot;
}

export interface CandidateMove {
  move: string;
  coords: [number, number] | null;
  order: number;
  winrate: number;
  scoreLead: number;
  pointsLost: number;
  winrateLost: number;
  visits: number;
  prior?: number;
  scoreStdev?: number | null;
  pv: string[];
}

export interface StoneEval {
  x: number;
  y: number;
  player: StoneColor;
  move_number: number;
  points_lost: number;
  eval_class: number;
}

export interface ChildEval {
  id: string;
  x: number;
  y: number;
  player: StoneColor;
  points_lost: number | null;
  eval_class: number | null;
}

export interface AnalysisUpdate {
  has_game: boolean;
  node_id: string;
  analysis_exists: boolean;
  analysis_complete: boolean;
  root_visits: number;
  winrate: number | null;
  score: number | null;
  points_lost: number | null;
  player: StoneColor;
  next_player: StoneColor;
  candidate_moves: CandidateMove[];
  stone_evals: StoneEval[];
  child_evals: ChildEval[];
  ownership: number[] | null;
  policy: number[] | null;
}

export interface MoveTreeNode {
  id: string;
  parent_id: string | null;
  children_ids: string[];
  move: MoveInfo | null;
  depth: number;
  is_main_branch: boolean;
  is_active_path: boolean;
  analysis_exists: boolean;
  points_lost: number | null;
  eval_class: number | null;
  auto_undo: boolean | null;
  has_note: boolean;
}

export interface MoveTreeData {
  root_id: string | null;
  current_node_id: string | null;
  insert_node_id: string | null;
  nodes: MoveTreeNode[];
}

export interface GraphPoint {
  index: number;
  node_id: string;
  move_number: number;
  player: StoneColor;
  score: number | null;
  winrate: number | null;
  points_lost: number | null;
  eval_class: number | null;
}

export interface GraphData {
  points: GraphPoint[];
  current_index: number;
  eval_thresholds?: number[];
}

export interface EngineStatusData {
  status: "ready" | "starting" | "busy" | "pondering" | "down";
  queries_remaining: number;
  pondering: boolean;
  contributing?: boolean;
  human_model_loaded?: boolean;
}

export interface TimerState {
  main_time_remaining: number;
  byo_time_remaining: number;
  periods_remaining: number;
  in_byo_yomi: boolean;
  paused: boolean;
  ai_turn: boolean;
}

export interface GameReportMistake {
  node_id: string;
  move_number: number;
  player: StoneColor;
  move: string;
  best_move: string | null;
  points_lost: number;
  eval_class: number;
}

export interface GameReportData {
  thresholds: number[];
  sum_stats: Record<
    StoneColor,
    {
      accuracy?: number;
      complexity?: number;
      mean_ptloss?: number;
      weighted_ptloss?: number;
      ai_top_move?: number;
      ai_top5_move?: number;
    }
  >;
  histogram: Record<StoneColor, number>[];
  total_moves: Record<StoneColor, number>;
  mistakes: GameReportMistake[];
  players: Record<StoneColor, PlayerInfo>;
}

export interface OverlaysState {
  showChildren: boolean;
  eval: boolean;
  hints: boolean;
  policy: boolean;
  ownership: boolean;
  liberties: boolean;
}

export type KaTrainConfig = Record<string, Record<string, unknown>>;
