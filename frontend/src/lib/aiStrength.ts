/**
 * AI rank steps exposed by KaTrain.
 *
 * `AI_RANK_STEPS` (20k..3d) matches `AI_RANK_VALUES` in katrain/core/constants.py
 * for calibrated rank mode (`ai:p:rank`), where `null` means full-strength KataGo.
 *
 * `AI_HUMAN_RANK_STEPS` (20k..9d) matches `AI_HUMAN_RANK_VALUES` for KataGo Human SL
 * (`ai:human`), which is purely human-style play without a non-human "Strongest" tail.
 */

export const STRONGEST_AI: number | null = null;

export interface RankStep {
  kyu: number;
  key: string;
  fallback: string;
}

export const AI_RANK_STEPS: ReadonlyArray<RankStep> = [
  { kyu: 20, key: "ai:rank:20k", fallback: "20 kyu" },
  { kyu: 19, key: "ai:rank:19k", fallback: "19 kyu" },
  { kyu: 18, key: "ai:rank:18k", fallback: "18 kyu" },
  { kyu: 17, key: "ai:rank:17k", fallback: "17 kyu" },
  { kyu: 16, key: "ai:rank:16k", fallback: "16 kyu" },
  { kyu: 15, key: "ai:rank:15k", fallback: "15 kyu" },
  { kyu: 14, key: "ai:rank:14k", fallback: "14 kyu" },
  { kyu: 13, key: "ai:rank:13k", fallback: "13 kyu" },
  { kyu: 12, key: "ai:rank:12k", fallback: "12 kyu" },
  { kyu: 11, key: "ai:rank:11k", fallback: "11 kyu" },
  { kyu: 10, key: "ai:rank:10k", fallback: "10 kyu" },
  { kyu: 9, key: "ai:rank:9k", fallback: "9 kyu" },
  { kyu: 8, key: "ai:rank:8k", fallback: "8 kyu" },
  { kyu: 7, key: "ai:rank:7k", fallback: "7 kyu" },
  { kyu: 6, key: "ai:rank:6k", fallback: "6 kyu" },
  { kyu: 5, key: "ai:rank:5k", fallback: "5 kyu" },
  { kyu: 4, key: "ai:rank:4k", fallback: "4 kyu" },
  { kyu: 3, key: "ai:rank:3k", fallback: "3 kyu" },
  { kyu: 2, key: "ai:rank:2k", fallback: "2 kyu" },
  { kyu: 1, key: "ai:rank:1k", fallback: "1 kyu" },
  { kyu: 0, key: "ai:rank:1d", fallback: "1 dan" },
  { kyu: -1, key: "ai:rank:2d", fallback: "2 dan" },
  { kyu: -2, key: "ai:rank:3d", fallback: "3 dan" },
];

export const AI_HUMAN_RANK_STEPS: ReadonlyArray<RankStep> = [
  ...AI_RANK_STEPS,
  { kyu: -3, key: "ai:rank:4d", fallback: "4 dan" },
  { kyu: -4, key: "ai:rank:5d", fallback: "5 dan" },
  { kyu: -5, key: "ai:rank:6d", fallback: "6 dan" },
  { kyu: -6, key: "ai:rank:7d", fallback: "7 dan" },
  { kyu: -7, key: "ai:rank:8d", fallback: "8 dan" },
  { kyu: -8, key: "ai:rank:9d", fallback: "9 dan" },
];

export const STRONGEST_INDEX = AI_RANK_STEPS.length;

export const PRO_ERA_PRESETS: ReadonlyArray<{ year: number; key: string; fallback: string }> = [
  { year: 1914, key: "ui:pro-era-classic", fallback: "Classic · 1914" },
  { year: 1950, key: "ui:pro-era-shin", fallback: "Shin Fuseki · 1950" },
  { year: 1995, key: "ui:pro-era-trad", fallback: "Traditional · 1995" },
  { year: 2023, key: "ui:pro-era-modern", fallback: "Modern · 2023" },
];

export const AI_RANK_VALUES: number[] = AI_RANK_STEPS.map((step) => step.kyu);

export function strengthToIndex(strength: number | null): number {
  if (strength === null) return AI_RANK_STEPS.findIndex((s) => s.kyu === 15);
  const clamped = Math.max(-2, strength);
  const index = AI_RANK_STEPS.findIndex((step) => step.kyu === clamped);
  return index >= 0 ? index : 0;
}

export function indexToStrength(index: number): number {
  const clamped = Math.max(0, Math.min(AI_RANK_STEPS.length - 1, index));
  return AI_RANK_STEPS[clamped].kyu;
}

export function humanStrengthToIndex(strength: number | null): number {
  if (strength === null) return AI_HUMAN_RANK_STEPS.findIndex((s) => s.kyu === 15);
  const index = AI_HUMAN_RANK_STEPS.findIndex((step) => step.kyu === strength);
  return index >= 0 ? index : 0;
}

export function humanIndexToStrength(index: number): number {
  const clamped = Math.max(0, Math.min(AI_HUMAN_RANK_STEPS.length - 1, index));
  return AI_HUMAN_RANK_STEPS[clamped].kyu;
}

export function rankStep(strength: number | null) {
  return AI_HUMAN_RANK_STEPS.find((step) => step.kyu === strength);
}

export function aiStrengthLabel(
  strength: number | null,
  t: (key: string, vars?: Record<string, string | number>, fallback?: string) => string
): string {
  if (strength === null) return t("ui:ai-strongest", undefined, "Strongest (KataGo)");
  const step = rankStep(strength);
  if (!step) return t("ui:ai-custom-strength", undefined, "Custom");
  return t(step.key, undefined, step.fallback);
}
