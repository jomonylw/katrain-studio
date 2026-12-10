import { create } from "zustand";

import { chatCompletion, type ChatMessage, type LlmConfig } from "@/api/llmClient";
import { buildCoachMessages, type CoachScene, type CoachSubject, type StudentLevel } from "@/lib/coachPrompt";
import { langCharMultiplier, sentenceLimit, verbosityLimit } from "@/lib/coachPersonas";
import { judgeGuess, hintFor, socraticText } from "@/lib/coachSocratic";
import { shouldClearCard } from "@/lib/coachCard";
import { rememberEntry, restoreCard, type CoachHistory } from "@/lib/coachHistory";
import { nextRetryDelay } from "@/lib/coachRetry";
import { executeTool, runWithTools, toolSpecsForLlm, type CoachActivity, type ProposedJump } from "@/lib/coachTools";
import type { CoachTone, EvidencePack, MoveTactics, PlayedMoveExplanation, VirtualLineResult } from "@/lib/coachTypes";
import { offlineLine, validateCoachReply, type CoachReply } from "@/lib/coachValidate";
import { speak, stopSpeaking } from "@/lib/speech";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";
import type { StoneColor } from "@/types/katrain";

export interface CoachFollowUp {
  id: string;
  text: string;
  at: number;
  refs: string[];
  violations: string[];
  fallback: boolean;
}

export interface ChatTurn {
  role: "user" | "coach";
  text: string;
}

export interface CoachCard {
  id: string;
  nodeId: string | null;
  moveNumber: number;
  player: "B" | "W";
  severity: "marker" | "speak";
  tone: CoachTone;
  reason: string;
  pointsLost: number | null;
  winrate: [number | null, number | null];
  score: [number | null, number | null];
  bestMove: string | null;
  pv: string[];
  /** Explicit colour of pv[0] when known, preventing heuristic black/white inversion on the board. */
  pvStartPlayer?: "B" | "W";
  evidence: EvidencePack | null;
  say: string;
  ask?: string;
  refs: string[];
  violations: string[];
  streaming: boolean;
  /** True only while another evaluation is scheduled: drives the spinner. */
  pending?: boolean;
  /** True when the last displayed line came from the offline template. */
  fallback?: boolean;
  error?: string;
  toolTrace?: string[];
  proposedJumps?: ProposedJump[];
  question?: string;
  chat?: ChatTurn[];
  /** User-requested explanations of what the next player will do; appended, never overwritten. */
  followUps?: CoachFollowUp[];
  followUpLoading?: boolean;
  followUpError?: string | null;
}

export type SocraticPhase = "ask" | "judge" | "hint" | "reveal" | "rewind";

/** Sidebar tab ids — the coach jumps to "coach" whenever it has something to show. */
export type CoachTab = "coach" | "candidates" | "report" | "info" | "notes";

export interface SocraticState {
  phase: SocraticPhase;
  nodeId: string | null;
  evidence: EvidencePack;
  guess: string | null;
  verdict: "exact" | "close" | "miss" | null;
  hintsUsed: number;
}

export interface AskMenuState {
  coords: [number, number];
  gtp: string;
  x: number;
  y: number;
}

export type InterviewReasonId =
  | "attack"
  | "defend"
  | "big_place"
  | "follow_opponent"
  | "unsure"
  | "custom"
  | "missed_tactics"
  | "direction"
  | "defensive"
  | "no_better_idea";

export type InterviewSideFilter = "student" | "B" | "W" | "both";

export type InterviewItemPhase = "diagnose" | "retry" | "explained";

export const INTERVIEW_REASONS: { id: InterviewReasonId; label: string; hint: string; promptDesc: string }[] = [
  {
    id: "attack",
    label: "想吃掉对方 / 进攻",
    hint: "想把对手切断、包住或吃掉",
    promptDesc: "当时想进攻、切断或吃掉对方的棋",
  },
  {
    id: "defend",
    label: "想保护自己 / 围地",
    hint: "怕自己被吃、被断，或想把这块地围稳",
    promptDesc: "当时担心自己被吃/被断，或想把这块地保护稳妥",
  },
  {
    id: "big_place",
    label: "觉得这里很大 / 先抢一步",
    hint: "想占一个看起来很大、很舒服的地方",
    promptDesc: "当时觉得这个方向很大，想先抢一步",
  },
  {
    id: "follow_opponent",
    label: "跟着对手顺手应的",
    hint: "对手下这儿，我下意识跟着挡/走了，没太细想",
    promptDesc: "对手刚下在这一带，就顺手跟着应了一手，没有细算或考虑脱先",
  },
  {
    id: "unsure",
    label: "说不清 / 忘了，直接看拆解",
    hint: "不纠结原因，直接让老师从头讲",
    promptDesc: "当时说不清具体想法，希望老师用初学者能听懂的大白话直接拆解",
  },
];

export interface RawInterviewMistake {
  nodeId: string;
  parentNodeId: string | null;
  moveNumber: number;
  player: "B" | "W";
  played: string | null;
  best: string | null;
  pointsLost: number;
}

export interface InterviewItem extends RawInterviewMistake {
  phase: InterviewItemPhase;
  reason: InterviewReasonId | null;
  note: string;
  guess: string | null;
  guessVerdict: "exact" | "close" | "miss" | null;
  evidence: EvidencePack | null;
  explanation: string | null;
  pv: string[];
  loading: boolean;
  saveToProblems: boolean;
  savedProblem: boolean;
}

export interface InterviewHighlightMove {
  nodeId: string;
  moveNumber: number;
  player: "B" | "W";
  move: string;
  pointsLost: number;
}

export interface InterviewState {
  sideFilter: InterviewSideFilter;
  allMistakes: RawInterviewMistake[];
  items: InterviewItem[];
  highlightMove?: InterviewHighlightMove | null;
  currentIndex: number;
  viewingBefore: boolean;
  prevHintsOverlay: boolean;
  scanning: boolean;
  scanStartedAt: number | null;
  scanCompleted: boolean;
  summary: string | null;
  summaryBrightSpot?: string | null;
  summaryRootCause?: string | null;
  actionRule: string | null;
  recommendedIntent?: "save_or_capture" | "connect_or_cut" | "life_and_weak_groups" | "territory" | null;
  summaryLoading: boolean;
  savingProblems: boolean;
  savedCount: number;
}

function resolveInterviewStudentColor(gs: { players: Record<"B" | "W", { is_human: boolean; is_ai: boolean }> }): "B" | "W" | null {
  const configured = coachStudentColor();
  if (configured === "B" || configured === "W") return configured;
  const bHuman = gs.players.B?.is_human;
  const wHuman = gs.players.W?.is_human;
  if (bHuman && !wHuman) return "B";
  if (wHuman && !bHuman) return "W";
  return null;
}

function pickTurningPoints(
  allMistakes: RawInterviewMistake[],
  sideFilter: InterviewSideFilter,
  studentColor: "B" | "W" | null,
  limit = 4
): InterviewItem[] {
  const targetColor: "B" | "W" | null =
    sideFilter === "B" || sideFilter === "W" ? sideFilter : sideFilter === "student" ? studentColor : null;
  const filtered = targetColor ? allMistakes.filter((m) => m.player === targetColor) : allMistakes;
  const sortedByLoss = filtered.slice().sort((a, b) => b.pointsLost - a.pointsLost);
  const picked: RawInterviewMistake[] = [];
  for (const m of sortedByLoss) {
    if (picked.length >= limit) break;
    // Skip clustered mistakes within 3 moves of an already-selected turning point
    if (picked.some((p) => Math.abs(p.moveNumber - m.moveNumber) <= 3)) continue;
    picked.push(m);
  }
  // Present in chronological order so the review walks naturally from opening to endgame.
  picked.sort((a, b) => a.moveNumber - b.moveNumber);
  return picked.map((m) => ({
    ...m,
    phase: "diagnose",
    reason: null,
    note: "",
    guess: null,
    guessVerdict: null,
    evidence: null,
    explanation: null,
    pv: [],
    loading: false,
    saveToProblems: m.pointsLost >= 5,
    savedProblem: false,
  }));
}

export interface BoardPvOverride {
  nodeId: string | null;
  pv: string[];
  startPlayer: "B" | "W";
  kind: "best" | "continuation";
  label: string;
}

export interface DemoStep {
  index: number;
  move: string;
  player: "B" | "W";
}

export interface DemoState {
  nodeId: string | null;
  /** If the board temporarily stepped back (e.g. to parent before a blunder), restore here on stop. */
  returnNodeId?: string | null;
  move: string;
  steps: DemoStep[];
  index: number;
  playing: boolean;
  winrate: number | null;
  score: number | null;
}

export type CoachHoldPhase = "idle" | "generating" | "waiting_user";

export interface CoachHoldState {
  active: boolean;
  nodeId: string | null;
  player: StoneColor | null;
  phase: CoachHoldPhase;
  releasing: boolean;
}

interface CoachState {
  card: CoachCard | null;
  /** Card kept on screen after the AI replies so the student can finish reading it. */
  pinnedCard: CoachCard | null;
  /** Backend-coordinated pause between a coach verdict and the AI's automatic reply. */
  coachHold: CoachHoldState;
  /**
   * One saved card per node: flipping through the game shows what the coach said about each
   * move instead of whatever the newest verdict happens to be.
   */
  history: CoachHistory<CoachCard>;
  queue: CoachCard[];
  busy: boolean;
  /** How many moves the coach still has to judge (a fast opponent makes it lag behind). */
  pendingMoves: number;
  spoken: number;
  /** How many praise lines have been spoken this game (separate budget from `spoken`). */
  praiseSpoken: number;
  muted: boolean;
  tokensUsed: number;
  seenNodes: Record<string, number>;
  /** How many times a not-yet-converged node has been re-evaluated. */
  attempts: Record<string, number>;
  /** Last evaluation verdict, shown even when the coach chose to stay silent. */
  lastVerdict: {
    moveNumber: number;
    pointsLost: number | null;
    reason: string;
    severity: string;
    at: number;
  } | null;
  lastTriggerNode: string | null;
  lastThreatMove: number;
  abort: AbortController | null;
  /** Concise live status of what the coach is currently doing (e.g. calling a tool or synthesizing). */
  activity: CoachActivity | null;
  /** Which sidebar tab is showing; the coach forces it to "coach" when it answers. */
  tab: CoachTab;

  guessMode: boolean;
  socratic: SocraticState | null;
  /**
   * Per-node Socratic state so flipping back to an earlier move neither borrows another
   * move's "Show answer" button nor loses whether you already revealed the answer.
   */
  socraticByNode: Record<string, SocraticState>;
  askMenu: AskMenuState | null;
  demo: DemoState | null;
  /** Optional board PV overlay (e.g. toggling opponent's continuation line on the board). */
  boardPvOverride: BoardPvOverride | null;
  /** Optional territory loss/gain heatmap overlay driven by ownership before/after/delta/best/vs_best. */
  lossHeatmap: {
    nodeId: string | null;
    mode: "delta" | "before" | "after" | "best" | "vs_best";
    delta: number[];
    before?: number[] | null;
    after?: number[] | null;
    best?: number[] | null;
    vsBest?: number[] | null;
    focusRegion?: { area: string; quadrant: string } | null;
    pinned: boolean;
  } | null;
  /** Optional unsettled/weak group stone highlight driven by hovering the coach unsettled-group chip. */
  unsettledHighlight: {
    nodeId: string | null;
    stones: [number, number][];
    isStudent: boolean;
  } | null;
  /** Optional Go shape stone highlight driven by hovering the coach shape micro-capsule. */
  shapeHighlight: {
    nodeId: string | null;
    playedStones: [number, number][];
    recommendedStones: [number, number][];
    isBadPlayed: boolean;
  } | null;
  interview: InterviewState | null;
  /** Whether the interview wizard is currently visible in CoachPanel (kept stashed per game when false). */
  interviewOpen: boolean;
  interviewGameId: string | null;
  /** Total saved problems in ~/.katrain/coach/problems.json (drives the Coach tab badge). */
  problemCount: number;
  /** Number of saved games in ~/.katrain/history awaiting review. */
  unreviewedHistoryCount: number;
  /** True while the OS/browser voice is producing sound. */
  speaking: boolean;
  /** Last speech failure, shown once in the panel so a silent `say` failure is visible. */
  speechError: string | null;

  setTab: (tab: CoachTab) => void;
  selectInterviewSide: (side: InterviewSideFilter) => Promise<void>;
  scanInterviewGame: (visits?: number) => Promise<void>;
  stopInterviewScan: () => Promise<void>;
  reloadInterviewAfterScan: () => Promise<void>;
  goToInterviewItem: (index: number, viewBefore?: boolean) => Promise<void>;
  setInterviewReason: (index: number, reason: InterviewReasonId, note?: string) => Promise<void>;
  startInterviewRetry: (index: number) => Promise<void>;
  explainInterviewItem: (index: number) => Promise<void>;
  toggleInterviewSaveProblem: (index: number) => void;
  saveInterviewProblems: () => Promise<void>;
  finishInterview: (forceRegenerate?: boolean) => Promise<void>;
  closeInterview: () => void;
  restartInterview: () => Promise<void>;
  refreshProblemCount: () => Promise<void>;
  refreshHistoryCount: () => Promise<void>;
  restoreCoachSession: (gameId: string) => Promise<void>;

  startDemo: (move?: string, nodeId?: string | null, returnNodeId?: string | null) => Promise<void>;
  demoToggle: () => void;
  demoStep: (delta: number) => void;
  demoStop: (restoreBoard?: boolean) => void;
  showBoardPv: (override: BoardPvOverride | null) => void;
  clearBoardPv: () => void;
  previewLossHeatmap: (
    nodeId: string | null,
    data: {
      delta: number[];
      before?: number[] | null;
      after?: number[] | null;
      best?: number[] | null;
      vsBest?: number[] | null;
      focusRegion?: { area: string; quadrant: string } | null;
    } | null
  ) => void;
  toggleLossHeatmap: (
    nodeId: string | null,
    data: {
      delta: number[];
      before?: number[] | null;
      after?: number[] | null;
      best?: number[] | null;
      vsBest?: number[] | null;
      focusRegion?: { area: string; quadrant: string } | null;
    } | null
  ) => void;
  setLossHeatmapMode: (mode: "delta" | "before" | "after" | "best" | "vs_best") => void;
  clearLossHeatmap: () => void;
  setUnsettledHighlight: (
    highlight: { nodeId: string | null; stones: [number, number][]; isStudent: boolean } | null
  ) => void;
  setShapeHighlight: (
    highlight: {
      nodeId: string | null;
      playedStones: [number, number][];
      recommendedStones: [number, number][];
      isBadPlayed: boolean;
    } | null
  ) => void;

  evaluate: (nodeId: string | null) => Promise<void>;
  explainContinuation: (nodeId: string | null) => Promise<void>;
  runScene: (
    scene: CoachScene,
    evidence: EvidencePack,
    opts?: { question?: string; nodeId?: string | null; subject?: CoachSubject }
  ) => Promise<CoachReply | null>;
  askPoint: (moveGtp: string, nodeId?: string | null) => Promise<void>;
  whyMove: (moveGtp: string, nodeId?: string | null) => Promise<void>;
  explainPlayedMove: (playedNodeId: string, stance?: "why" | "why-not" | "review") => Promise<void>;
  askQuestion: (question: string) => Promise<void>;
  askThreat: (nodeId?: string | null) => Promise<void>;

  startGuess: () => void;
  exitGuess: () => void;
  submitGuess: (gtp: string) => Promise<void>;
  startSocratic: (evidence: EvidencePack, nodeId: string | null) => void;
  socraticHint: (nodeId?: string | null) => void;
  socraticReveal: (nodeId?: string | null) => Promise<void>;
  socraticRewind: (nodeId?: string | null) => void;
  /**
   * Reveal and persist the coach's answer for a marker card ("看答案") or an already-spoken
   * card ("为什么更好"), filing it under `nodeId` so navigation never loses it.
   */
  revealCard: (nodeId?: string | null) => Promise<void>;
  /** Sync `card`, `socratic` and `guessMode` to the move currently on the board. */
  syncNode: (nodeId: string | null) => void;
  startInterview: () => Promise<void>;

  openAskMenu: (coords: [number, number], gtp: string, x: number, y: number) => void;
  closeAskMenu: () => void;

  dismiss: () => void;
  muteGame: () => void;
  resetGame: () => void;
  abortCurrent: () => void;
  beginCoachHold: (nodeId: string, player?: StoneColor | null) => void;
  markCoachHoldReady: (nodeId: string | null, card?: CoachCard | null) => void;
  releaseCoachHold: (reason?: string, nodeId?: string | null) => Promise<boolean>;
  clearCoachHold: () => void;
  /** Drop the sticky card when the user explicitly navigates the board. */
  clearPinnedCard: () => void;
  /** Speak the current card aloud (no-op when voice is disabled). */
  speakCard: (text?: string) => Promise<void>;
  stopSpeech: () => Promise<void>;
  /** Speak automatically when the user enabled it; every finished card goes through here. */
  autoSpeak: (text?: string) => void;
  practiceTab: "bank" | "mistakes";
  practiceIntentFilter: string | null;
  activeBoardPuzzle: string | null;
  openPracticeStudio: (opts?: { tab?: "bank" | "mistakes"; intent?: string | null }) => void;
  setPracticeTab: (tab: "bank" | "mistakes") => void;
  clearPracticeIntentFilter: () => void;
  setActiveBoardPuzzle: (title: string | null) => void;
}

export function llmConfig(kind: "quick" | "deep"): LlmConfig {
  const { llm, models } = useSettingsStore.getState();
  const model = kind === "quick" ? llm.modelQuick : llm.modelDeep;
  // Providers that report an output ceiling in /models get clamped automatically.
  const modelMaxTokens = models.find((m) => m.id === model)?.maxOutputTokens;
  return {
    baseUrl: llm.baseUrl,
    apiKey: llm.apiKey,
    model,
    temperature: llm.temperature,
    maxTokens: kind === "quick" ? llm.maxTokensQuick : llm.maxTokensDeep,
    modelMaxTokens,
    timeoutS: llm.timeoutS,
    stream: llm.stream,
    proxy: llm.proxy || undefined,
    acceptInvalidCerts: llm.acceptInvalidCerts,
    reasoningEffort: llm.reasoningEffort || undefined,
  };
}

export function extractPartialSay(raw: string): string {
  // Always take the LAST `"say":` field so if an upstream gateway aborts mid-stream
  // and restarts a fresh JSON object, live streaming immediately switches to the clean retry.
  const matches = [...raw.matchAll(/"say"\s*:\s*"((?:[^"\\]|\\.)*)/g)];
  if (!matches.length) return "";
  const last = matches[matches.length - 1][1];
  try {
    return JSON.parse(`"${last}"`) as string;
  } catch {
    return last;
  }
}

export function coachLang(): string {
  const { coach } = useSettingsStore.getState();
  if (coach.language && coach.language !== "auto") return coach.language;
  return useKaTrainStore.getState().lang || "zh";
}

/** Character budget for one reply; 0/invalid falls back to the shipped default. */
export function coachMaxChars(): number {
  const { coach } = useSettingsStore.getState();
  const value = Number(coach.maxChars);
  return Number.isFinite(value) && value > 0 ? Math.min(1000, Math.round(value)) : 180;
}

/** The colour the user wants the coach to treat as "you"; null means auto-detect. */
export function coachStudentColor(): "B" | "W" | null {
  const value = useSettingsStore.getState().coach.studentColor;
  return value === "auto" ? null : value;
}

/** Infer student strength tier from the AI opponent's calibrated rank when playing Human vs AI. */
export function inferStudentLevel(): StudentLevel | null {
  const players = useKaTrainStore.getState().gameState?.players;
  if (!players) return null;
  const bAi = Boolean(players.B?.is_ai);
  const wAi = Boolean(players.W?.is_ai);
  if (bAi === wAi) return null;
  const opponent = bAi ? players.B : players.W;
  const strength = opponent?.ai_strength;
  if (strength === null || strength === undefined) return "dan";
  if (strength >= 10) return "beginner";
  if (strength >= 1) return "intermediate";
  return "dan";
}

const IDLE_COACH_HOLD: CoachHoldState = {
  active: false,
  nodeId: null,
  player: null,
  phase: "idle",
  releasing: false,
};

export function isCoachEnabled(): boolean {
  return useKaTrainStore.getState().zen === 0 && useSettingsStore.getState().coach.mode !== "off";
}

/** Whether this AI side should wait for the coach before its automatic move. */
export function effectiveAiAutoMove(color: StoneColor): boolean {
  if (useKaTrainStore.getState().zen > 0) return true;
  const settings = useSettingsStore.getState();
  return settings.coach.mode === "off" || settings.aiAutoMove[color] !== false;
}

/**
 * Push the "gate enabled" bit to the backend. The backend stops an automatic AI reply only
 * while at least one AI side is set to "confirm after coach"; coach off always means auto.
 */
export async function syncCoachGate(): Promise<void> {
  const { aiAutoMove } = useSettingsStore.getState();
  const gs = useKaTrainStore.getState().gameState;
  const enabled =
    isCoachEnabled() &&
    (["B", "W"] as const).some((color) => gs?.players?.[color]?.is_ai && aiAutoMove[color] === false);
  try {
    await useKaTrainStore.getState().rpc("set_coach_gate", { enabled });
  } catch {
    // Backend may not be connected yet; CoachRunner retries whenever the inputs change.
  }
}

/** Full shutdown of every coach gesture plus the backend hold. */
export async function prepareCoachDisabled(): Promise<void> {
  for (const controller of continuationAborts.values()) controller.abort();
  continuationAborts.clear();
  const store = useCoachStore.getState();
  store.abort?.abort();
  cancelCoachRetries();
  clearEvaluationQueue();
  void store.stopSpeech().catch(() => undefined);
  useCoachStore.setState({
    card: null,
    pinnedCard: null,
    coachHold: { ...IDLE_COACH_HOLD },
    queue: [],
    busy: false,
    speaking: false,
    askMenu: null,
    guessMode: false,
    socratic: null,
    socraticByNode: {},
    demo: null,
    interview: null,
  });
  try {
    await useKaTrainStore.getState().rpc("set_coach_gate", { enabled: false });
  } catch {
    // Offline is already safe: no state is held locally.
  }
}

/**
 * Bumped for every utterance so a stale timer cannot clear `speaking` while a newer
 * sentence is still playing.
 */
let speechGeneration = 0;
/** Newest utterance wins: an older `speak()` resolving must not clear a newer one's state. */
let speechDepth = 0;

function speechBcp47(lang: string): string {
  if (lang === "en") return "en-US";
  if (lang === "jp") return "ja-JP";
  if (lang === "ko") return "ko-KR";
  if (lang === "tw") return "zh-TW";
  return "zh-CN";
}

function enqueueSpeech(body: string, set: (partial: Partial<CoachState>) => void): void {
  const generation = ++speechGeneration;
  void (async () => {
    try {
      const started = await speak(body, {
        voice: useSettingsStore.getState().coach.voiceName || undefined,
        rate: useSettingsStore.getState().coach.voiceRate,
        lang: speechBcp47(coachLang()),
        onStarted: () => {
          if (generation !== speechGeneration) return;
          speechDepth += 1;
          set({ speaking: true });
        },
      });
      if (generation !== speechGeneration) return;
      if (!started) {
        set({
          speechError: useKaTrainStore.getState().t(
            "coach:err-speech-voice",
            undefined,
            "Speech failed: please check if the selected voice supports this language."
          ),
        });
      }
    } catch (err) {
      // A manual stop aborts `say` and the native command reports `speech-interrupted`; that is
      // expected, not a failure the user needs to see.
      const message = err instanceof Error ? err.message : String(err);
      if (generation === speechGeneration && !message.includes("speech-interrupted")) {
        set({
          speechError: useKaTrainStore.getState().t(
            "coach:err-speech-unavailable",
            undefined,
            "Speech failed: voice engine unavailable."
          ),
        });
      }
      if (generation === speechGeneration) {
        speechDepth = Math.max(0, speechDepth - 1);
        if (speechDepth === 0) set({ speaking: false });
      }
    }
  })();
}

/**
 * Backoff for re-evaluating a move whose analysis had not converged yet.
 *
 * Four attempts (~0.5 s, 1.5 s, 3.5 s, 7 s — 12.5 s total) then we settle. Measured on a
 * CPU-only engine, a fast analysis query needs about 7 s to reach its visit budget, so a
 * shorter ladder gave up before the numbers were usable.
 */
const retryTimers = new Map<string, number>();
/** Independent abort controllers for user-requested continuation turns (one per node). */
const continuationAborts = new Map<string, AbortController>();

/**
 * One evaluation at a time, in the order the moves were played.
 *
 * The opponent replies in well under a second, so the next move used to start evaluating
 * while the student's move was still streaming. Both scenes wrote into the single `card`
 * slot, so whichever finished last landed on the other move's card and the move it belonged
 * to was never stored. Serialising them fixes that: every queued move gets judged and filed
 * under its own node, even when the game has already moved on.
 */
const evalQueue: (string | null)[] = [];
/** The move currently being judged, so a re-enqueue for it is not queued twice. */
let evalInFlight: { node: string | null } | null = null;
let evalDraining = false;

function sameNodeKey(a: string | null, b: string | null): boolean {
  return (a ?? "current") === (b ?? "current");
}

/** Queue one move for evaluation. Idempotent: a move already waiting or running is skipped. */
export function enqueueEvaluation(nodeId: string | null): void {
  if (evalQueue.some((queued) => sameNodeKey(queued, nodeId))) return;
  if (evalInFlight && sameNodeKey(evalInFlight.node, nodeId)) return;
  evalQueue.push(nodeId);
  syncPendingMoves();
  void drainEvaluations();
}

/**
 * Publish how many moves are still waiting.
 *
 * A fast opponent makes the coach lag behind the board; showing the backlog is what tells the
 * difference between "nothing to say" and "still working through the moves you played".
 */
function syncPendingMoves(): void {
  useCoachStore.setState({ pendingMoves: evalQueue.length + (evalInFlight ? 1 : 0) });
}

async function drainEvaluations(): Promise<void> {
  if (evalDraining) return;
  evalDraining = true;
  try {
    while (evalQueue.length) {
      const nodeId = evalQueue.shift() ?? null;
      evalInFlight = { node: nodeId };
      syncPendingMoves();
      try {
        await useCoachStore.getState().evaluate(nodeId);
      } catch {
        // One failed scene must not stall the queue for the rest of the game.
        void useCoachStore.getState().releaseCoachHold("error", nodeId);
      } finally {
        evalInFlight = null;
        syncPendingMoves();
      }
    }
  } finally {
    evalDraining = false;
  }
}

/** Drop queued moves (new game, mute). The running one finishes and files itself. */
export function clearEvaluationQueue(): void {
  evalQueue.length = 0;
  syncPendingMoves();
}

/** Nodes currently waiting on a "Show answer" LLM call, to ignore double-clicks without blocking internal triggers. */
const revealingNodes = new Set<string>();

function cardForNode(state: CoachState, nodeId: string | null): CoachCard | null {
  if (state.card && state.card.nodeId === nodeId) return state.card;
  if (nodeId && state.history[nodeId]) return state.history[nodeId];
  return null;
}

function cardFromSocraticEvidence(evidence: EvidencePack, nodeId: string | null): CoachCard {
  return {
    id: `${Date.now()}-socratic`,
    nodeId,
    moveNumber: evidence.moment.move_number,
    player: evidence.moment.player,
    severity: "speak",
    tone: evidence.moment.tone ?? "neutral",
    reason: evidence.moment.reason,
    pointsLost: evidence.moment.points_lost,
    winrate: evidence.moment.winrate,
    score: evidence.moment.score,
    bestMove: null,
    pv: [],
    evidence,
    say: "",
    refs: [],
    violations: [],
    streaming: false,
  };
}

/**
 * Schedule a retry for one specific node.
 *
 * Per-node on purpose: with a single shared timer, evaluating the AI's reply cancelled the
 * pending retry for the student's move, and the student's move was then never judged at all.
 */
function scheduleRetry(nodeId: string | null, delayMs: number): void {
  const key = nodeId ?? "current";
  const existing = retryTimers.get(key);
  if (existing !== undefined) window.clearTimeout(existing);
  retryTimers.set(
    key,
    window.setTimeout(() => {
      retryTimers.delete(key);
      enqueueEvaluation(nodeId);
    }, delayMs)
  );
}

/** Drop one pending retry when the user already asked to see the answer. */
function cancelRetryFor(nodeId: string | null): void {
  const key = nodeId ?? "current";
  const timer = retryTimers.get(key);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    retryTimers.delete(key);
  }
}

/** Drop every pending retry (new game, mode change, unmount). */
export function cancelCoachRetries(): void {
  for (const timer of retryTimers.values()) window.clearTimeout(timer);
  retryTimers.clear();
}

/**
 * Show a verdict only if it belongs to the move you are looking at.
 *
 * Evaluation deliberately keeps running for a move after you move on (the AI replies in
 * well under a second, so the student's move is normally judged while its node is no longer
 * current). When it finishes late it must not hijack the panel: record it in the history
 * instead, so flipping back to that move shows it.
 */
/**
 * Collect the prior conversation turns on `nodeId`, making sure an initial verdict (`say`)
 * that was never copied into `chat` is preserved before a follow-up replaces `say`.
 */
function seedNodeChat(state: CoachState, nodeId: string | null): ChatTurn[] {
  const existing = cardForNode(state, nodeId);
  if (!existing) return [];
  const turns: ChatTurn[] = existing.chat ? [...existing.chat] : [];
  const prevSay = existing.say?.trim();
  if (prevSay) {
    const last = turns[turns.length - 1];
    if (!last || last.role !== "coach" || last.text !== prevSay) {
      if (existing.question && !turns.some((t) => t.role === "user" && t.text === existing.question)) {
        turns.push({ role: "user", text: existing.question });
      }
      turns.push({ role: "coach", text: prevSay });
    }
  }
  return turns;
}

export function showCardFor(card: CoachCard, nodeId: string | null, force = false): void {
  const current = useKaTrainStore.getState().gameState?.current_node_id ?? null;
  if (!force && nodeId !== current) {
    // The user already moved on: keep the verdict for when they come back.
    useCoachStore.setState((s) => ({ history: rememberEntry(s.history, card) }));
    return;
  }
  useCoachStore.setState((s) => ({
    tab: force ? "coach" : s.tab,
    card,
    // Never let an older pinnedCard shadow an explicit user query or a newer card on the same node.
    pinnedCard: force || (s.pinnedCard && s.pinnedCard.nodeId === nodeId) ? null : s.pinnedCard,
    history: rememberEntry(s.history, card),
  }));
}

/** Update one node's card in all three places without stealing the panel. */
function patchCardEverywhere(
  nodeId: string | null,
  patch: Partial<CoachCard> | ((card: CoachCard) => Partial<CoachCard>)
): void {
  useCoachStore.setState((s) => {
    const matches = (card: CoachCard | null) =>
      Boolean(card && (card.nodeId === nodeId || (!card.nodeId && !nodeId)));
    const apply = (card: CoachCard | null): CoachCard | null => {
      if (!matches(card)) return card;
      const current = card as CoachCard;
      return { ...current, ...(typeof patch === "function" ? patch(current) : patch) };
    };
    const card = apply(s.card);
    const pinnedCard = apply(s.pinnedCard);
    let history = s.history;
    if (nodeId && s.history[nodeId]) {
      const saved = apply(s.history[nodeId]);
      if (saved && saved !== s.history[nodeId]) history = { ...s.history, [nodeId]: saved };
    }
    return { card, pinnedCard, history };
  });
}

export const useCoachStore = create<CoachState>((set, get) => ({
  card: null,
  pinnedCard: null,
  coachHold: { ...IDLE_COACH_HOLD },
  history: {},
  queue: [],
  busy: false,
  pendingMoves: 0,
  spoken: 0,
  praiseSpoken: 0,
  muted: false,
  tokensUsed: 0,
  seenNodes: {},
  attempts: {},
  lastVerdict: null,
  lastTriggerNode: null,
  lastThreatMove: -99,
  abort: null,
  activity: null,
  tab: "coach",
  guessMode: false,
  socratic: null,
  socraticByNode: {},
  askMenu: null,
  demo: null,
  boardPvOverride: null,
  lossHeatmap: null,
  unsettledHighlight: null,
  shapeHighlight: null,
  interview: null,
  interviewOpen: false,
  interviewGameId: null,
  problemCount: 0,
  unreviewedHistoryCount: 0,
  practiceTab: "bank",
  practiceIntentFilter: null,
  activeBoardPuzzle: null,
  openPracticeStudio: (opts) => {
    set({
      practiceTab: opts?.tab ?? "bank",
      practiceIntentFilter: opts?.intent ?? null,
    });
    useKaTrainStore.getState().openModal("coach-review");
  },
  setPracticeTab: (practiceTab) => set({ practiceTab }),
  clearPracticeIntentFilter: () => set({ practiceIntentFilter: null }),
  setActiveBoardPuzzle: (activeBoardPuzzle) => set({ activeBoardPuzzle }),
  speaking: false,
  speechError: null,

  abortCurrent: () => {
    get().abort?.abort();
    set({ abort: null, busy: false, activity: null });
  },

  beginCoachHold: (nodeId, player = null) => {
    set((s) => {
      if (s.coachHold.active && s.coachHold.nodeId === nodeId) {
        return { coachHold: { ...s.coachHold, player: player ?? s.coachHold.player } };
      }
      return {
        coachHold: {
          active: true,
          nodeId,
          player: player ?? s.coachHold.player,
          phase: "generating",
          releasing: false,
        },
      };
    });
  },

  markCoachHoldReady: (nodeId, card = null) => {
    set((s) => {
      if (!s.coachHold.active || (s.coachHold.nodeId && s.coachHold.nodeId !== nodeId)) return {};
      const readyCard = card ?? (s.card?.nodeId === nodeId ? s.card : null);
      return {
        coachHold: { ...s.coachHold, nodeId, phase: "waiting_user" },
        pinnedCard: readyCard ?? s.pinnedCard,
      };
    });
  },

  releaseCoachHold: async (reason = "user", nodeId = null) => {
    const hold = get().coachHold;
    if (!isCoachEnabled() && reason !== "zen") return true;
    if (!hold.active && !nodeId) return false;
    if (hold.releasing) return true;
    const target = nodeId ?? hold.nodeId;
    set({ coachHold: { ...hold, releasing: true } });
    try {
      await useKaTrainStore.getState().rpc("release_coach_hold", { node_id: target, reason });
      return true;
    } catch {
      return false;
    } finally {
      // A new move may have armed a fresh hold while this RPC was in flight; never wipe it.
      set((s) =>
        !s.coachHold.active || s.coachHold.nodeId === target || s.coachHold.nodeId === null
          ? { coachHold: { ...IDLE_COACH_HOLD } }
          : s
      );
    }
  },

  clearCoachHold: () => set({ coachHold: { ...IDLE_COACH_HOLD } }),

  clearPinnedCard: () => set({ pinnedCard: null }),

  setTab: (tab) => set({ tab }),

  speakCard: async (text) => {
    if (!isCoachEnabled()) return;
    const body = (text ?? get().card?.say ?? "").trim();
    if (!body) return;
    enqueueSpeech(body, set);
  },

  autoSpeak: (text) => {
    if (!isCoachEnabled()) return;
    const { coach } = useSettingsStore.getState();
    if (!coach.voiceEnabled || !coach.voiceAutoSpeak) return;
    const body = (text ?? get().card?.say ?? "").trim();
    if (!body) return;
    enqueueSpeech(body, set);
  },

  stopSpeech: async () => {
    speechGeneration += 1;
    speechDepth = 0;
    await stopSpeaking();
    set({ speaking: false, speechError: null });
  },

  askThreat: async (nodeId = null) => {
    if (!isCoachEnabled()) return;
    const gs = useKaTrainStore.getState().gameState;
    const { llm } = useSettingsStore.getState();
    if (!gs || !llm.apiKey) return;
    const moveNumber = gs.move_number ?? 0;
    if (moveNumber - get().lastThreatMove < 3) return;

    set({ lastThreatMove: moveNumber, busy: true });
    try {
      const res = await useKaTrainStore.getState().rpc<{ evidence: EvidencePack }>("coach_evidence", {
        node_id: nodeId,
        lang: coachLang(),
        max_chars: coachMaxChars(),
        mode: "instant",
        student_color: coachStudentColor(),
      });
      const evidence = res.evidence;
      const question = socraticText("threat", coachLang());
      const priorChat = seedNodeChat(get(), nodeId);
      const userTurn: ChatTurn = { role: "user", text: question };
      const baseThreat: CoachCard = {
        id: `${Date.now()}-threat`,
        nodeId,
        moveNumber: evidence.moment.move_number,
        player: evidence.moment.player,
        severity: "speak",
        tone: "threat",
        reason: "threat",
        pointsLost: evidence.moment.points_lost,
        winrate: evidence.moment.winrate,
        score: evidence.moment.score,
        bestMove: (evidence.continuation ?? evidence.best)?.move ?? null,
        pv: (evidence.continuation ?? evidence.best)?.pv ?? [],
        evidence,
        say: "",
        refs: [],
        violations: [],
        streaming: true,
        question,
        chat: [...priorChat, userTurn],
      };
      set({ tab: "coach", card: baseThreat, pinnedCard: null });
      const reply = await get().runScene("intent", evidence, { nodeId, question: `${question} 只讲最要紧的一点。` });
      set((s) => ({
        busy: false,
        spoken: reply ? s.spoken + 1 : s.spoken,
      }));
      if (reply) {
        showCardFor(
          {
            ...baseThreat,
            say: reply.say,
            ask: reply.ask,
            refs: reply.refs,
            violations: reply.violations,
            streaming: false,
            chat: [...priorChat, userTurn, { role: "coach", text: reply.say }],
          },
          nodeId,
          true
        );
        get().autoSpeak(reply.say);
      } else {
        set((s) => ({ card: s.card && s.card.nodeId === nodeId ? { ...s.card, streaming: false } : s.card }));
      }
    } catch (err) {
      set((s) => ({
        busy: false,
        card: s.card && s.card.nodeId === nodeId ? { ...s.card, streaming: false, error: (err as Error).message } : s.card,
      }));
    }
  },

  askQuestion: async (question) => {
    if (!isCoachEnabled()) return;
    const settings = useSettingsStore.getState();
    if (!settings.llm.apiKey || !question.trim()) return;
    const gs = useKaTrainStore.getState().gameState;
    const nodeId = gs?.current_node_id ?? null;
    const state = get();
    let evidence = state.card?.evidence ?? null;
    if (!evidence) {
      try {
        const res = await useKaTrainStore.getState().rpc<{ evidence: EvidencePack }>("coach_evidence", {
          node_id: nodeId,
          lang: coachLang(),
          max_chars: coachMaxChars(),
          mode: "instant",
          student_color: coachStudentColor(),
        });
        evidence = res.evidence;
      } catch {
        return;
      }
    }
    if (!evidence) return;

    const lang = coachLang();
    const messages = buildCoachMessages({
      scene: "explain",
      evidence: evidence as unknown as Record<string, unknown>,
      persona: settings.persona(),
      lang,
      question,
      toolsAvailable: true,
      studentLevel: inferStudentLevel(),
    });
    const askBest = evidence.moment.by === "opponent" ? (evidence.continuation ?? evidence.best) : evidence.best;
    const base: CoachCard = state.card || {
      id: `${Date.now()}-ask`,
      nodeId,
      moveNumber: evidence.moment.move_number,
      player: evidence.moment.player,
      severity: "speak",
      tone: "neutral",
      reason: "question",
      pointsLost: evidence.moment.points_lost,
      winrate: evidence.moment.winrate,
      score: evidence.moment.score,
      bestMove: askBest?.move ?? null,
      pv: askBest?.pv ?? [],
      evidence,
      say: "",
      refs: [],
      violations: [],
      streaming: false,
    };

    const priorChat = seedNodeChat(get(), nodeId);
    const history = priorChat.slice(-6);
    const historyBlock = history.length
      ? `\n\nPREVIOUS TURNS (context only):\n${history.map((t) => `${t.role === "user" ? "STUDENT" : "COACH"}: ${t.text}`).join("\n")}`
      : "";
    if (historyBlock) {
      messages[messages.length - 1] = {
        ...messages[messages.length - 1],
        content: `${messages[messages.length - 1].content}${historyBlock}`,
      };
    }

    const controller = new AbortController();
    const userTurn: ChatTurn = { role: "user", text: question };
    set({
      tab: "coach",
      abort: controller,
      busy: true,
      activity: { phase: "thinking" },
      pinnedCard: null,
      card: {
        ...base,
        evidence,
        question,
        say: "",
        ask: undefined,
        streaming: true,
        toolTrace: [],
        proposedJumps: [],
        chat: [...priorChat, userTurn],
      },
    });

    let trace: string[] = [];
    try {
      const result = await runWithTools({
        messages,
        config: llmConfig("deep"),
        signal: controller.signal,
        maxToolCalls: 6,
        ctx: {
          nodeId,
          lang,
          rpc: useKaTrainStore.getState().rpc,
          budgetAllows: () => get().tokensUsed < useSettingsStore.getState().llm.dailyTokenBudget,
          getMoveTree: () => useKaTrainStore.getState().moveTree,
          getGameState: () => useKaTrainStore.getState().gameState,
          startDemo: (move, targetNodeId) => get().startDemo(move, targetNodeId),
        },
        onTrace: (t) => set((s) => ({ card: s.card ? { ...s.card, toolTrace: t } : s.card })),
        onStatus: (activity) => set({ activity }),
      });
      trace = result.trace;
      if (result.tokens) set((s) => ({ tokensUsed: s.tokensUsed + (result.tokens || 0) }));
      if (!result.content.trim()) {
        set((s) => ({
          busy: false,
          abort: null,
          activity: null,
          card: s.card
            ? {
                ...s.card,
                streaming: false,
                error: useKaTrainStore.getState().t(
                  "coach:err-tool-timeout",
                  undefined,
                  "Tool call limit or timeout reached; please ask again."
                ),
                toolTrace: trace,
              }
            : s.card,
        }));
        return;
      }
      const validationEvidence: EvidencePack = result.discoveredCoords.length
        ? {
            ...evidence,
            allowed: {
              ...(evidence.allowed || { coords: [], numbers: [] }),
              coords: Array.from(
                new Set([...(evidence.allowed?.coords || []), ...result.discoveredCoords])
              ),
            },
          }
        : evidence;
      const reply = validateCoachReply(
        result.content,
        validationEvidence,
        lang,
        verbosityLimit(settings.persona(), "explain", coachMaxChars(), lang),
        sentenceLimit(settings.persona(), "explain", inferStudentLevel())
      );
      const finished: CoachCard = {
        ...(cardForNode(get(), nodeId) ?? base),
        evidence,
        question,
        say: reply.say,
        ask: reply.ask,
        refs: reply.refs,
        violations: reply.violations,
        streaming: false,
        toolTrace: trace,
        proposedJumps: result.proposedJumps,
        chat: [
          ...priorChat,
          userTurn,
          { role: "coach" as const, text: reply.say },
        ],
      };
      set({ busy: false, abort: null, activity: null });
      showCardFor(finished, nodeId, true);
      get().autoSpeak(reply.say);
    } catch (err) {
      set((s) => ({
        busy: false,
        abort: null,
        activity: null,
        card:
          s.card && s.card.nodeId === nodeId
            ? { ...s.card, streaming: false, error: (err as Error).message, toolTrace: trace }
            : s.card,
      }));
    }
  },

  startGuess: () => set((s) => (isCoachEnabled() ? { guessMode: true } : s)),

  exitGuess: () => set({ guessMode: false }),

  startSocratic: (evidence, nodeId) => {
    const lang = coachLang();
    const question = socraticText("ask", lang);
    const existing = cardForNode(get(), nodeId);
    const card: CoachCard = existing?.evidence
      ? { ...existing, nodeId, say: question, ask: undefined, streaming: false, bestMove: null, pv: [] }
      : { ...cardFromSocraticEvidence(evidence, nodeId), say: question };
    const nextSocratic: SocraticState = { phase: "ask", nodeId, evidence, guess: null, verdict: null, hintsUsed: 0 };
    set((s) => ({
      socratic: nextSocratic,
      socraticByNode: nodeId ? { ...s.socraticByNode, [nodeId]: nextSocratic } : s.socraticByNode,
      guessMode: true,
      busy: false,
      tab: "coach",
    }));
    showCardFor(card, nodeId);
    get().autoSpeak(question);
  },

  submitGuess: async (gtp) => {
    if (!isCoachEnabled()) return;
    const activeInterview = get().interviewOpen ? get().interview : null;
    if (activeInterview && activeInterview.currentIndex < activeInterview.items.length) {
      const idx = activeInterview.currentIndex;
      const item = activeInterview.items[idx];
      if (item && item.phase === "retry") {
        let evidence = item.evidence;
        if (!evidence) {
          try {
            const res = await useKaTrainStore.getState().rpc<{ evidence: EvidencePack }>("coach_evidence", {
              node_id: item.nodeId,
              lang: coachLang(),
              max_chars: coachMaxChars(),
              mode: "instant",
              student_color: coachStudentColor(),
            });
            evidence = res.evidence;
          } catch {
            evidence = null;
          }
        }
        const fallbackEv =
          evidence ??
          ({
            best: { move: item.best || "" },
            alternatives: [],
          } as unknown as EvidencePack);
        const judgement = judgeGuess(gtp, fallbackEv);
        set((s) => {
          if (!s.interview) return { guessMode: false };
          const items = s.interview.items.map((it, i) =>
            i === idx
              ? {
                  ...it,
                  evidence: evidence ?? it.evidence,
                  guess: gtp.toUpperCase(),
                  guessVerdict: judgement.verdict,
                  saveToProblems: judgement.verdict !== "exact",
                }
              : it
          );
          return { guessMode: false, interview: { ...s.interview, items } };
        });
        await get().explainInterviewItem(idx);
        return;
      }
    }

    const current = useKaTrainStore.getState().gameState?.current_node_id ?? null;
    const socratic =
      (current ? get().socraticByNode[current] : null) ??
      (get().socratic?.nodeId === current ? get().socratic : null);
    const lang = coachLang();
    if (!socratic) {
      set({ guessMode: false });
      await get().askPoint(gtp, current);
      return;
    }
    const targetNodeId = socratic.nodeId;
    const base = cardForNode(get(), targetNodeId) ?? cardFromSocraticEvidence(socratic.evidence, targetNodeId);
    const judgement = judgeGuess(gtp, socratic.evidence);
    const hint = hintFor(socratic.evidence, socratic.hintsUsed);
    const prefix =
      judgement.verdict === "exact"
        ? judgement.matched && judgement.best && judgement.matched !== judgement.best
          ? socraticText("exact_alt", lang)
          : socraticText("exact", lang)
        : judgement.verdict === "close"
          ? socraticText("close", lang)
          : socraticText("miss", lang);

    if (judgement.verdict === "exact") {
      const nextSocratic: SocraticState = { ...socratic, phase: "reveal", guess: gtp, verdict: "exact" };
      set((s) => ({
        guessMode: false,
        socratic: nextSocratic,
        socraticByNode: targetNodeId ? { ...s.socraticByNode, [targetNodeId]: nextSocratic } : s.socraticByNode,
      }));
      showCardFor({ ...base, say: `${prefix} ${socraticText("reveal", lang)}`, streaming: false }, targetNodeId);
      await get().socraticReveal(targetNodeId);
      return;
    }

    const hintsUsed = socratic.hintsUsed + 1;
    const exhausted = hintsUsed > 2;
    const nextSocratic: SocraticState = {
      ...socratic,
      phase: exhausted ? "reveal" : "hint",
      guess: gtp,
      verdict: judgement.verdict,
      hintsUsed,
    };
    const nextSay = `${prefix}${hint ? ` ${hint}` : ""}${exhausted ? "" : ` ${socraticText("again", lang)}`}`;
    set((s) => ({
      guessMode: !exhausted,
      socratic: nextSocratic,
      socraticByNode: targetNodeId ? { ...s.socraticByNode, [targetNodeId]: nextSocratic } : s.socraticByNode,
    }));
    showCardFor({ ...base, say: nextSay, streaming: false }, targetNodeId);
    if (nextSay) get().autoSpeak(nextSay);
    if (exhausted) await get().socraticReveal(targetNodeId);
  },

  socraticHint: (targetNodeId) => {
    const state = get();
    const lookupId = targetNodeId ?? state.socratic?.nodeId ?? null;
    const socratic = (lookupId ? state.socraticByNode[lookupId] : null) ?? state.socratic;
    if (!socratic) return;
    const nodeId = socratic.nodeId;
    const base = cardForNode(state, nodeId) ?? cardFromSocraticEvidence(socratic.evidence, nodeId);
    const hintsUsed = socratic.hintsUsed + 1;
    const hint = hintFor(socratic.evidence, socratic.hintsUsed);
    const text = `${socraticText("hint", coachLang())}：${hint}`;
    const nextSocratic: SocraticState = { ...socratic, phase: "hint", hintsUsed };
    set((s) => ({
      socratic: s.socratic?.nodeId === nodeId || !s.socratic ? nextSocratic : s.socratic,
      socraticByNode: nodeId ? { ...s.socraticByNode, [nodeId]: nextSocratic } : s.socraticByNode,
    }));
    showCardFor({ ...base, say: text, streaming: false }, nodeId);
    get().autoSpeak(text);
    if (hintsUsed > 2) void get().socraticReveal(nodeId);
  },

  socraticReveal: async (targetNodeId) => {
    const state = get();
    const lookupId = targetNodeId ?? state.socratic?.nodeId ?? null;
    const socratic = (lookupId ? state.socraticByNode[lookupId] : null) ?? state.socratic;
    if (!socratic) return;
    const nodeId = socratic.nodeId;
    const lockKey = nodeId ?? "current";
    if (revealingNodes.has(lockKey)) return;
    revealingNodes.add(lockKey);
    cancelRetryFor(nodeId);
    const lang = coachLang();
    const bestMove = socratic.evidence.best?.move ?? null;
    const pv = socratic.evidence.best?.pv ?? [];
    const base = cardForNode(state, nodeId) ?? cardFromSocraticEvidence(socratic.evidence, nodeId);
    const revealSocratic: SocraticState = { ...socratic, phase: "reveal" };

    set((s) => ({
      guessMode: false,
      busy: true,
      activity: { phase: "thinking" },
      seenNodes: { ...s.seenNodes, [lockKey]: 1 },
      socratic: (useKaTrainStore.getState().gameState?.current_node_id ?? null) === nodeId ? revealSocratic : s.socratic,
      socraticByNode: nodeId ? { ...s.socraticByNode, [nodeId]: revealSocratic } : s.socraticByNode,
      // Reveal the best move on the board right away and mark streaming so ThinkingDots shows while LLM generates.
      card:
        s.card && s.card.nodeId === nodeId
          ? { ...s.card, bestMove, pv, pending: false, streaming: true }
          : s.card,
    }));

    try {
      const reply = await get().runScene("reveal", socratic.evidence, { nodeId });
      const latestBase = cardForNode(get(), nodeId) ?? base;
      const doneSocratic: SocraticState = { ...socratic, phase: "rewind" };
      const fallbackSay = `${offlineLine(socratic.evidence, lang)} ${socraticText("rewind", lang)}`;
      const finished: CoachCard = reply
        ? {
            ...latestBase,
            severity: "speak",
            pending: false,
            bestMove: bestMove ?? latestBase.bestMove,
            pv: pv.length ? pv : latestBase.pv,
            say: `${reply.say} ${socraticText("rewind", lang)}`,
            ask: reply.ask,
            refs: reply.refs,
            violations: reply.violations,
            streaming: false,
          }
        : {
            ...latestBase,
            severity: "speak",
            pending: false,
            bestMove: bestMove ?? latestBase.bestMove,
            pv: pv.length ? pv : latestBase.pv,
            say: fallbackSay,
            streaming: false,
          };

      set((s) => ({
        busy: false,
        activity: null,
        spoken: reply ? s.spoken + 1 : s.spoken,
        socratic:
          (useKaTrainStore.getState().gameState?.current_node_id ?? null) === nodeId ? doneSocratic : s.socratic,
        socraticByNode: nodeId ? { ...s.socraticByNode, [nodeId]: doneSocratic } : s.socraticByNode,
      }));
      // File under `nodeId` even if the user navigated away while the model was thinking, so
      // flipping back shows the revealed answer instead of the earlier question.
      showCardFor(finished, nodeId);
      if (finished.say) get().autoSpeak(finished.say);
    } finally {
      revealingNodes.delete(lockKey);
      set({ activity: null });
    }
  },

  socraticRewind: (targetNodeId) => {
    const nodeId = targetNodeId ?? get().socratic?.nodeId ?? null;
    void useKaTrainStore.getState().rpc("undo", { n_times: 1 });
    const lang = coachLang();
    set((s) => {
      const nextByNode = { ...s.socraticByNode };
      if (nodeId) delete nextByNode[nodeId];
      return {
        socratic: s.socratic?.nodeId === nodeId ? null : s.socratic,
        socraticByNode: nextByNode,
        guessMode: false,
        card:
          s.card && s.card.nodeId === nodeId
            ? { ...s.card, say: socraticText("rewind", lang), pv: [], bestMove: null, streaming: false }
            : s.card,
      };
    });
  },

  syncNode: (nodeId) => {
    set((s) => {
      const savedCard = restoreCard(s.history, nodeId);
      const savedSocratic = nodeId ? (s.socraticByNode[nodeId] ?? null) : null;
      return {
        card: savedCard,
        socratic: savedSocratic,
        boardPvOverride: null,
        lossHeatmap: null,
        unsettledHighlight: null,
        shapeHighlight: null,
        // Never keep guess mode armed when flipping to another board position.
        guessMode: false,
      };
    });
  },

  revealCard: async (targetNodeId) => {
    if (!isCoachEnabled()) return;
    const state = get();
    const current = useKaTrainStore.getState().gameState?.current_node_id ?? null;
    const nodeId = targetNodeId !== undefined ? targetNodeId : (state.card?.nodeId ?? current);
    const targetCard = cardForNode(state, nodeId);
    if (!targetCard?.evidence) return;
    const lockKey = nodeId ?? "current";
    if (revealingNodes.has(lockKey)) return;
    revealingNodes.add(lockKey);
    cancelRetryFor(nodeId);

    const evidence = targetCard.evidence;
    const lang = coachLang();
    const bestMove = evidence.best?.move ?? targetCard.bestMove;
    const pv = targetCard.pv.length ? targetCard.pv : (evidence.best?.pv ?? []);
    const pvStartPlayer: "B" | "W" = targetCard.player;

    const priorChat = seedNodeChat(state, nodeId);
    const t = useKaTrainStore.getState().t;
    const revealQuestion = bestMove
      ? t("coach:q-why-best-better", { move: bestMove }, `Why is ${bestMove} better?`)
      : t("coach:q-why-better", undefined, "Why is it better?");
    const userTurn: ChatTurn = { role: "user", text: revealQuestion };

    // Promote marker -> speak and drop `pending` so `shouldRemember` accepts the finished card
    // and a background engine retry cannot overwrite what the user just asked to see.
    set((s) => ({
      tab: "coach",
      busy: true,
      pinnedCard: null,
      seenNodes: { ...s.seenNodes, [lockKey]: 1 },
      card:
        s.card && s.card.nodeId === nodeId
          ? {
              ...s.card,
              bestMove,
              pv,
              pvStartPlayer,
              severity: "speak",
              pending: false,
              streaming: true,
              chat: [...priorChat, userTurn],
            }
          : s.card,
    }));

    try {
      const reply = await get().runScene("reveal", evidence, { nodeId });
      const latest = cardForNode(get(), nodeId) ?? targetCard;
      const finalSay = reply ? reply.say : (latest.say || offlineLine(evidence, lang));
      const finished: CoachCard = reply
        ? {
            ...latest,
            severity: "speak",
            pending: false,
            bestMove,
            pv,
            pvStartPlayer,
            question: revealQuestion,
            say: finalSay,
            ask: reply.ask,
            refs: reply.refs,
            violations: reply.violations,
            streaming: false,
            chat: [...priorChat, userTurn, { role: "coach", text: finalSay }],
          }
        : {
            ...latest,
            severity: "speak",
            pending: false,
            bestMove,
            pv,
            pvStartPlayer,
            question: revealQuestion,
            say: finalSay,
            streaming: false,
            chat: [...priorChat, userTurn, { role: "coach", text: finalSay }],
          };
      set((s) => ({
        busy: false,
        spoken: reply ? s.spoken + 1 : s.spoken,
      }));
      showCardFor(finished, nodeId, true);
      if (reply?.say) get().autoSpeak(reply.say);
    } finally {
      revealingNodes.delete(lockKey);
    }
  },

  openAskMenu: (coords, gtp, x, y) =>
    set((s) => (isCoachEnabled() ? { askMenu: { coords, gtp, x, y } } : s)),

  closeAskMenu: () => set({ askMenu: null }),

  startDemo: async (move, nodeId = null, returnNodeId = null) => {
    if (!isCoachEnabled()) return;
    const gs = useKaTrainStore.getState().gameState;
    if (!gs) return;
    const prevNodeId = gs.current_node_id ?? null;
    const restoreTo = returnNodeId ?? (nodeId && nodeId !== prevNodeId ? prevNodeId : null);
    set((s) => ({ card: s.card ? { ...s.card, error: undefined } : s.card }));
    try {
      const res = await useKaTrainStore.getState().rpc<{
        ok?: boolean;
        steps?: DemoStep[];
        winrate_to_move?: number | null;
        score_after?: number | null;
        error?: string;
        detail?: string;
      }>("coach_demo_steps", {
        node_id: nodeId,
        move: move || "",
        plies: 6,
        visits: 80,
        timeout: 6,
      });
      if (!res.ok || !res.steps?.length) {
        set((s) => ({
          card: s.card
            ? {
                ...s.card,
                error:
                  res.error === "timeout"
                    ? useKaTrainStore.getState().t("coach:err-demo-timeout", undefined, "Demo timed out; please try again.")
                    : useKaTrainStore.getState().t("coach:err-demo-failed", undefined, "Unable to generate demo."),
              }
            : s.card,
        }));
        return;
      }
      // Step board to `nodeId` (e.g. parent before the mistake) so the demo plays on the exact position
      // without the blunder stone sitting on the board.
      if (nodeId && nodeId !== prevNodeId) {
        await useKaTrainStore.getState().rpc("navigate", { action: "node", node_id: nodeId });
      }
      set({
        demo: {
          nodeId,
          returnNodeId: restoreTo,
          move: res.steps[0].move,
          steps: res.steps,
          index: 0,
          playing: true,
          winrate: res.winrate_to_move ?? null,
          score: res.score_after ?? null,
        },
      });
    } catch (err) {
      set((s) => ({ card: s.card ? { ...s.card, error: (err as Error).message } : s.card }));
    }
  },

  demoToggle: () => set((s) => ({ demo: s.demo ? { ...s.demo, playing: !s.demo.playing } : null })),

  demoStep: (delta) =>
    set((s) => {
      if (!s.demo) return { demo: null };
      const next = Math.max(0, Math.min(s.demo.steps.length - 1, s.demo.index + delta));
      return { demo: { ...s.demo, index: next, playing: next === s.demo.steps.length - 1 ? false : s.demo.playing } };
    }),

  demoStop: (restoreBoard = true) => {
    const returnNodeId = get().demo?.returnNodeId ?? null;
    set({ demo: null });
    if (restoreBoard && returnNodeId) {
      const cur = useKaTrainStore.getState().gameState?.current_node_id ?? null;
      if (cur !== returnNodeId) {
        void useKaTrainStore.getState().rpc("navigate", { action: "node", node_id: returnNodeId });
      }
    }
  },

  showBoardPv: (boardPvOverride) => set({ boardPvOverride }),

  clearBoardPv: () => set({ boardPvOverride: null }),

  previewLossHeatmap: (nodeId, data) =>
    set((s) => {
      if (s.lossHeatmap?.pinned) return {};
      if (!data || !data.delta.length) return { lossHeatmap: null };
      return {
        lossHeatmap: {
          nodeId,
          mode: "delta",
          delta: data.delta,
          before: data.before ?? null,
          after: data.after ?? null,
          best: data.best ?? null,
          vsBest: data.vsBest ?? null,
          focusRegion: data.focusRegion ?? null,
          pinned: false,
        },
      };
    }),

  toggleLossHeatmap: (nodeId, data) =>
    set((s) => {
      if (!data || !data.delta.length) return { lossHeatmap: null };
      const sameRegion =
        (s.lossHeatmap?.focusRegion?.area ?? null) === (data.focusRegion?.area ?? null) &&
        (s.lossHeatmap?.focusRegion?.quadrant ?? null) === (data.focusRegion?.quadrant ?? null);
      if (s.lossHeatmap?.pinned && s.lossHeatmap.nodeId === nodeId && sameRegion) {
        return { lossHeatmap: null };
      }
      return {
        lossHeatmap: {
          nodeId,
          mode: s.lossHeatmap?.pinned && s.lossHeatmap.nodeId === nodeId ? s.lossHeatmap.mode : "delta",
          delta: data.delta,
          before: data.before ?? null,
          after: data.after ?? null,
          best: data.best ?? null,
          vsBest: data.vsBest ?? null,
          focusRegion: data.focusRegion ?? null,
          pinned: true,
        },
      };
    }),

  setLossHeatmapMode: (mode) =>
    set((s) => (s.lossHeatmap ? { lossHeatmap: { ...s.lossHeatmap, mode } } : {})),

  clearLossHeatmap: () => set({ lossHeatmap: null }),

  setUnsettledHighlight: (unsettledHighlight) => set({ unsettledHighlight }),

  setShapeHighlight: (shapeHighlight) => set({ shapeHighlight }),

  startInterview: async () => {
    if (!isCoachEnabled()) return;
    const kaStore = useKaTrainStore.getState();
    const gs = kaStore.gameState;
    if (!gs) return;

    cancelCoachRetries();
    clearEvaluationQueue();
    void get().stopSpeech();

    // Resume the stashed interview for this game instead of wiping previous answers & summary.
    const existing = get().interview;
    if (existing && get().interviewGameId === gs.game_id && existing.items.length > 0) {
      const prevHintsOverlay = kaStore.overlays.hints;
      if (prevHintsOverlay) kaStore.setOverlay("hints", false);
      set({
        tab: "coach",
        pinnedCard: null,
        guessMode: false,
        interviewOpen: true,
        interview: { ...existing, prevHintsOverlay },
      });
      if (existing.currentIndex < existing.items.length) {
        await get().goToInterviewItem(existing.currentIndex, existing.viewingBefore);
      }
      return;
    }

    // Try restoring persisted interview progress from ~/.katrain/history/reviews/<game_id>.json
    try {
      const savedRes = await kaStore.rpc<{ review?: Partial<InterviewState> | null }>("history_load_review", {
        game_id: gs.game_id,
      });
      const saved = savedRes?.review;
      if (saved && Array.isArray(saved.items) && saved.items.length > 0) {
        const prevHintsOverlay = kaStore.overlays.hints;
        if (prevHintsOverlay) kaStore.setOverlay("hints", false);
        const restoredItems: InterviewItem[] = saved.items.map((it) => ({
          ...it,
          evidence: null,
          loading: false,
        }));
        const restored: InterviewState = {
          sideFilter: saved.sideFilter ?? "student",
          allMistakes: Array.isArray(saved.allMistakes) ? saved.allMistakes : [],
          items: restoredItems,
          currentIndex: typeof saved.currentIndex === "number" ? saved.currentIndex : 0,
          viewingBefore: Boolean(saved.viewingBefore),
          prevHintsOverlay,
          scanning: false,
          scanStartedAt: null,
          scanCompleted: Boolean(saved.scanCompleted),
          summary: saved.summary ?? null,
          summaryBrightSpot: saved.summaryBrightSpot ?? null,
          summaryRootCause: saved.summaryRootCause ?? null,
          actionRule: saved.actionRule ?? null,
          recommendedIntent: saved.recommendedIntent ?? null,
          summaryLoading: false,
          savingProblems: false,
          savedCount: Number(saved.savedCount ?? 0),
        };
        set({
          tab: "coach",
          pinnedCard: null,
          guessMode: false,
          interviewOpen: true,
          interviewGameId: gs.game_id,
          interview: restored,
        });
        if (restored.currentIndex < restored.items.length) {
          await get().goToInterviewItem(restored.currentIndex, restored.viewingBefore);
        }
        return;
      }
    } catch {
      /* fall through to fresh interview */
    }

    await get().restartInterview();
  },

  restartInterview: async () => {
    if (!isCoachEnabled()) return;
    const kaStore = useKaTrainStore.getState();
    const gs = kaStore.gameState;
    if (!gs) return;

    cancelCoachRetries();
    clearEvaluationQueue();
    void get().stopSpeech();

    const prevHintsOverlay = get().interviewOpen
      ? (get().interview?.prevHintsOverlay ?? kaStore.overlays.hints)
      : kaStore.overlays.hints;
    const res = await kaStore.rpc<{
      mistakes?: {
        node_id: string;
        move_number: number;
        player: "B" | "W";
        move: string;
        best_move: string | null;
        points_lost: number;
      }[];
    }>("get_game_report", {});

    const parentMap = new Map<string, string | null>();
    for (const n of kaStore.moveTree?.nodes || []) {
      parentMap.set(n.id, n.parent_id ?? null);
    }

    const allMistakes: RawInterviewMistake[] = (res.mistakes || []).map((m) => ({
      nodeId: m.node_id,
      parentNodeId: parentMap.get(m.node_id) ?? null,
      moveNumber: m.move_number,
      player: m.player,
      played: m.move,
      best: m.best_move,
      pointsLost: Math.abs(m.points_lost),
    }));

    const studentColor = resolveInterviewStudentColor(gs);
    const defaultSide: InterviewSideFilter = studentColor ? "student" : "both";
    const items = pickTurningPoints(allMistakes, defaultSide, studentColor);

    // Pick 1 standout good move by the student (move >= 4, points_lost <= 0.25) so review starts with encouragement.
    let highlightMove: InterviewHighlightMove | null = null;
    const nodeMoveMap = new Map<string, string>();
    for (const n of kaStore.moveTree?.nodes || []) {
      if (n.move?.gtp) nodeMoveMap.set(n.id, n.move.gtp);
    }
    const graphPts = kaStore.graph?.points || [];
    const goodCandidates = graphPts.filter(
      (p) =>
        p.move_number >= 4 &&
        p.points_lost !== null &&
        p.points_lost <= 0.25 &&
        (!studentColor || p.player === studentColor) &&
        Boolean(nodeMoveMap.get(p.node_id))
    );
    if (goodCandidates.length > 0) {
      // Prefer a sharp midgame/late move (lowest loss, then highest move_number in active fighting).
      goodCandidates.sort((a, b) => (a.points_lost ?? 9) - (b.points_lost ?? 9) || b.move_number - a.move_number);
      const bestPt = goodCandidates[0];
      highlightMove = {
        nodeId: bestPt.node_id,
        moveNumber: bestPt.move_number,
        player: bestPt.player,
        move: nodeMoveMap.get(bestPt.node_id) || "",
        pointsLost: Math.max(0, bestPt.points_lost ?? 0),
      };
    }

    // Hide engine hints during interview so the best move is not spoiled before the user answers.
    if (items.length > 0 && prevHintsOverlay) {
      kaStore.setOverlay("hints", false);
    }

    set({
      tab: "coach",
      pinnedCard: null,
      guessMode: false,
      interviewOpen: true,
      interviewGameId: gs.game_id,
      interview: {
        sideFilter: defaultSide,
        allMistakes,
        items,
        highlightMove,
        currentIndex: 0,
        viewingBefore: false,
        prevHintsOverlay,
        scanning: false,
        scanStartedAt: null,
        scanCompleted: false,
        summary: null,
        actionRule: null,
        summaryLoading: false,
        savingProblems: false,
        savedCount: 0,
      },
    });

    if (items.length > 0) {
      await get().goToInterviewItem(0, false);
    }
  },

  scanInterviewGame: async (visits = 100) => {
    const interview = get().interview;
    if (!interview || interview.scanning) return;
    set({
      interview: {
        ...interview,
        scanning: true,
        scanStartedAt: Date.now(),
        scanCompleted: false,
      },
    });
    try {
      await useKaTrainStore.getState().rpc("analyze_extra", {
        mode: "game",
        visits: Math.max(20, visits),
        mistakes_only: false,
      });
    } catch {
      set((s) => (s.interview ? { interview: { ...s.interview, scanning: false } } : {}));
    }
  },

  stopInterviewScan: async () => {
    await useKaTrainStore.getState().rpc("analyze_extra", { mode: "stop" }).catch(() => {});
    await get().reloadInterviewAfterScan();
  },

  reloadInterviewAfterScan: async () => {
    const interview = get().interview;
    const kaStore = useKaTrainStore.getState();
    const gs = kaStore.gameState;
    if (!interview || !gs) return;

    const res = await kaStore.rpc<{
      mistakes?: {
        node_id: string;
        move_number: number;
        player: "B" | "W";
        move: string;
        best_move: string | null;
        points_lost: number;
      }[];
    }>("get_game_report", {});

    const parentMap = new Map<string, string | null>();
    for (const n of kaStore.moveTree?.nodes || []) {
      parentMap.set(n.id, n.parent_id ?? null);
    }

    const allMistakes: RawInterviewMistake[] = (res.mistakes || []).map((m) => ({
      nodeId: m.node_id,
      parentNodeId: parentMap.get(m.node_id) ?? null,
      moveNumber: m.move_number,
      player: m.player,
      played: m.move,
      best: m.best_move,
      pointsLost: Math.abs(m.points_lost),
    }));

    const studentColor = resolveInterviewStudentColor(gs);
    const items = pickTurningPoints(allMistakes, interview.sideFilter, studentColor);
    if (items.length > 0 && kaStore.overlays.hints) {
      kaStore.setOverlay("hints", false);
    }

    set({
      interview: {
        ...interview,
        allMistakes,
        items,
        currentIndex: 0,
        viewingBefore: false,
        scanning: false,
        scanStartedAt: null,
        scanCompleted: true,
      },
    });

    if (items.length > 0) {
      await get().goToInterviewItem(0, false);
    }
  },

  selectInterviewSide: async (sideFilter) => {
    const interview = get().interview;
    const gs = useKaTrainStore.getState().gameState;
    if (!interview || !gs) return;
    const studentColor = resolveInterviewStudentColor(gs);
    const items = pickTurningPoints(interview.allMistakes, sideFilter, studentColor);
    set({
      guessMode: false,
      interview: {
        ...interview,
        sideFilter,
        items,
        currentIndex: 0,
        viewingBefore: false,
        summary: null,
        actionRule: null,
      },
    });
    if (items.length > 0) {
      await get().goToInterviewItem(0, false);
    } else {
      useKaTrainStore.getState().setHighlightedCoord(null);
    }
  },

  goToInterviewItem: async (index, viewBefore = false) => {
    const interview = get().interview;
    if (!interview) return;
    if (index < 0 || index >= interview.items.length) {
      set({ guessMode: false, interview: { ...interview, currentIndex: interview.items.length } });
      useKaTrainStore.getState().setHighlightedCoord(null);
      return;
    }
    const item = interview.items[index];
    const targetNodeId = viewBefore && item.parentNodeId ? item.parentNodeId : item.nodeId;
    set({
      guessMode: false,
      interview: {
        ...interview,
        currentIndex: index,
        viewingBefore: Boolean(viewBefore && item.parentNodeId),
      },
    });
    await useKaTrainStore.getState().rpc("navigate", { action: "node", node_id: targetNodeId });
    useKaTrainStore.getState().setHighlightedCoord(!viewBefore && item.played ? item.played : null);

    // If already explained, project its PV onto the board when looking at the decision point.
    if (item.phase === "explained" && item.pv.length) {
      set({
        card: {
          id: `interview-${item.nodeId}`,
          nodeId: targetNodeId,
          moveNumber: item.moveNumber,
          player: item.player,
          severity: "speak",
          tone: "blunder",
          reason: "interview",
          pointsLost: item.pointsLost,
          winrate: [null, null],
          score: [null, null],
          bestMove: item.best,
          pv: item.pv,
          evidence: item.evidence,
          say: item.explanation || "",
          refs: [],
          violations: [],
          streaming: false,
        },
      });
    } else {
      set({ card: null, pinnedCard: null });
    }
  },

  setInterviewReason: async (index, reason, note = "") => {
    const interview = get().interview;
    if (!interview || !interview.items[index]) return;
    const item = interview.items[index];
    const trimmedNote = note.trim();
    const skipRetry = reason === "unsure" && !trimmedNote;
    const nextItems = interview.items.map((it, i) =>
      i === index
        ? {
            ...it,
            reason,
            note: trimmedNote,
            phase: skipRetry ? ("explained" as const) : ("retry" as const),
            saveToProblems:
              reason === "attack" ||
              reason === "follow_opponent" ||
              reason === "unsure" ||
              reason === "missed_tactics" ||
              reason === "no_better_idea" ||
              it.saveToProblems,
          }
        : it
    );
    set({ interview: { ...interview, items: nextItems } });
    persistInterviewToDisk({ ...interview, items: nextItems }, get().interviewGameId, "in_progress");
    if (skipRetry) {
      await get().explainInterviewItem(index);
      return;
    }
    // Position board right BEFORE the mistake so the user can inspect and optionally retry.
    if (item.parentNodeId) {
      await get().goToInterviewItem(index, true);
    }
    // Warm up evidence pack in background so guessing or explaining is immediate.
    if (!item.evidence) {
      useKaTrainStore
        .getState()
        .rpc<{ evidence: EvidencePack }>("coach_evidence", {
          node_id: item.nodeId,
          lang: coachLang(),
          max_chars: coachMaxChars(),
          mode: "instant",
          student_color: coachStudentColor(),
        })
        .then((res) => {
          set((s) => {
            if (!s.interview) return {};
            const items = s.interview.items.map((it, i) =>
              i === index
                ? { ...it, evidence: res.evidence, pv: res.evidence?.best?.pv ?? it.pv }
                : it
            );
            return { interview: { ...s.interview, items } };
          });
        })
        .catch(() => {});
    }
  },

  startInterviewRetry: async (index) => {
    const interview = get().interview;
    if (!interview || !interview.items[index]) return;
    const item = interview.items[index];
    if (item.parentNodeId) {
      await get().goToInterviewItem(index, true);
    }
    set({ guessMode: true });
  },

  explainInterviewItem: async (index) => {
    const interview = get().interview;
    if (!interview || !interview.items[index]) return;
    const item = interview.items[index];
    const reasonMeta = INTERVIEW_REASONS.find((r) => r.id === item.reason);

    set((s) => {
      if (!s.interview) return {};
      const items = s.interview.items.map((it, i) =>
        i === index ? { ...it, phase: "explained" as const, loading: true } : it
      );
      return { guessMode: false, interview: { ...s.interview, items } };
    });

    if (item.parentNodeId) {
      await useKaTrainStore.getState().rpc("navigate", { action: "node", node_id: item.parentNodeId });
      set((s) => (s.interview ? { interview: { ...s.interview, viewingBefore: true } } : {}));
    }
    useKaTrainStore.getState().setHighlightedCoord(item.best || item.played || null);

    let evidence = item.evidence;
    if (!evidence) {
      try {
        const res = await useKaTrainStore.getState().rpc<{ evidence: EvidencePack }>("coach_evidence", {
          node_id: item.nodeId,
          lang: coachLang(),
          max_chars: coachMaxChars(),
          mode: "instant",
          student_color: coachStudentColor(),
        });
        evidence = res.evidence;
      } catch {
        evidence = null;
      }
    }

    const bestMove = evidence?.best?.move ?? item.best;
    const pv = evidence?.best?.pv ?? item.pv ?? [];
    const t = useKaTrainStore.getState().t;
    const fallbackText = bestMove
      ? t(
          "coach:interview-fallback-with-best",
          { move: item.moveNumber, played: item.played || "—", loss: item.pointsLost.toFixed(1), best: bestMove },
          `Move ${item.moveNumber} at ${item.played || "—"} lost ${item.pointsLost.toFixed(1)} pts; engine top choice is ${bestMove}.`
        )
      : t(
          "coach:interview-fallback-no-best",
          { move: item.moveNumber, played: item.played || "—", loss: item.pointsLost.toFixed(1) },
          `Move ${item.moveNumber} at ${item.played || "—"} lost ${item.pointsLost.toFixed(1)} pts.`
        );

    let explanation = fallbackText;
    const settings = useSettingsStore.getState();
    if (settings.llm.apiKey && evidence) {
      const guessPart = item.guess
        ? `刚刚重找时学生点了 ${item.guess}（判定：${
            item.guessVerdict === "exact" ? "命中最佳" : item.guessVerdict === "close" ? "接近" : "未命中"
          }）。`
        : "学生选择直接看老师拆解。";
      const notePart = item.note ? `学生补充说：“${item.note}”。` : "";
      const thoughtDesc =
        item.reason === "custom" && item.note
          ? `学生自己描述当时的想法是：“${item.note}”`
          : `学生当时的想法是：${reasonMeta?.promptDesc || "未说明"}。${notePart}`;
      const question =
        `复盘转折点（第 ${item.moveNumber} 手，${item.player === "B" ? "黑" : "白"}下 ${item.played}，亏 ${item.pointsLost.toFixed(1)} 目）。` +
        `${thoughtDesc}${guessPart}` +
        `请针对学生的想法给出 2–3 句通俗具体的围棋纠偏，讲清为什么 ${bestMove || "最佳点"} 更好，并给一句下次记住的要点。`;
      try {
        const reply = await get().runScene("interview", evidence, { nodeId: item.nodeId, question });
        if (reply?.say) explanation = reply.say;
      } catch {
        /* keep fallback */
      }
    }

    const displayNodeId = item.parentNodeId ?? item.nodeId;
    set((s) => {
      if (!s.interview) return {};
      const items = s.interview.items.map((it, i) =>
        i === index
          ? {
              ...it,
              phase: "explained" as const,
              evidence,
              best: bestMove,
              pv,
              explanation,
              loading: false,
            }
          : it
      );
      return {
        interview: { ...s.interview, items },
        card: {
          id: `interview-${item.nodeId}`,
          nodeId: displayNodeId,
          moveNumber: item.moveNumber,
          player: item.player,
          severity: "speak",
          tone: "blunder",
          reason: "interview",
          pointsLost: item.pointsLost,
          winrate: [null, null],
          score: [null, null],
          bestMove: bestMove ?? null,
          pv,
          evidence,
          say: explanation,
          refs: [],
          violations: [],
          streaming: false,
        },
      };
    });
    get().autoSpeak(explanation);
    // Feed reviewed mistakes back into Coach Profile (covers Zen / coach-off games).
    void useKaTrainStore.getState().rpc("coach_record_event", { node_id: item.nodeId }).catch(() => undefined);
    const latest = get().interview;
    const gid = get().interviewGameId ?? useKaTrainStore.getState().gameState?.game_id ?? null;
    if (latest && gid) {
      const allExplained = latest.items.every((it) => it.phase === "explained");
      void useKaTrainStore
        .getState()
        .rpc("history_save_review", {
          game_id: gid,
          review: {
            sideFilter: latest.sideFilter,
            allMistakes: latest.allMistakes,
            items: latest.items.map(({ evidence: _ev, loading: _ld, ...rest }) => rest),
            currentIndex: latest.currentIndex,
            viewingBefore: latest.viewingBefore,
            scanCompleted: latest.scanCompleted,
            summary: latest.summary,
            actionRule: latest.actionRule,
            savedCount: latest.savedCount,
            review_status: allExplained ? "reviewed" : "in_progress",
          },
        })
        .then(() => void get().refreshHistoryCount())
        .catch(() => undefined);
    }
  },

  toggleInterviewSaveProblem: (index) => {
    set((s) => {
      if (!s.interview) return {};
      const items = s.interview.items.map((it, i) =>
        i === index ? { ...it, saveToProblems: !it.saveToProblems } : it
      );
      return { interview: { ...s.interview, items } };
    });
    persistInterviewToDisk(get().interview, get().interviewGameId);
  },

  saveInterviewProblems: async () => {
    const interview = get().interview;
    if (!interview || interview.savingProblems) return;
    const targets = interview.items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => item.saveToProblems && !item.savedProblem);
    if (!targets.length) return;

    set((s) => (s.interview ? { interview: { ...s.interview, savingProblems: true } } : {}));
    let newlySaved = 0;
    const savedIds = new Set<string>();
    for (const { item } of targets) {
      try {
        const res = await useKaTrainStore.getState().rpc<{ problems?: unknown[] }>("coach_generate_problems", {
          from_game: false,
          node_id: item.nodeId,
          min_points_lost: 0,
          limit: 1,
        });
        if (res.problems && res.problems.length > 0) {
          newlySaved += res.problems.length;
          savedIds.add(item.nodeId);
        }
      } catch {
        /* continue saving remaining items */
      }
    }
    set((s) => {
      if (!s.interview) return {};
      const items = s.interview.items.map((it) =>
        savedIds.has(it.nodeId) ? { ...it, savedProblem: true } : it
      );
      return {
        interview: {
          ...s.interview,
          items,
          savingProblems: false,
          savedCount: s.interview.savedCount + newlySaved,
        },
      };
    });
    void get().refreshProblemCount();
    persistInterviewToDisk(get().interview, get().interviewGameId);
  },

  restoreCoachSession: async (gameId: string) => {
    if (!gameId) return;
    try {
      const res = await useKaTrainStore
        .getState()
        .rpc<{
          session?: {
            history?: Record<string, CoachCard>;
            seenNodes?: Record<string, number>;
            spoken?: number;
            praiseSpoken?: number;
          } | null;
        }>("history_load_coach", { game_id: gameId });
      const session = res?.session;
      if (!session || useKaTrainStore.getState().gameState?.game_id !== gameId) return;
      const loadedHistory = session.history && typeof session.history === "object" ? session.history : {};
      if (Object.keys(loadedHistory).length === 0) return;

      // Remap persisted nodeIds (from a previous session's monotonic counter) onto the
      // live node IDs in the currently loaded game tree by matching moveNumber (+ player).
      const ktState = useKaTrainStore.getState();
      const liveNodes = ktState.moveTree?.nodes ?? [];
      const liveGraphPoints = ktState.graph?.points ?? [];
      const liveIdSet = new Set(liveNodes.map((n) => n.id));
      const resolveLiveNodeId = (card: CoachCard): string | null => {
        if (card.nodeId && liveIdSet.has(card.nodeId)) return card.nodeId;
        const graphMatch =
          liveGraphPoints.find((p) => p.move_number === card.moveNumber && (!card.player || p.player === card.player)) ||
          liveGraphPoints.find((p) => p.move_number === card.moveNumber);
        if (graphMatch?.node_id) return graphMatch.node_id;
        const treeMatch =
          liveNodes.find((n) => n.is_main_branch && n.depth === card.moveNumber) ||
          liveNodes.find((n) => n.depth === card.moveNumber);
        return treeMatch?.id ?? card.nodeId;
      };

      const remappedHistory: Record<string, CoachCard> = {};
      const oldToNewId = new Map<string, string>();
      for (const [oldKey, rawCard] of Object.entries(loadedHistory)) {
        if (!rawCard || typeof rawCard !== "object") continue;
        const liveId = resolveLiveNodeId(rawCard);
        if (!liveId) continue;
        oldToNewId.set(oldKey, liveId);
        if (rawCard.nodeId) oldToNewId.set(rawCard.nodeId, liveId);
        remappedHistory[liveId] = { ...rawCard, nodeId: liveId };
      }

      const remappedSeen: Record<string, number> = {};
      for (const [seenKey, val] of Object.entries(session.seenNodes || {})) {
        const sep = seenKey.indexOf(":");
        if (sep > 0) {
          const oldNid = seenKey.slice(0, sep);
          const suffix = seenKey.slice(sep);
          const mapped = oldToNewId.get(oldNid) ?? oldNid;
          remappedSeen[`${mapped}${suffix}`] = val;
        } else {
          remappedSeen[oldToNewId.get(seenKey) ?? seenKey] = val;
        }
      }

      hydratingCoachSession = true;
      try {
        set((s) => ({
          history: { ...remappedHistory, ...s.history },
          seenNodes: { ...remappedSeen, ...s.seenNodes },
          spoken: Math.max(s.spoken, Number(session.spoken ?? 0)),
          praiseSpoken: Math.max(s.praiseSpoken, Number(session.praiseSpoken ?? 0)),
        }));
        const curNodeId = useKaTrainStore.getState().gameState?.current_node_id ?? null;
        if (curNodeId && !get().interviewOpen) {
          get().syncNode(curNodeId);
        }
      } finally {
        hydratingCoachSession = false;
      }
    } catch {
      /* ignore when disconnected */
    }
  },

  refreshProblemCount: async () => {
    try {
      const res = await useKaTrainStore.getState().rpc<{ total?: number; problems?: unknown[] }>("coach_problems_list", {
        due_only: false,
        limit: 1,
      });
      set({ problemCount: res.total ?? res.problems?.length ?? 0 });
    } catch {
      /* ignore when disconnected */
    }
  },

  refreshHistoryCount: async () => {
    try {
      const res = await useKaTrainStore.getState().rpc<{ unreviewed_count?: number }>("history_list", {
        limit: 1,
      });
      set({ unreviewedHistoryCount: Number(res?.unreviewed_count ?? 0) });
    } catch {
      /* ignore when disconnected */
    }
  },

  finishInterview: async (forceRegenerate = false) => {
    const interview = get().interview;
    if (!interview) return;
    const total = interview.items.reduce((sum, item) => sum + item.pointsLost, 0);
    const counts = new Map<InterviewReasonId, number>();
    for (const item of interview.items) {
      if (item.reason) counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1);
    }
    const sortedReasons = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const topReason = sortedReasons[0]?.[0] ?? null;
    const recommendedIntent: "save_or_capture" | "connect_or_cut" | "life_and_weak_groups" | "territory" =
      topReason === "big_place" || topReason === "direction"
        ? "territory"
        : topReason === "defend" || topReason === "defensive"
          ? "life_and_weak_groups"
          : topReason === "follow_opponent" || topReason === "no_better_idea"
            ? "connect_or_cut"
            : "save_or_capture";

    const t = useKaTrainStore.getState().t;
    const reasonSummary = sortedReasons
      .map(
        ([id, n]) =>
          `${t(`coach:reason-${id}-label`, undefined, INTERVIEW_REASONS.find((r) => r.id === id)?.label ?? id)} ×${n}`
      )
      .join(", ");
    const retried = interview.items.filter((it) => it.guess !== null);
    const exactCount = retried.filter((it) => it.guessVerdict === "exact").length;
    const localSummary =
      t(
        "coach:interview-summary-base",
        { count: interview.items.length, total: total.toFixed(1) },
        `Reviewed ${interview.items.length} turning point(s) totaling ${total.toFixed(1)} pts lost`
      ) +
      (reasonSummary
        ? t("coach:interview-summary-reasons", { reasons: reasonSummary }, `; main causes: ${reasonSummary}`)
        : "") +
      (retried.length
        ? t(
            "coach:interview-summary-retried",
            { exact: exactCount, total: retried.length },
            `; retries found best ${exactCount}/${retried.length}`
          )
        : "");

    useKaTrainStore.getState().setHighlightedCoord(null);

    // If a summary already exists and caller did not explicitly request regeneration, show it immediately.
    const hasExisting = Boolean(interview.actionRule || interview.summaryRootCause);
    if (hasExisting && !forceRegenerate) {
      set({
        guessMode: false,
        interview: {
          ...interview,
          currentIndex: interview.items.length,
          summary: localSummary,
          recommendedIntent: interview.recommendedIntent ?? recommendedIntent,
          summaryLoading: false,
        },
      });
      return;
    }

    set({
      guessMode: false,
      interview: {
        ...interview,
        currentIndex: interview.items.length,
        summary: localSummary,
        recommendedIntent,
        summaryLoading: Boolean(useSettingsStore.getState().llm.apiKey),
      },
    });

    // Record any not-yet-explained turning points into Coach Profile so Zen/coach-off games still update radar & trends.
    for (const item of interview.items) {
      if (item.phase !== "explained") {
        void useKaTrainStore.getState().rpc("coach_record_event", { node_id: item.nodeId }).catch(() => undefined);
      }
    }

    const persistFinal = (
      brightSpot: string | null,
      rootCause: string | null,
      actionRule: string | null
    ) => {
      const latest = get().interview;
      const gid = get().interviewGameId ?? useKaTrainStore.getState().gameState?.game_id ?? null;
      if (!latest || !gid) return;
      void useKaTrainStore
        .getState()
        .rpc("history_save_review", {
          game_id: gid,
          review: {
            sideFilter: latest.sideFilter,
            allMistakes: latest.allMistakes,
            items: latest.items.map(({ evidence: _ev, loading: _ld, ...rest }) => rest),
            currentIndex: latest.currentIndex,
            viewingBefore: latest.viewingBefore,
            scanCompleted: latest.scanCompleted,
            summary: latest.summary,
            summaryBrightSpot: brightSpot,
            summaryRootCause: rootCause,
            actionRule,
            recommendedIntent: latest.recommendedIntent ?? recommendedIntent,
            savedCount: latest.savedCount,
            review_status: "reviewed",
          },
        })
        .then(() => void get().refreshHistoryCount())
        .catch(() => undefined);
    };

    const settings = useSettingsStore.getState();
    if (!settings.llm.apiKey) {
      persistFinal(interview.summaryBrightSpot ?? null, interview.summaryRootCause ?? null, interview.actionRule ?? null);
      return;
    }
    try {
      const anchorNodeId = interview.items[0]?.nodeId ?? null;
      const evidenceRes = await useKaTrainStore.getState().rpc<{ evidence: EvidencePack }>("coach_evidence", {
        node_id: anchorNodeId,
        lang: coachLang(),
        max_chars: coachMaxChars(),
        mode: "instant",
        student_color: coachStudentColor(),
      });
      const detailLines = interview.items
        .map((it) => {
          const rLabel =
            it.reason === "custom"
              ? "自述"
              : (INTERVIEW_REASONS.find((r) => r.id === it.reason)?.label ?? "未标注");
          const noteSeg = it.note ? `, 原话:"${it.note}"` : "";
          const retrySeg = it.guess
            ? `, 重找:${it.guess}(${it.guessVerdict === "exact" ? "命中" : it.guessVerdict === "close" ? "接近" : "未中"})`
            : "";
          return `第${it.moveNumber}手(${it.played}→最佳${it.best ?? "?"}, 亏${it.pointsLost.toFixed(1)}目, 思路:${rLabel}${noteSeg}${retrySeg})`;
        })
        .join("；");
      const question =
        `本局全盘复盘总结（面向围棋初学者，采用单点习惯聚焦 + If-Then 执行意图法）：${localSummary}。全部转折点：${detailLines}。` +
        `请站在整盘复盘的视角提炼共性，不要只讲其中某一手；严格把三段内容写在同一行字符串里（不要换行），按以下标签格式输出，大白话、简洁有温度：` +
        `【亮点】1句肯定本局整体的积极表现或重找亮点（不要堆砌坐标）` +
        `【症结】1-2句从全部转折点里提炼1个最核心的共性习惯问题（结合学生原话，用围棋通用概念讲清为什么亏，最多顺带提1处例子）` +
        `【口诀】当……时，先……（不超过24字，必须是下一盘任何局面都能直接照做的通用检查习惯！严禁出现任何棋盘坐标如D8/F2/Q16，也严禁出现“第几手”！好例子：“当想提对方小卒时，先扫一眼全局有没有更大的空或急所。” / “当想动手进攻吃子时，先数清自己最弱那块棋有几口气。”）`;
      const reply = await get().runScene("interview_summary", evidenceRes.evidence, { question });
      // Defensive cleanup: handle raw JSON fallback or API gateway prefixes before `{"say":"..."}`.
      let raw = (reply?.say || "").trim();
      const lastSayMatch = raw.match(/[\s\S]*"say"\s*:\s*"([\s\S]*)/i);
      if (lastSayMatch) {
        raw = lastSayMatch[1];
      }
      raw = raw
        .replace(/Inappropriate input\/output rejected for security reasons/gi, "")
        .replace(/"\s*,\s*"refs"\s*:[\s\S]*$/i, "")
        .replace(/"\s*\}\s*$/, "")
        .replace(/\\n/g, "\n")
        .replace(/\\"/g, '"')
        .trim();
      // Always take the LAST `【亮点】` in case an upstream stream restarted mid-reply.
      const lastBrightIdx = raw.lastIndexOf("【亮点】");
      if (lastBrightIdx > 0) {
        raw = raw.slice(lastBrightIdx);
      }
      const mBright = raw.match(/【亮点】\s*([\s\S]*?)(?=【症结】|【口诀】|$)/);
      const mCause = raw.match(/【症结】\s*([\s\S]*?)(?=【口诀】|$)/);
      const mRule = raw.match(/【口诀】\s*([\s\S]*?)$/);
      const cleanPart = (s: string | undefined) => (s ? s.replace(/\s+/g, " ").trim() : null) || null;
      const brightSpot = cleanPart(mBright?.[1]);
      const rootCause = cleanPart(mCause?.[1]);
      let rule = cleanPart(mRule?.[1]) || cleanPart(raw);

      // Guardrail: a reusable next-game action rule must NEVER contain board-specific
      // coordinates (e.g. "D8") or move numbers (e.g. "第49手"). Fall back to a universal rule.
      const hasBoardSpecificRef = (text: string | null) =>
        Boolean(text && (/(?<![A-Za-z0-9])[A-HJ-T](?:1[0-9]|[1-9])(?![A-Za-z0-9])/.test(text) || /第\s*\d+\s*手/.test(text)));
      if (!rule || hasBoardSpecificRef(rule)) {
        const byReason: Record<string, number> = {};
        for (const it of interview.items) {
          if (it.reason && it.reason !== "custom") {
            byReason[it.reason] = (byReason[it.reason] ?? 0) + 1;
          }
        }
        const dominantReason = Object.entries(byReason).sort((a, b) => b[1] - a[1])[0]?.[0];
        const fallbackRules: Record<string, string> = {
          save_or_capture: "当想动手吃子或提子时，先数清双方气数并确认全局没有更急的大场。",
          connect_or_cut: "当棋形出现断点时，先判断是否会连累大块被分断，再决定攻守。",
          life_and_weak_groups: "当自己有未安定的弱棋时，先补强做眼，再考虑去别处进攻。",
          territory: "当局部价值不大时，先停三秒看看全局有没有更大的空角或急所。",
          attack: "当想进攻吃对方小棋时，先看自己弱棋安不安全、全局有没有更大处。",
          defend: "当想回头自补时，先确认对手是不是真有威胁，别白白落了后手。",
          missed: "每手落子前先花两秒扫一眼对方上一手，确认有没有打吃或切断威胁。",
        };
        rule =
          (recommendedIntent && fallbackRules[recommendedIntent]) ||
          (dominantReason && fallbackRules[dominantReason]) ||
          "落子前先停两秒：先保弱棋和急所，再考虑吃小卒或围大空。";
      }

      set((s) =>
        s.interview
          ? {
              interview: {
                ...s.interview,
                summaryBrightSpot: brightSpot,
                summaryRootCause: rootCause,
                actionRule: rule,
                recommendedIntent,
                summaryLoading: false,
              },
            }
          : {}
      );
      if (rule) get().autoSpeak(rule);
      persistFinal(brightSpot, rootCause, rule);
    } catch {
      set((s) => (s.interview ? { interview: { ...s.interview, summaryLoading: false } } : {}));
      persistFinal(interview.summaryBrightSpot ?? null, interview.summaryRootCause ?? null, interview.actionRule ?? null);
    }
  },

  closeInterview: () => {
    const interview = get().interview;
    if (interview?.prevHintsOverlay) {
      useKaTrainStore.getState().setOverlay("hints", true);
    }
    useKaTrainStore.getState().setHighlightedCoord(null);
    // Keep `interview` stashed in memory for the current game so the user can reopen & review it anytime.
    set({ interviewOpen: false, guessMode: false });
  },

  dismiss: () => {
    get().abortCurrent();
    const { queue } = get();
    if (queue.length) {
      const [next, ...rest] = queue;
      set({ card: next, pinnedCard: null, queue: rest });
    } else {
      set({ card: null, pinnedCard: null });
    }
  },

  muteGame: () => {
    for (const controller of continuationAborts.values()) controller.abort();
    continuationAborts.clear();
    clearEvaluationQueue();
    set({
      muted: true,
      card: null,
      pinnedCard: null,
      coachHold: { ...IDLE_COACH_HOLD },
      queue: [],
      guessMode: false,
      socratic: null,
      socraticByNode: {},
    });
  },

  resetGame: () => {
    for (const controller of continuationAborts.values()) controller.abort();
    continuationAborts.clear();
    cancelCoachRetries();
    clearEvaluationQueue();
    set({
      card: null,
      pinnedCard: null,
      coachHold: { ...IDLE_COACH_HOLD },
      history: {},
      queue: [],
      spoken: 0,
      praiseSpoken: 0,
      muted: false,
      seenNodes: {},
      attempts: {},
      lastVerdict: null,
      lastTriggerNode: null,
      tokensUsed: 0,
      guessMode: false,
      socratic: null,
      socraticByNode: {},
      askMenu: null,
      boardPvOverride: null,
      lossHeatmap: null,
      unsettledHighlight: null,
      shapeHighlight: null,
      interview: null,
      interviewOpen: false,
      interviewGameId: null,
      lastThreatMove: -99,
    });
  },

  evaluate: async (nodeId) => {
    const { llm, coach } = useSettingsStore.getState();
    const state = get();
    const hasKey = Boolean(llm.apiKey);
    // Without a key the coach still marks mistakes and shows the template line,
    // it just never talks to a model (plan §8.2 case 3: offline degradation).
    // NOTE: `busy` is handled below, not here — dropping the call outright meant the
    // student's move was often discarded while the opponent's reply was being evaluated.
    if (!isCoachEnabled() || state.muted || state.interviewOpen) {
      void get().releaseCoachHold(
        state.interviewOpen ? "interview" : !isCoachEnabled() ? "coach_off" : "muted",
        nodeId
      );
      return;
    }
    if (hasKey && state.tokensUsed > llm.dailyTokenBudget) {
      void get().releaseCoachHold("budget", nodeId);
      return;
    }
    const gameState = useKaTrainStore.getState().gameState;
    if (!gameState || gameState.contributing) {
      void get().releaseCoachHold("no-game", nodeId);
      return;
    }
    const key = nodeId || "current";
    // A new node means the user should see the newest verdict immediately, even if it turns
    // out to be a marker/silent verdict and no LLM call follows.
    set({ tab: "coach" });
    if (state.seenNodes[key]) {
      // A repeated hold (undo / late toggle) must not stall just because this move was
      // judged before. Reuse a saved remark as the confirmation point; otherwise release.
      const saved = cardForNode(get(), nodeId);
      if (saved?.say) get().markCoachHoldReady(nodeId, saved);
      else void get().releaseCoachHold("already-seen", nodeId);
      return;
    }

    let evidence: EvidencePack;
    try {
      const res = await useKaTrainStore.getState().rpc<{ evidence: EvidencePack }>("coach_evidence", {
        node_id: nodeId || null,
        lang: coachLang(),
        mode: coach.mode,
        max_chars: coachMaxChars(),
        sensitivity: coach.sensitivity,
        spoken: state.spoken,
        max_per_game: coach.maxPerGame,
        student_color: coachStudentColor(),
        praise_spoken: state.praiseSpoken,
        max_praise: coach.maxPraisePerGame,
        praise_enabled: coach.praiseEnabled,
      });
      evidence = res.evidence;
    } catch {
      void get().releaseCoachHold("error", nodeId);
      return;
    }
    if (!evidence || evidence.error) {
      void get().releaseCoachHold("error", nodeId);
      return;
    }

    const moment = evidence.moment;
    if (moment.severity === "silent") {
      // A settled verdict: nothing to say about this move. Remember it so we do not re-ask,
      // but also record it so the panel can show "I looked and had nothing to add" instead
      // of looking broken.
      set((s) => ({
        seenNodes: { ...s.seenNodes, [key]: 1 },
        // Drop a leftover "still thinking" card for this same move: it can never resolve to
        // anything now, and its spinner would keep running forever.
        card: shouldClearCard(moment.severity, s.card, nodeId) ? null : s.card,
        lastVerdict: {
          moveNumber: moment.move_number,
          pointsLost: moment.points_lost,
          reason: moment.reason,
          severity: moment.severity,
          at: Date.now(),
        },
      }));
      // No verdict means nothing to read: never make the AI wait on an empty card.
      void get().releaseCoachHold("silent", nodeId);
      return;
    }

    // "The engine has not finished thinking" is NOT a verdict. Retry a bounded number of
    // times with backoff, then settle: an endless spinner is worse than an honest "I could
    // not get a reliable read on this move".
    const retryable = moment.retryable || moment.reason === "analysis-incomplete";
    const attempt = (state.attempts[key] ?? 0) + 1;
    const delay = nextRetryDelay(attempt);
    const willRetry = retryable && delay !== null;

    const isOpponentRemark = moment.by === "opponent" || moment.tone === "threat" || moment.tone === "opportunity";
    const commentOnOpponent = useSettingsStore.getState().coach.commentOnOpponent;
    const effectiveSeverity =
      moment.severity === "speak" && isOpponentRemark && !commentOnOpponent ? "marker" : moment.severity;
    const cardBest = isOpponentRemark ? (evidence.continuation ?? evidence.best) : evidence.best;

    const baseCard: CoachCard = {
      id: `${Date.now()}-${moment.move_number}`,
      nodeId,
      moveNumber: moment.move_number,
      player: moment.player,
      severity: effectiveSeverity,
      tone: moment.tone ?? "neutral",
      reason: moment.reason,
      pointsLost: moment.points_lost,
      winrate: moment.winrate,
      score: moment.score,
      bestMove: cardBest?.move ?? null,
      // A marker card must not leak the answer: the board draws card.pv as a variation.
      pv: effectiveSeverity === "marker" ? [] : (cardBest?.pv ?? []),
      evidence,
      say: "",
      refs: [],
      violations: [],
      streaming: false,
      pending: willRetry,
    };
    if (effectiveSeverity === "marker") {
      // Route through showCardFor: a marker produced by a late retry for a move the user has
      // already left must not replace the card they are currently reading.
      showCardFor(baseCard, nodeId);
      set((s) => ({
        lastTriggerNode: nodeId,
        attempts: { ...s.attempts, [key]: attempt },
        // Only lock the node once we have stopped retrying.
        seenNodes: willRetry ? s.seenNodes : { ...s.seenNodes, [key]: 1 },
        lastVerdict: {
          moveNumber: moment.move_number,
          pointsLost: moment.points_lost,
          reason: moment.reason,
          severity: effectiveSeverity,
          at: Date.now(),
        },
      }));
      if (willRetry && delay !== null) {
        scheduleRetry(nodeId, delay);
      } else {
        // Markers are visual-only verdicts and never call the LLM. Do not park the AI behind
        // them: file the card, then release the gate immediately.
        void get().releaseCoachHold("auto-marker", nodeId);
        if (!retryable) {
          void useKaTrainStore.getState().rpc("coach_record_event", { node_id: nodeId }).catch(() => undefined);
        }
      }
      return;
    }

    set((s) => ({ seenNodes: { ...s.seenNodes, [key]: 1 } }));
    // Any noteworthy move is remembered for the profile / problems (P5).
    void useKaTrainStore.getState().rpc("coach_record_event", { node_id: nodeId }).catch(() => undefined);

    if (!hasKey) {
      // No API key: keep the marker and the numeric template line, never call a model.
      const line = offlineLine(evidence, coachLang());
      const card = { ...baseCard, say: line, streaming: false };
      showCardFor(card, nodeId);
      // Offline template: no model call, so nothing to wait for.
      void get().releaseCoachHold("offline", nodeId);
      get().autoSpeak(line);
      return;
    }

    // Praise and threat/opportunity are one-shot remarks: asking a Socratic question first
    // would waste the moment. Only a student blunder goes through "find the move" first.
    if (coach.mode === "ask_first" && moment.tone === "blunder") {
      const stillCurrent = (useKaTrainStore.getState().gameState?.current_node_id ?? null) === nodeId;
      if (stillCurrent) {
        set({ card: baseCard, lastTriggerNode: nodeId });
        get().startSocratic(evidence, nodeId);
        get().markCoachHoldReady(nodeId);
        return;
      }
      // The game moved on before this move was judged, so there is nobody to quiz about it.
      // File the numeric verdict instead of dropping it (a queued move must never be lost).
      const card = { ...baseCard, say: offlineLine(evidence, coachLang()), streaming: false };
      showCardFor(card, nodeId);
      void get().releaseCoachHold("missed-quiz", nodeId);
      return;
    }

    // Only take over the panel for the move you are looking at; a queued move that the game
    // has already moved past still gets judged and filed, just without stealing the panel.
    const currentForCard = useKaTrainStore.getState().gameState?.current_node_id ?? null;
    set({ busy: true, ...(nodeId === currentForCard ? { card: { ...baseCard, streaming: true } } : {}) });
    const scene: CoachScene =
      moment.tone === "praise"
        ? "praise"
        : moment.tone === "threat"
          ? "intent"
          : moment.tone === "opportunity"
            ? "opportunity"
            : "brief";
    const reply = await get().runScene(scene, evidence, { nodeId });
    if (reply) {
      // File the verdict under the move it judges, not under whatever is on the board now:
      // the opponent may have replied while this scene was streaming.
      const finished: CoachCard = {
        ...baseCard,
        say: reply.say,
        ask: reply.ask,
        refs: reply.refs,
        violations: reply.violations,
        streaming: false,
      };
      set((s) => ({
        spoken: s.spoken + 1,
        praiseSpoken: s.praiseSpoken + (moment.tone === "praise" ? 1 : 0),
        lastTriggerNode: nodeId,
      }));
      showCardFor(finished, nodeId);
      get().markCoachHoldReady(nodeId, finished);
      get().autoSpeak(reply.say);
    } else {
      // LLM failure must not leave the AI parked: show the degraded card and release.
      const fallback = cardForNode(get(), nodeId) ?? {
        ...baseCard,
        say: offlineLine(evidence, coachLang()),
        streaming: false,
      };
      showCardFor(fallback, nodeId);
      // LLM failure produced only a degraded line: do not ask the user to confirm it.
      void get().releaseCoachHold("llm-fallback", nodeId);
    }
  },

  explainContinuation: async (nodeId) => {
    if (!isCoachEnabled()) return;
    const state = get();
    const current = useKaTrainStore.getState().gameState?.current_node_id ?? null;
    const targetNodeId = nodeId ?? state.card?.nodeId ?? current;
    const card = cardForNode(state, targetNodeId);
    const evidence = card?.evidence;
    const nextPlan = evidence?.continuation ?? evidence?.best ?? null;
    if (!card || !evidence || !nextPlan?.move) return;
    if (card.followUpLoading) return;

    const key = targetNodeId ?? "current";
    continuationAborts.get(key)?.abort();
    const controller = new AbortController();
    continuationAborts.set(key, controller);

    const t = useKaTrainStore.getState().t;
    const questionLabel =
      evidence.moment.by === "student"
        ? t("coach:continuation-opponent-next", undefined, "How will the opponent respond?")
        : evidence.moment.by === "opponent"
          ? t("coach:continuation-you-next", undefined, "How should I respond next?")
          : t("coach:continuation-next", undefined, "See what comes next");
    const previousSay = card.say;
    const baseChat: ChatTurn[] = card.chat ? [...card.chat] : [];
    const chatWithVerdict: ChatTurn[] =
      previousSay && !baseChat.some((turn) => turn.role === "coach" && turn.text === previousSay)
        ? [...baseChat, { role: "coach", text: previousSay }]
        : baseChat;
    const userTurn: ChatTurn = { role: "user", text: questionLabel };

    const best = nextPlan;
    const suggested = best.pv[1];
    const template = suggested
      ? t(
          "coach:continuation-fallback-two",
          { first: best.move, second: suggested },
          `Next comes ${best.move}, followed by ${suggested}, keeping up the pressure.`
        )
      : t(
          "coach:continuation-fallback-one",
          { first: best.move },
          `Next comes ${best.move}; watch out for the follow-up.`
        );

    const finish = (text: string, refs: string[], violations: string[], fallback: boolean) => {
      if (!isCoachEnabled()) return;
      const nextPlayer: "B" | "W" = evidence.moment.player === "B" ? "W" : "B";
      patchCardEverywhere(targetNodeId, {
        say: text,
        streaming: false,
        question: questionLabel,
        refs,
        violations,
        fallback,
        followUpLoading: false,
        followUpError: null,
        chat: [...chatWithVerdict, userTurn, { role: "coach", text }],
      });
      if (best.pv && best.pv.length > 0) {
        set({
          boardPvOverride: {
            nodeId: targetNodeId,
            pv: best.pv,
            startPlayer: nextPlayer,
            kind: "continuation",
            label: t(
              "coach:continuation-pv-label",
              { color: nextPlayer === "B" ? t("coach:color-black", undefined, "Black") : t("coach:color-white", undefined, "White") },
              `${nextPlayer === "B" ? "Black" : "White"}'s follow-up sequence`
            ),
          },
        });
      }
      get().autoSpeak(text);
    };

    patchCardEverywhere(targetNodeId, {
      say: "",
      streaming: true,
      question: questionLabel,
      ask: undefined,
      followUpLoading: true,
      followUpError: null,
      chat: [...chatWithVerdict, userTurn],
    });

    const settings = useSettingsStore.getState();
    if (!settings.llm.apiKey || state.tokensUsed > settings.llm.dailyTokenBudget) {
      finish(template, [], [], true);
      return;
    }

    try {
      const lang = coachLang();
      const messages = buildCoachMessages({
        scene: "continuation",
        evidence: evidence as unknown as Record<string, unknown>,
        persona: settings.persona(),
        lang,
        studentLevel: inferStudentLevel(),
      });
      let raw = "";
      const result = await chatCompletion(llmConfig("quick"), messages, {
        signal: controller.signal,
        onDelta: (chunk) => {
          if (continuationAborts.get(key) !== controller) return;
          raw += chunk;
          const partial = extractPartialSay(raw);
          if (partial) patchCardEverywhere(targetNodeId, { say: partial, streaming: true });
        },
      });
      if (continuationAborts.get(key) !== controller || !isCoachEnabled()) return;
      if (result.usage?.total_tokens) {
        set((s) => ({ tokensUsed: s.tokensUsed + (result.usage?.total_tokens || 0) }));
      }
      const reply = validateCoachReply(
        result.content || raw,
        evidence,
        lang,
        Math.round(Math.min(100, coachMaxChars()) * langCharMultiplier(lang)),
        1
      );
      finish(reply.say || template, reply.refs, reply.violations, reply.fallback);
    } catch (err) {
      if (continuationAborts.get(key) !== controller || !isCoachEnabled()) return;
      const message = (err as Error).message || "continuation failed";
      patchCardEverywhere(targetNodeId, {
        say: previousSay,
        streaming: false,
        followUpLoading: false,
        followUpError: message.includes("abort")
          ? null
          : useKaTrainStore.getState().t(
              "coach:err-continuation-failed",
              undefined,
              "Follow-up analysis failed; restored previous comment."
            ),
        chat: baseChat,
      });
    } finally {
      if (continuationAborts.get(key) === controller) continuationAborts.delete(key);
    }
  },

  runScene: async (scene, evidence, opts = {}) => {
    const persona = useSettingsStore.getState().persona();
    const lang = coachLang();
    const maxChars = verbosityLimit(persona, scene, evidence.constraints?.max_chars ?? coachMaxChars(), lang);
    const messages = buildCoachMessages({
      scene,
      evidence: evidence as unknown as Record<string, unknown>,
      persona,
      lang,
      question: opts.question,
      subject: opts.subject,
      studentLevel: inferStudentLevel(),
    });
    const controller = new AbortController();
    set({ abort: controller, busy: true });
    let raw = "";

    try {
      const result = await chatCompletion(llmConfig(scene === "explain" || scene === "compare" ? "deep" : "quick"), messages, {
        signal: controller.signal,
        onDelta: (chunk: string) => {
          raw += chunk;
          const partial = extractPartialSay(raw);
          if (partial) {
            // Stream into the card for this move only: a late scene must not paint its text
            // onto a different move's card (that is how verdicts used to get lost).
            set((s) => {
              const target = opts.nodeId === undefined ? (s.card?.nodeId ?? null) : opts.nodeId;
              return s.card && s.card.nodeId === target ? { card: { ...s.card, say: partial, streaming: true } } : {};
            });
          }
        },
      });
      const reply = validateCoachReply(
        result.content || raw,
        evidence,
        lang,
        maxChars,
        sentenceLimit(persona, scene, inferStudentLevel())
      );
      if (result.usage?.total_tokens) {
        set((s) => ({ tokensUsed: s.tokensUsed + (result.usage?.total_tokens || 0) }));
      }
      set({ busy: false, abort: null });
      return reply;
    } catch (err) {
      const message = (err as Error).message || "request failed";
      // Degrade to the numeric template line so the card is still useful offline.
      const fallback = offlineLine(evidence, lang);
      set((s) => {
        const target = opts.nodeId === undefined ? (s.card?.nodeId ?? null) : opts.nodeId;
        return {
          busy: false,
          abort: null,
          card:
            s.card && s.card.nodeId === target
              ? { ...s.card, streaming: false, error: message, say: s.card.say || fallback }
              : s.card,
        };
      });
      return null;
    }
  },

  askPoint: async (moveGtp, nodeId = null) => {
    if (!isCoachEnabled()) return;
    const gameState = useKaTrainStore.getState().gameState;
    const { llm } = useSettingsStore.getState();
    if (!gameState || !llm.apiKey) return;
    const targetNodeId = nodeId ?? gameState.current_node_id ?? null;
    const priorChat = seedNodeChat(get(), targetNodeId);
    const question = useKaTrainStore
      .getState()
      .t("coach:q-how-is-move", { move: moveGtp }, `How is playing at ${moveGtp}?`);
    const userTurn: ChatTurn = { role: "user", text: question };

    const baseAsk: CoachCard = {
      id: `${Date.now()}-ask`,
      nodeId: targetNodeId,
      moveNumber: gameState.move_number,
      player: gameState.next_player,
      severity: "speak",
      tone: "neutral",
      reason: "asked-point",
      pointsLost: null,
      winrate: [null, null],
      score: [null, null],
      bestMove: null,
      pv: [],
      evidence: null,
      say: "",
      refs: [],
      violations: [],
      streaming: true,
      question,
      chat: [...priorChat, userTurn],
    };
    set({
      tab: "coach",
      card: baseAsk,
      pinnedCard: null,
      busy: true,
    });

    try {
      const [evidenceRes, tacticsRes] = await Promise.all([
        useKaTrainStore.getState().rpc<{ evidence: EvidencePack }>("coach_evidence", {
          node_id: targetNodeId,
          lang: coachLang(),
          max_chars: coachMaxChars(),
          mode: "instant",
          student_color: coachStudentColor(),
        }),
        useKaTrainStore
          .getState()
          .rpc<MoveTactics>("coach_move_tactics", {
            node_id: targetNodeId,
            move: moveGtp,
            lang: coachLang(),
          })
          .catch(() => null),
      ]);
      const evidence = evidenceRes.evidence;
      const tactics = tacticsRes?.ok ? tacticsRes : null;
      const cand = tactics?.candidate ?? null;
      const candidatePv = cand?.pv ?? [];
      // Reuse existing Recommended Moves PV directly when it already has >= 40 visits,
      // keeping board overlay 100% consistent with Recommended Moves and avoiding redundant search.
      const reuseCandidatePv = Boolean(cand && (cand.visits ?? 0) >= 40 && candidatePv.length >= 2);
      const line: VirtualLineResult | null = reuseCandidatePv
        ? null
        : await useKaTrainStore
            .getState()
            .rpc<VirtualLineResult>("coach_virtual_line", {
              node_id: targetNodeId,
              move: moveGtp,
              plies: 4,
              visits: 80,
              timeout: 6,
            })
            .catch(() => null);

      const moveUpper = moveGtp.toUpperCase();
      const pv = reuseCandidatePv
        ? (candidatePv[0]?.toUpperCase() === moveUpper ? candidatePv.slice(1, 5) : candidatePv.slice(0, 4))
        : (line?.refutation_pv || []);
      const replyMove = pv[0] ?? null;
      const coords = new Set<string>((evidence.allowed?.coords || []).map((c) => c.toUpperCase()));
      coords.add(moveUpper);
      pv.forEach((p) => coords.add(p.toUpperCase()));
      candidatePv.forEach((p) => coords.add(p.toUpperCase()));
      if (evidence.continuation?.move) coords.add(evidence.continuation.move.toUpperCase());
      const numbers = new Set<number>(evidence.allowed?.numbers || []);
      for (const value of [
        line?.score_after != null ? Number(line.score_after.toFixed(1)) : null,
        line?.winrate_to_move != null ? Number((line.winrate_to_move * 100).toFixed(1)) : null,
        tactics?.liberties_after,
        tactics?.captures,
        cand?.points_lost,
        cand?.winrate,
        cand?.score_lead,
        cand?.visits,
      ]) {
        if (value != null && Number.isFinite(Number(value))) numbers.add(Number(value));
      }

      const prevTactics = (evidence.tactics ?? {}) as Record<string, unknown>;
      const enriched: EvidencePack = {
        ...evidence,
        best: replyMove
          ? {
              move: replyMove,
              score_lead: reuseCandidatePv ? (cand?.score_lead ?? null) : (line?.score_after ?? null),
              winrate: reuseCandidatePv ? (cand?.winrate ?? 0) : ((line?.winrate_to_move ?? 0) * 100),
              visits: reuseCandidatePv ? (cand?.visits ?? 0) : (line?.visits || 0),
              pv,
            }
          : (evidence.continuation ?? evidence.best),
        alternatives: [],
        tactics: {
          ...prevTactics,
          recommended: prevTactics.continuation ?? null,
          ...(tactics
            ? {
                candidate: {
                  move: tactics.move,
                  shape: tactics.shape,
                  shape_text: tactics.shape_text,
                  shape_gloss: tactics.shape_gloss,
                  region_text: tactics.region_text,
                  liberties_after: tactics.liberties_after,
                  captures: tactics.captures,
                  is_best: Boolean(tactics.is_best),
                  candidate: cand,
                },
              }
            : {}),
        } as EvidencePack["tactics"],
        allowed: { coords: [...coords], numbers: [...numbers] },
      };
      const displayPv = [moveUpper, ...pv.filter((m, idx) => idx > 0 || m.toUpperCase() !== moveUpper)];
      const askStartPlayer: "B" | "W" =
        useKaTrainStore.getState().gameState?.next_player || (evidence.moment.player === "B" ? "W" : "B");
      const studentColor = coachStudentColor() ?? evidence.student?.color ?? null;
      const askedBy: CoachSubject["by"] = !studentColor
        ? "unknown"
        : askStartPlayer === studentColor
          ? "student"
          : "opponent";
      const subject: CoachSubject = {
        move: moveUpper,
        player: askStartPlayer,
        by: askedBy,
        isEngineBest: tactics ? Boolean(tactics.is_best) : undefined,
        hypothetical: true,
      };
      const withEvidence: CoachCard = {
        ...baseAsk,
        evidence: enriched,
        pv: displayPv,
        pvStartPlayer: askStartPlayer,
        bestMove: tactics?.is_best ? moveUpper : (evidence.continuation?.move ?? replyMove ?? null),
      };
      set((s) => ({
        card:
          s.card && s.card.nodeId === targetNodeId
            ? {
                ...s.card,
                evidence: enriched,
                pv: displayPv,
                pvStartPlayer: askStartPlayer,
                bestMove: withEvidence.bestMove,
              }
            : s.card,
      }));

      const reply = await get().runScene("refute", enriched, {
        nodeId: targetNodeId,
        question,
        subject,
      });
      set({ busy: false });
      if (reply) {
        showCardFor(
          {
            ...withEvidence,
            say: reply.say,
            ask: reply.ask,
            refs: reply.refs,
            violations: reply.violations,
            streaming: false,
            chat: [...priorChat, userTurn, { role: "coach", text: reply.say }],
          },
          targetNodeId,
          true
        );
        get().autoSpeak(reply.say);
      }
    } catch (err) {
      set((s) => ({
        busy: false,
        card: s.card && s.card.nodeId === targetNodeId ? { ...s.card, streaming: false, error: (err as Error).message } : s.card,
      }));
    }
  },

  whyMove: async (moveGtp, nodeId = null) => {
    if (!isCoachEnabled()) return;
    const gameState = useKaTrainStore.getState().gameState;
    if (!gameState || !useSettingsStore.getState().llm.apiKey) return;
    const targetNodeId = nodeId ?? gameState.current_node_id ?? null;
    const priorChat = seedNodeChat(get(), targetNodeId);
    const question = useKaTrainStore.getState().t("coach:q-why-move", { move: moveGtp }, `Why play ${moveGtp}?`);
    const userTurn: ChatTurn = { role: "user", text: question };
    const base: CoachCard = {
      id: `${Date.now()}-why`,
      nodeId: targetNodeId,
      moveNumber: gameState.move_number,
      player: gameState.next_player,
      severity: "speak",
      tone: "neutral",
      reason: "why-move",
      pointsLost: null,
      winrate: [null, null],
      score: [null, null],
      bestMove: null,
      pv: [],
      evidence: null,
      say: "",
      refs: [],
      violations: [],
      streaming: true,
      question,
      chat: [...priorChat, userTurn],
    };
    set({ tab: "coach", card: base, pinnedCard: null, busy: true });

    try {
      const [evidenceRes, tacticsRes] = await Promise.all([
        useKaTrainStore.getState().rpc<{ evidence: EvidencePack }>("coach_evidence", {
          node_id: targetNodeId,
          lang: coachLang(),
          mode: "instant",
          max_chars: coachMaxChars(),
          student_color: coachStudentColor(),
        }),
        useKaTrainStore.getState().rpc<MoveTactics>("coach_move_tactics", {
          node_id: targetNodeId,
          move: moveGtp,
          lang: coachLang(),
        }),
      ]);
      const evidence = evidenceRes.evidence;
      const tactics = tacticsRes;
      if (!evidence || evidence.error || !tactics?.ok) {
        set((s) => ({
          busy: false,
          card: s.card && s.card.nodeId === targetNodeId
            ? {
                ...s.card,
                streaming: false,
                error:
                  tactics?.error === "occupied"
                    ? useKaTrainStore.getState().t("coach:err-point-occupied", undefined, "There is already a stone here.")
                    : useKaTrainStore.getState().t("coach:err-point-analyze", undefined, "Unable to analyze this point."),
              }
            : s.card,
        }));
        return;
      }

      const nextBest = evidence.continuation ?? evidence.best ?? null;
      const candidatePv = tactics.candidate?.pv ?? [];
      const refs = new Set([
        ...(evidence.allowed?.coords ?? []),
        moveGtp.toUpperCase(),
        ...candidatePv,
        ...(nextBest?.move ? [nextBest.move] : []),
        ...(nextBest?.pv ?? []),
      ]);
      const numbers = new Set(evidence.allowed?.numbers ?? []);
      for (const value of [
        tactics.liberties_after,
        tactics.captures,
        tactics.candidate?.points_lost,
        tactics.candidate?.winrate,
        tactics.candidate?.score_lead,
        tactics.candidate?.visits,
        nextBest?.score_lead,
        nextBest?.winrate,
        nextBest?.visits,
      ]) {
        if (value != null && Number.isFinite(Number(value))) numbers.add(Number(value));
      }
      // Align `best` and `tactics.recommended` to the CURRENT turn's next-to-play best move
      // (`evidence.continuation`), NOT the previous move's parent-node alternative (`evidence.best`),
      // and drop stale parent-turn `alternatives` so the LLM never compares Move N+1 against Move N.
      const prevTactics = (evidence.tactics ?? {}) as Record<string, unknown>;
      const enriched: EvidencePack = {
        ...evidence,
        best: nextBest,
        alternatives: [],
        tactics: {
          ...prevTactics,
          recommended: prevTactics.continuation ?? prevTactics.recommended ?? null,
          candidate: {
            move: tactics.move,
            shape: tactics.shape,
            shape_text: tactics.shape_text,
            shape_gloss: tactics.shape_gloss,
            region_text: tactics.region_text,
            liberties_after: tactics.liberties_after,
            captures: tactics.captures,
            is_best: Boolean(tactics.is_best),
            candidate: tactics.candidate ?? null,
          },
        } as EvidencePack["tactics"],
        allowed: { coords: [...refs], numbers: [...numbers] },
      };
      const withEvidence: CoachCard = {
        ...base,
        evidence: enriched,
        bestMove: tactics.is_best ? moveGtp.toUpperCase() : (nextBest?.move ?? null),
        pv: candidatePv.length ? candidatePv : (nextBest?.pv ?? []),
      };
      set((s) => ({
        busy: false,
        card: s.card && s.card.nodeId === targetNodeId ? { ...s.card, ...withEvidence, streaming: false } : s.card,
      }));

      const whyPlayer: "B" | "W" =
        useKaTrainStore.getState().gameState?.next_player || (evidence.moment.player === "B" ? "W" : "B");
      const whyStudent = coachStudentColor() ?? evidence.student?.color ?? null;
      const whyBy: CoachSubject["by"] = !whyStudent
        ? "unknown"
        : whyPlayer === whyStudent
          ? "student"
          : "opponent";
      const whySubject: CoachSubject = {
        move: moveGtp.toUpperCase(),
        player: whyPlayer,
        by: whyBy,
        isEngineBest: Boolean(tactics.is_best),
        hypothetical: true,
      };
      const reply = await get().runScene("why", enriched, { nodeId: targetNodeId, subject: whySubject });
      if (reply) {
        showCardFor(
          {
            ...withEvidence,
            say: reply.say,
            ask: reply.ask,
            refs: reply.refs,
            violations: reply.violations,
            streaming: false,
            chat: [...priorChat, userTurn, { role: "coach", text: reply.say }],
          },
          targetNodeId,
          true
        );
        get().autoSpeak(reply.say);
      }
    } catch (err) {
      set((s) => ({
        busy: false,
        card: s.card && s.card.nodeId === targetNodeId
          ? { ...s.card, streaming: false, error: (err as Error).message }
          : s.card,
      }));
    }
  },

  explainPlayedMove: async (playedNodeId, stance = "review") => {
    if (!isCoachEnabled()) return;
    if (!useSettingsStore.getState().llm.apiKey) return;
    const response = await useKaTrainStore
      .getState()
      .rpc<{ evidence?: EvidencePack; explanation?: PlayedMoveExplanation; error?: string }>("coach_explain_move", {
        node_id: playedNodeId,
        lang: coachLang(),
        max_chars: coachMaxChars(),
        student_color: coachStudentColor(),
      });
    const explanation = response.explanation;
    const baseEvidence = response.evidence;
    if (!explanation?.ok || !baseEvidence || baseEvidence.error) {
      set((s) => ({
        card: s.card && s.card.nodeId === playedNodeId
          ? {
              ...s.card,
              streaming: false,
              error:
                response.error ||
                explanation?.error ||
                useKaTrainStore.getState().t("coach:err-explain-move", undefined, "Unable to explain this move."),
            }
          : s.card,
      }));
      return;
    }

    const studentColor = coachStudentColor() ?? baseEvidence.student?.color ?? null;
    const explainedBy: CoachSubject["by"] = !studentColor
      ? "unknown"
      : explanation.player === studentColor
        ? "student"
        : "opponent";
    const subject: CoachSubject = {
      move: explanation.move,
      player: explanation.player,
      by: explainedBy,
      isEngineBest: explanation.is_engine_best,
    };

    const refs = new Set<string>([
      ...(baseEvidence.allowed?.coords ?? []),
      explanation.move,
      explanation.best_move_before ?? "",
      ...explanation.line,
      ...explanation.best_line_before,
    ]);
    refs.delete("");
    const numbers = new Set<number>(baseEvidence.allowed?.numbers ?? []);
    for (const value of [
      explanation.liberties_before,
      explanation.liberties_after,
      explanation.captures,
      explanation.points_lost,
      explanation.candidate?.points_lost,
      explanation.candidate?.winrate,
      explanation.candidate?.score_lead,
      explanation.candidate?.visits,
    ]) {
      if (value != null && Number.isFinite(Number(value))) numbers.add(Number(value));
    }

    const evidence: EvidencePack = {
      ...baseEvidence,
      student: { ...baseEvidence.student, color: studentColor },
      moveExplanation: explanation,
      allowed: { coords: [...refs], numbers: [...numbers] },
    };
    const priorChat = seedNodeChat(get(), playedNodeId);
    const t = useKaTrainStore.getState().t;
    const question =
      stance === "review"
        ? t(
            "coach:q-review-played",
            { move: explanation.move, num: explanation.move_number },
            `Review move ${explanation.move_number} (${explanation.move})`
          )
        : stance === "why"
          ? t("coach:q-why-played", { move: explanation.move }, `Why was ${explanation.move} played?`)
          : t("coach:q-why-not-played", { move: explanation.move }, `Why shouldn't ${explanation.move} be played?`);
    const effectiveScene: CoachScene =
      stance === "review"
        ? !explanation.is_engine_best && (explanation.points_lost ?? 0) >= 1.5
          ? "played_cost"
          : "played"
        : stance === "why"
          ? "played"
          : "played_cost";
    const userTurn: ChatTurn = { role: "user", text: question };
    const base: CoachCard = {
      id: `${Date.now()}-${stance}`,
      nodeId: playedNodeId,
      moveNumber: explanation.move_number,
      player: explanation.player,
      severity: "speak",
      tone: explanation.is_engine_best ? "praise" : "blunder",
      reason: stance === "why" ? "why-played" : "why-not-played",
      pointsLost: explanation.points_lost,
      winrate: [null, null],
      score: [null, null],
      bestMove: explanation.best_move_before,
      pv: explanation.line.length ? explanation.line : explanation.best_line_before,
      pvStartPlayer: explanation.line.length
        ? (explanation.player === "B" ? "W" : "B")
        : explanation.player,
      evidence,
      say: "",
      refs: [],
      violations: [],
      streaming: true,
      question,
      chat: [...priorChat, userTurn],
    };
    showCardFor(base, playedNodeId, true);
    set({ busy: true });

    try {
      const reply = await get().runScene(effectiveScene, evidence, {
        nodeId: playedNodeId,
        question: base.question,
        subject,
      });
      if (!reply) {
        set((s) => ({
          busy: false,
          card: s.card && s.card.nodeId === playedNodeId ? { ...s.card, streaming: false } : s.card,
        }));
        return;
      }
      set((s) => ({ busy: false, spoken: s.spoken + 1 }));
      showCardFor(
        {
          ...base,
          say: reply.say,
          ask: reply.ask,
          refs: reply.refs,
          violations: reply.violations,
          streaming: false,
          chat: [...priorChat, userTurn, { role: "coach", text: reply.say }],
        },
        playedNodeId,
        true
      );
      get().autoSpeak(reply.say);
    } catch (err) {
      set((s) => ({
        busy: false,
        card: s.card && s.card.nodeId === playedNodeId
          ? { ...s.card, streaming: false, error: (err as Error).message }
          : s.card,
      }));
    }
  },

}));

/**
 * Mirror every finished card into the per-node history.
 *
 * A single subscription is deliberate: cards are produced from seven different code paths
 * (evaluate's marker/speak/offline branches, askPoint, askQuestion, askThreat and the
 * Socratic steps), and wiring each of them by hand is how entries get missed. Writing only
 * `history` (never `card`) keeps this from re-triggering itself: on the second pass
 * `card === prev.card`, so it returns immediately.
 */
useCoachStore.subscribe((state, prev) => {
  const card = state.card;
  if (!card || card === prev.card) return;
  // Restoring a saved card must not re-save it (that would churn the history on every
  // navigation and could evict other entries once the cap is reached).
  if (card.nodeId && state.history[card.nodeId] === card) return;
  const next = rememberEntry(state.history, card);
  if (next !== state.history) useCoachStore.setState({ history: next });
});

let hydratingCoachSession = false;
let coachPersistTimer: number | null = null;

function persistInterviewToDisk(
  interview: InterviewState | null,
  interviewGameId: string | null,
  statusOverride?: "in_progress" | "reviewed"
): void {
  const gid = interviewGameId ?? useKaTrainStore.getState().gameState?.game_id ?? null;
  if (!interview || !gid) return;
  const allExplained = interview.items.length > 0 && interview.items.every((it) => it.phase === "explained");
  const reviewStatus =
    statusOverride ?? (interview.summary || allExplained ? "reviewed" : "in_progress");
  void useKaTrainStore
    .getState()
    .rpc("history_save_review", {
      game_id: gid,
      review: {
        sideFilter: interview.sideFilter,
        allMistakes: interview.allMistakes,
        items: interview.items.map(({ evidence: _ev, loading: _ld, ...rest }) => rest),
        currentIndex: interview.currentIndex,
        viewingBefore: interview.viewingBefore,
        scanCompleted: interview.scanCompleted,
        summary: interview.summary,
        summaryBrightSpot: interview.summaryBrightSpot ?? null,
        summaryRootCause: interview.summaryRootCause ?? null,
        actionRule: interview.actionRule,
        recommendedIntent: interview.recommendedIntent ?? null,
        savedCount: interview.savedCount,
        review_status: reviewStatus,
      },
    })
    .then(() => void useCoachStore.getState().refreshHistoryCount())
    .catch(() => undefined);
}

function compactCardForStorage(card: CoachCard): CoachCard {
  return {
    ...card,
    evidence: null,
    streaming: false,
    pending: false,
  };
}

useCoachStore.subscribe((state, prev) => {
  if (hydratingCoachSession) return;
  if (state.history === prev.history) return;
  const entries = Object.entries(state.history);
  if (entries.length === 0) return;
  const gameId = useKaTrainStore.getState().gameState?.game_id ?? null;
  if (!gameId) return;

  if (coachPersistTimer !== null) window.clearTimeout(coachPersistTimer);
  coachPersistTimer = window.setTimeout(() => {
    coachPersistTimer = null;
    const latest = useCoachStore.getState();
    const curGameId = useKaTrainStore.getState().gameState?.game_id ?? null;
    if (!curGameId || curGameId !== gameId) return;
    const compactHistory: Record<string, CoachCard> = {};
    for (const [nid, c] of Object.entries(latest.history)) {
      if (c && !c.streaming && !c.pending) {
        compactHistory[nid] = compactCardForStorage(c);
      }
    }
    if (Object.keys(compactHistory).length === 0) return;
    void useKaTrainStore
      .getState()
      .rpc("history_save_coach", {
        game_id: curGameId,
        session: {
          history: compactHistory,
          seenNodes: latest.seenNodes,
          spoken: latest.spoken,
          praiseSpoken: latest.praiseSpoken,
        },
      })
      .catch(() => undefined);
  }, 500);
});
