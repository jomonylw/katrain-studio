import { create } from "zustand";

import { wsClient } from "@/api/wsClient";
import { soundEngine } from "@/lib/audio";
import { translate } from "@/lib/i18n";
import { useFeedbackStore } from "@/stores/feedbackStore";
import type {
  AnalysisUpdate,
  AppTheme,
  BoardThemeId,
  CandidateMove,
  EngineStatusData,
  GameStateSnapshot,
  GraphData,
  KaTrainConfig,
  MoveTreeData,
  OverlaysState,
  PlayMode,
  TimerState,
} from "@/types/katrain";

export type ModalId =
  | null
  | "new-game"
  | "report"
  | "settings"
  | "reanalyze"
  | "tsumego"
  | "engine-recovery"
  | "coach-profile"
  | "coach-review"
  | "game-history"
  | "command";

export type SettingsTabId =
  | "general"
  | "engine"
  | "ai"
  | "coach"
  | "persona"
  | "teacher"
  | "timer"
  | "contribute"
  | "appearance";

interface StatusToast {
  message: string;
  level: number;
  /** Semantic severity from the backend; older messages only carry `level`. */
  kind?: "info" | "teaching" | "error";
  ts: number;
}

interface EngineRecoveryInfo {
  message: string;
  code: string | null;
  engine_type: string;
}

export interface ScoreHighlightState {
  focus: "black" | "white" | "dead" | "lead";
  leader: "B" | "W" | "draw";
  blackTerritory: [number, number][];
  whiteTerritory: [number, number][];
  deadWhite: [number, number][];
  deadBlack: [number, number][];
}

interface KaTrainStore {
  connected: boolean;
  gameState: GameStateSnapshot | null;
  analysis: AnalysisUpdate | null;
  moveTree: MoveTreeData | null;
  graph: GraphData | null;
  engineStatus: EngineStatusData;
  timerState: TimerState | null;
  config: KaTrainConfig;
  statusToast: StatusToast | null;
  setStatusToast: (toast: StatusToast | null) => void;
  engineRecovery: EngineRecoveryInfo | null;
  lang: string;

  theme: AppTheme;
  boardTheme: BoardThemeId;
  zen: 0 | 1 | 2;
  showCoordinates: boolean;
  showMoveNumbers: boolean;
  selectingRoi: boolean;
  hoveredCandidate: CandidateMove | null;
  highlightedCoord: string | null;
  peekingHints: boolean;
  overlays: OverlaysState;
  scoreHighlight: ScoreHighlightState | null;
  setScoreHighlight: (hl: ScoreHighlightState | null) => void;

  activeModal: ModalId;
  settingsTab: SettingsTabId;
  drawerOpen: boolean;
  noteFocused: boolean;

  setTheme: (theme: AppTheme) => void;
  setBoardTheme: (boardTheme: BoardThemeId) => void;
  cycleZen: () => void;
  /** Jump straight back to the full UI; cycling three times is not a usable exit. */
  setZen: (zen: 0 | 1 | 2) => void;
  toggleCoordinates: () => void;
  toggleMoveNumbers: () => void;
  setSelectingRoi: (selecting: boolean) => void;
  setHoveredCandidate: (candidate: CandidateMove | null) => void;
  setHighlightedCoord: (coord: string | null) => void;
  setPeekingHints: (peeking: boolean) => void;
  toggleOverlay: (key: keyof OverlaysState) => void;
  setOverlay: (key: keyof OverlaysState, val: boolean) => void;
  openModal: (modal: ModalId, settingsTab?: SettingsTabId) => void;
  closeModal: () => void;
  setDrawerOpen: (open: boolean) => void;
  setNoteFocused: (focused: boolean) => void;
  setLanguage: (lang: string) => Promise<void>;

  t: (key: string, vars?: Record<string, string | number>, fallback?: string) => string;
  rpc: <T = unknown>(method: string, params?: Record<string, unknown>) => Promise<T>;
  initConnection: () => () => void;
}

function storedLibertiesOverlay(): boolean {
  try {
    return localStorage.getItem("kt_overlay_liberties") === "1";
  } catch {
    return false;
  }
}

function defaultOverlaysForMode(mode: string | undefined, keepLiberties?: boolean): OverlaysState {
  const base = mode === "analyze" ? DEFAULT_OVERLAYS_ANALYZE : DEFAULT_OVERLAYS_PLAY;
  return { ...base, liberties: keepLiberties ?? storedLibertiesOverlay() };
}

const DEFAULT_OVERLAYS_PLAY: OverlaysState = {
  showChildren: true,
  eval: false,
  hints: false,
  policy: false,
  ownership: false,
  liberties: false,
};

const DEFAULT_OVERLAYS_ANALYZE: OverlaysState = {
  showChildren: true,
  eval: true,
  hints: true,
  policy: false,
  ownership: false,
  liberties: false,
};

/** Methods that move the board and therefore invalidate a pinned coach card. */
const BOARD_MUTATION_METHODS = new Set(["play", "pass", "undo", "redo", "navigate", "ai_move"]);


export type Translator = (key: string, vars?: Record<string, string | number>, fallback?: string) => string;

/** Build a translator bound to one language. A new identity forces subscribers to re-render. */
export function makeTranslator(lang: string): Translator {
  return (key, vars, fallback) => translate(lang, key, vars, fallback);
}

function storedLang(): string {
  return localStorage.getItem("kt_lang") || "en";
}

export const useKaTrainStore = create<KaTrainStore>((set, get) => ({
  connected: false,
  gameState: null,
  analysis: null,
  moveTree: null,
  graph: null,
  engineStatus: { status: "down", queries_remaining: 0, pondering: false },
  timerState: null,
  config: {},
  statusToast: null,
  engineRecovery: null,
  lang: storedLang(),

  theme: (localStorage.getItem("kt_theme") as AppTheme) || "obsidian",
  boardTheme: (localStorage.getItem("kt_board_theme") as BoardThemeId) || "kaya",
  zen: 0,
  showCoordinates: true,
  showMoveNumbers: false,
  selectingRoi: false,
  hoveredCandidate: null,
  highlightedCoord: null,
  peekingHints: false,
  overlays: defaultOverlaysForMode("play"),
  scoreHighlight: null,
  setScoreHighlight: (scoreHighlight) => set({ scoreHighlight }),

  activeModal: null,
  settingsTab: "general",
  drawerOpen: false,
  noteFocused: false,

  setTheme: (theme) => {
    localStorage.setItem("kt_theme", theme);
    set({ theme });
  },
  setBoardTheme: (boardTheme) => {
    localStorage.setItem("kt_board_theme", boardTheme);
    set({ boardTheme });
  },
  cycleZen: () => set((s) => ({ zen: s.zen > 0 ? 0 : 1 })),
  setStatusToast: (statusToast) => set({ statusToast }),
  setZen: (zen) => set({ zen }),
  toggleCoordinates: () => set((s) => ({ showCoordinates: !s.showCoordinates })),
  toggleMoveNumbers: () => set((s) => ({ showMoveNumbers: !s.showMoveNumbers })),
  setSelectingRoi: (selectingRoi) => set({ selectingRoi }),
  setHoveredCandidate: (hoveredCandidate) => set({ hoveredCandidate }),
  setHighlightedCoord: (highlightedCoord) => set({ highlightedCoord }),
  setPeekingHints: (peekingHints) => set({ peekingHints }),
  toggleOverlay: (key) =>
    set((s) => {
      const nextVal = !s.overlays[key];
      const next: OverlaysState = { ...s.overlays, [key]: nextVal };
      if (nextVal && key === "hints") next.policy = false;
      if (nextVal && key === "policy") next.hints = false;
      if (key === "liberties") {
        try {
          localStorage.setItem("kt_overlay_liberties", nextVal ? "1" : "0");
        } catch {
          /* ignore */
        }
      }
      return { overlays: next };
    }),
  setOverlay: (key, val) =>
    set((s) => {
      const next: OverlaysState = { ...s.overlays, [key]: val };
      if (val && key === "hints") next.policy = false;
      if (val && key === "policy") next.hints = false;
      if (key === "liberties") {
        try {
          localStorage.setItem("kt_overlay_liberties", val ? "1" : "0");
        } catch {
          /* ignore */
        }
      }
      return { overlays: next };
    }),

  openModal: (activeModal, settingsTab) => {
    const nextTab = settingsTab || get().settingsTab;
    set({ activeModal, settingsTab: nextTab, drawerOpen: false });
    if (activeModal) {
      wsClient.call("set_modal_open", { open: true }).catch(() => {});
    }
  },
  closeModal: () => {
    set({ activeModal: null });
    wsClient.call("set_modal_open", { open: false }).catch(() => {});
  },
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  setNoteFocused: (noteFocused) => set({ noteFocused }),

  setLanguage: async (lang) => {
    localStorage.setItem("kt_lang", lang);
    set((s) => ({
      lang,
      t: makeTranslator(lang),
      config: { ...s.config, general: { ...(s.config.general || {}), lang } },
    }));
    try {
      await wsClient.call("set_language", { lang });
    } catch {
      /* backend offline: UI already switched locally */
    }
  },

  t: makeTranslator(storedLang()),

  rpc: async <T = unknown,>(method: string, params: Record<string, unknown> = {}): Promise<T> => {
    if (BOARD_MUTATION_METHODS.has(method)) {
      // Release coaching keeps the pinned card on purpose; explicit board moves do not.
      void import("@/stores/coachStore").then(({ useCoachStore }) => {
        useCoachStore.getState().clearPinnedCard();
      });
    }
    if (method === "set_mode") {
      const mode = (params.mode as PlayMode) || "play";
      set({ overlays: defaultOverlaysForMode(mode, get().overlays.liberties) });
    }
    const result = await wsClient.call(method, params);
    if (method === "update_config" || method === "get_config") {
      const cfg = (result as { config?: KaTrainConfig } | null)?.config;
      const lang = cfg?.general?.lang as string | undefined;
      if (cfg) {
        if (lang && lang !== get().lang) {
          localStorage.setItem("kt_lang", lang);
          set({ config: cfg, lang, t: makeTranslator(lang) });
        } else {
          set({ config: cfg });
        }
      }
    }
    return result as T;
  },

  initConnection: () => {
    const unsubStatus = wsClient.onStatus((connected) => set({ connected }));
    const unsubEvent = wsClient.onEvent((event, rawPayload) => {
      const payload = rawPayload as Record<string, unknown>;
      if (event === "initial_state") {
        const gs = payload.state as GameStateSnapshot;
        const initAnalysis = payload.analysis as AnalysisUpdate;
        const cfg = (payload.config as KaTrainConfig) || {};
        const lang = (cfg.general?.lang as string) || storedLang();
        localStorage.setItem("kt_lang", lang);
        set({
          gameState: gs,
          analysis: initAnalysis,
          moveTree: payload.move_tree as MoveTreeData,
          graph: payload.graph as GraphData,
          engineStatus: payload.engine as EngineStatusData,
          config: cfg,
          showMoveNumbers: Boolean(cfg.trainer?.show_move_numbers),
          overlays: defaultOverlaysForMode(gs?.mode),
          lang,
          t: makeTranslator(lang),
        });
        const fb = useFeedbackStore.getState();
        fb.resetForGame(gs?.game_id ?? null);
        if (initAnalysis) {
          fb.cacheAnalysis(initAnalysis, cfg.timer?.sound !== false);
        }
      } else if (event === "state_snapshot") {
        const prevGs = get().gameState;
        const prevMode = prevGs?.mode;
        const nextGs = rawPayload as GameStateSnapshot;
        const patch: Partial<KaTrainStore> = { gameState: nextGs };
        if (prevMode && nextGs.mode !== prevMode) {
          patch.overlays = defaultOverlaysForMode(nextGs.mode, get().overlays.liberties);
        }
        set(patch);
        useFeedbackStore
          .getState()
          .onStateSnapshot(prevGs, nextGs, get().config.timer?.sound !== false);
      } else if (event === "analysis_update") {
        const nextAnalysis = rawPayload as AnalysisUpdate;
        set({ analysis: nextAnalysis });
        useFeedbackStore
          .getState()
          .cacheAnalysis(nextAnalysis, get().config.timer?.sound !== false);
      } else if (event === "move_tree_update") {
        set({ moveTree: rawPayload as MoveTreeData });
      } else if (event === "graph_update") {
        const nextGraph = rawPayload as GraphData;
        set({ graph: nextGraph });
        useFeedbackStore
          .getState()
          .onGraphUpdate(nextGraph, get().config.timer?.sound !== false);
      } else if (event === "engine_status") {
        set({ engineStatus: rawPayload as EngineStatusData });
      } else if (event === "timer_state") {
        set({ timerState: rawPayload as TimerState });
      } else if (event === "status_toast") {
        const msg = (payload.message as string) || "";
        const level = (payload.level as number) || 0;
        const kind = payload.kind as "info" | "teaching" | "error" | undefined;
        set({ statusToast: msg ? { message: msg, level, kind, ts: Date.now() } : null });
      } else if (event === "engine_recovery") {
        set({
          engineRecovery: rawPayload as unknown as EngineRecoveryInfo,
          activeModal: "engine-recovery",
        });
      } else if (event === "sound") {
        const soundOn = get().config.timer?.sound !== false;
        if (soundOn) {
          soundEngine.play(
            (payload.name as "stone" | "capture" | "countdown" | "min_time") || "stone",
            (payload.volume as number) ?? 0.8
          );
        }
      }
    });
    wsClient.connect();
    return () => {
      unsubStatus();
      unsubEvent();
      wsClient.disconnect();
    };
  },
}));

