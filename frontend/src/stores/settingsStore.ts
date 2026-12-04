import { create } from "zustand";

import { personaById, DEFAULT_PERSONA_ID, type CoachPersona } from "@/lib/coachPersonas";
import type { ModelInfo } from "@/api/llmClient";
import type { StoneColor } from "@/types/katrain";

export type AiContinueShortcut = "space" | "ctrl_enter" | "off";

export interface LlmSettings {
  preset: string;
  baseUrl: string;
  apiKey: string;
  modelQuick: string;
  modelDeep: string;
  temperature: number;
  maxTokensQuick: number;
  maxTokensDeep: number;
  timeoutS: number;
  stream: boolean;
  proxy: string;
  acceptInvalidCerts: boolean;
  reasoningEffort: string;
  dailyTokenBudget: number;
}

export interface CoachSettings {
  mode: "off" | "mark_only" | "ask_first" | "instant";
  sensitivity: number;
  maxPerGame: number;
  /** Extra budget for praise, so compliments never eat the mistake budget. */
  maxPraisePerGame: number;
  /** Set to false to hear only about mistakes and threats. */
  praiseEnabled: boolean;
  /** When false (default), opponent blunders/threats only place a silent marker instead of auto-commenting. */
  commentOnOpponent: boolean;
  /** Which colour the user plays; "auto" derives it from the human side. */
  studentColor: "auto" | "B" | "W";
  hoverExplain: boolean;
  language: string;
  personaId: string;
  /**
   * Character budget for one spoken verdict. The old 60-character cap made a real explanation
   * physically impossible, so every reply degenerated into restating the numbers.
   */
  maxChars: number;
  /** Read coach replies aloud. Off by default so the app never speaks unexpectedly. */
  voiceEnabled: boolean;
  /** Voice name from the OS engine (macOS `say`) or the Web Speech list. Empty = system default. */
  voiceName: string;
  /** Words per minute, clamped by the speech backend. */
  voiceRate: number;
  /** Speak automatically when a new coach card appears (requires voiceEnabled). */
  voiceAutoSpeak: boolean;
  /** Context-only accelerator for "let AI continue" while a coach hold is active. */
  aiContinueShortcut: AiContinueShortcut;
}

export interface SettingsState {
  llm: LlmSettings;
  coach: CoachSettings;
  /** Saved per-side preference. Ignored while the coach is off. */
  aiAutoMove: Record<StoneColor, boolean>;
  personas: CoachPersona[];
  loaded: boolean;
  persisted: boolean;
  lastTest: { ok: boolean; detail?: string; latencyMs?: number; modelCount?: number } | null;
  models: ModelInfo[];

  setLlm: (patch: Partial<LlmSettings>) => void;
  setCoach: (patch: Partial<CoachSettings>) => void;
  setAiAutoMove: (color: StoneColor, auto: boolean) => void;
  setPersona: (personaId: string) => void;
  upsertPersona: (persona: CoachPersona) => void;
  setLastTest: (result: SettingsState["lastTest"]) => void;
  setModels: (models: ModelInfo[]) => void;
  load: () => Promise<void>;
  save: () => Promise<void>;
  seedFromBackend: (config: Record<string, unknown> | undefined) => void;
  persona: () => CoachPersona;
}

const STORAGE_KEY = "katrain.settings.v1";

/** Values requested for the local "magpie" gateway. */
export const DEFAULT_LLM: LlmSettings = {
  preset: "magpie",
  baseUrl: "https://api.deepseek.com/v1",
  apiKey: "",
  modelQuick: "auto/deepseek-v4.1-flash",
  modelDeep: "auto/deepseek-v4.1-flash",
  temperature: 0.3,
  maxTokensQuick: 32000,
  maxTokensDeep: 64000,
  timeoutS: 60,
  stream: true,
  proxy: "",
  acceptInvalidCerts: false,
  reasoningEffort: "low",
  dailyTokenBudget: 1000000,
};

export const DEFAULT_COACH: CoachSettings = {
  mode: "ask_first",
  sensitivity: 0.5,
  maxPerGame: 6,
  maxPraisePerGame: 3,
  praiseEnabled: true,
  studentColor: "auto",
  hoverExplain: false,
  language: "auto",
  personaId: DEFAULT_PERSONA_ID,
  maxChars: 180,
  // Reading replies aloud and speaking new cards are one user intent. The old default had two
  // separate switches both off, so turning on "read aloud" alone still produced no speech.
  voiceEnabled: true,
  voiceName: "",
  voiceRate: 180,
  voiceAutoSpeak: true,
  aiContinueShortcut: "space",
  commentOnOpponent: false,
};

/**
 * Older builds shipped tiny token budgets (800 / 1600) that truncate reasoning models.
 * Bump any stored value that is still at or below the old defaults to the new floor.
 */
const LEGACY_TOKEN_DEFAULTS = { quick: 800, deep: 1600 };

function migrateLlm(llm: LlmSettings): LlmSettings {
  const quick = Number(llm.maxTokensQuick);
  const deep = Number(llm.maxTokensDeep);
  const needsMigration =
    !Number.isFinite(quick) || quick <= LEGACY_TOKEN_DEFAULTS.quick || !Number.isFinite(deep) || deep <= LEGACY_TOKEN_DEFAULTS.deep;
  if (!needsMigration) return llm;
  return {
    ...llm,
    maxTokensQuick: Number.isFinite(quick) && quick > LEGACY_TOKEN_DEFAULTS.quick ? quick : DEFAULT_LLM.maxTokensQuick,
    maxTokensDeep: Number.isFinite(deep) && deep > LEGACY_TOKEN_DEFAULTS.deep ? deep : DEFAULT_LLM.maxTokensDeep,
  };
}

interface StoredSettings {
  llm?: LlmSettings;
  coach?: CoachSettings;
  aiAutoMove?: Partial<Record<StoneColor, boolean>>;
  personas?: CoachPersona[];
}

export function coachEnabled(): boolean {
  return useSettingsStore.getState().coach.mode !== "off";
}

/** Coach hold is the only reason to delay an AI move; off means always auto. */
export function effectiveAiAutoMove(color: StoneColor): boolean {
  const settings = useSettingsStore.getState();
  return settings.coach.mode === "off" || settings.aiAutoMove[color] !== false;
}

/**
 * Old builds shipped both speech switches as `false`, so users who never touched voice got no
 * automatic speech. Upgrade both only when they are still at that exact old default; anyone
 * who deliberately turned either switch off keeps their choice.
 */
function migrateCoach(coach: CoachSettings): CoachSettings {
  const shortcut = coach.aiContinueShortcut;
  const validShortcut: AiContinueShortcut =
    shortcut === "space" || shortcut === "ctrl_enter" || shortcut === "off" ? shortcut : DEFAULT_COACH.aiContinueShortcut;
  const migrated = { ...coach, aiContinueShortcut: validShortcut };
  if (coach.voiceEnabled === false && coach.voiceAutoSpeak === false) {
    return { ...migrated, voiceEnabled: true, voiceAutoSpeak: true };
  }
  return migrated;
}

async function readPersisted(): Promise<StoredSettings | null> {
  try {
    if (typeof window !== "undefined" && window.__TAURI_INTERNALS__) {
      const { load } = await import("@tauri-apps/plugin-store");
      const store = await load("settings.json", { autoSave: false });
      const data = (await store.get(STORAGE_KEY)) as Record<string, unknown> | undefined;
      if (data) {
        const stored = data as StoredSettings;
        return stored.coach ? { ...stored, coach: migrateCoach(stored.coach) } : stored;
      }
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as StoredSettings;
      return stored.coach ? { ...stored, coach: migrateCoach(stored.coach) } : stored;
    }
  } catch {
    /* ignore corrupt settings */
  }
  return null;
}

async function writePersisted(payload: Record<string, unknown>): Promise<void> {
  try {
    if (typeof window !== "undefined" && window.__TAURI_INTERNALS__) {
      const { load } = await import("@tauri-apps/plugin-store");
      const store = await load("settings.json", { autoSave: false });
      await store.set(STORAGE_KEY, payload);
      await store.save();
    }
  } catch {
    /* fall through to localStorage */
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore quota errors */
  }
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  llm: { ...DEFAULT_LLM },
  coach: { ...DEFAULT_COACH },
  aiAutoMove: { B: true, W: true },
  personas: [],
  loaded: false,
  persisted: false,
  lastTest: null,
  models: [],

  setLlm: (patch) => {
    set((s) => ({ llm: { ...s.llm, ...patch } }));
    void get().save();
  },
  setCoach: (patch) => {
    const before = get().coach;
    set((s) => ({ coach: { ...s.coach, ...patch } }));
    void get().save();
    // Changing the mode/sensitivity must take effect on the move you are looking at right
    // now, not only on the next one: drop the cached "already judged" nodes and re-evaluate.
    const modeChanged = patch.mode !== undefined && patch.mode !== before.mode;
    const sensitivityChanged = patch.sensitivity !== undefined && patch.sensitivity !== before.sensitivity;
    if (modeChanged || sensitivityChanged) {
      // Dynamic import: coachStore already imports this store, a static import would cycle.
      void (async () => {
        const coachModule = await import("@/stores/coachStore");
        if (modeChanged && get().coach.mode === "off") {
          await coachModule.prepareCoachDisabled();
          return;
        }
        const { useKaTrainStore } = await import("@/stores/useKaTrainStore");
        const { useCoachStore, cancelCoachRetries, enqueueEvaluation, syncCoachGate } = coachModule;
        cancelCoachRetries();
        const nodeId = useKaTrainStore.getState().gameState?.current_node_id ?? null;
        useCoachStore.setState({ seenNodes: {}, card: null, socratic: null, socraticByNode: {}, queue: [], attempts: {} });
        await syncCoachGate();
        if (nodeId) enqueueEvaluation(nodeId);
      })();
    }
  },
  setAiAutoMove: (color, auto) => {
    set((s) => ({ aiAutoMove: { ...s.aiAutoMove, [color]: auto } }));
    void get().save();
    void (async () => {
      const { syncCoachGate, useCoachStore } = await import("@/stores/coachStore");
      const hold = useCoachStore.getState().coachHold;
      // Turning auto on is an explicit "go ahead" for the side currently parked.
      if (auto && hold.active && hold.player === color) {
        await useCoachStore.getState().releaseCoachHold("auto-switch", hold.nodeId);
      }
      await syncCoachGate();
    })();
  },
  setPersona: (personaId) => {
    set((s) => ({ coach: { ...s.coach, personaId } }));
    void get().save();
  },
  upsertPersona: (persona) => {
    set((s) => {
      const others = s.personas.filter((p) => p.id !== persona.id);
      return { personas: [...others, persona], coach: { ...s.coach, personaId: persona.id } };
    });
    void get().save();
  },
  setLastTest: (lastTest) => set({ lastTest }),
  setModels: (models) => set({ models }),

  load: async () => {
    const stored = await readPersisted();
    if (stored) {
      set((s) => ({
        llm: migrateLlm({ ...s.llm, ...(stored.llm || {}) }),
        coach: migrateCoach({ ...s.coach, ...(stored.coach || {}) }),
        aiAutoMove: {
          B: stored.aiAutoMove?.B ?? s.aiAutoMove.B,
          W: stored.aiAutoMove?.W ?? s.aiAutoMove.W,
        },
        personas: stored.personas || [],
        persisted: true,
      }));
    }
    set({ loaded: true });
  },

  save: async () => {
    const { llm, coach, aiAutoMove, personas } = get();
    await writePersisted({ llm, coach, aiAutoMove, personas });
  },

  seedFromBackend: (config) => {
    // Backend config (package + user config.json) is the source of truth until the
    // user saves their own settings in the UI.
    if (get().persisted) return;
    const backend = (config?.llm || {}) as Record<string, unknown>;
    if (!backend || typeof backend !== "object") return;
    const patch: Partial<LlmSettings> = {};
    if (backend.base_url) patch.baseUrl = String(backend.base_url);
    if (backend.api_key) patch.apiKey = String(backend.api_key);
    if (backend.model) {
      patch.modelQuick = String(backend.model);
      patch.modelDeep = String(backend.model);
    }
    if (backend.temperature !== undefined) patch.temperature = Number(backend.temperature);
    if (backend.reasoning_effort) patch.reasoningEffort = String(backend.reasoning_effort);
    if (backend.max_tokens !== undefined) patch.maxTokensQuick = Number(backend.max_tokens);
    if (backend.max_tokens_deep !== undefined) patch.maxTokensDeep = Number(backend.max_tokens_deep);
    if (Object.keys(patch).length === 0) return;
    set((s) => ({ llm: { ...s.llm, ...patch } }));
    void get().save();
  },

  persona: () => {
    const { coach, personas } = get();
    return personas.find((p) => p.id === coach.personaId) || personaById(coach.personaId);
  },
}));