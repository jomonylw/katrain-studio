import type { EvidencePack } from "./coachTypes";

export type UiIntent =
  | { kind: "highlight_region"; region: [number, number, number, number] }
  | { kind: "show_pv"; move: string; plies: number }
  | { kind: "focus_node"; move_number: number }
  | { kind: "open_panel"; tab: string };

export interface CoachReply {
  say: string;
  ask?: string;
  refs: string[];
  ui: UiIntent[];
  violations: string[];
  fallback: boolean;
}

const UI_KINDS = new Set(["highlight_region", "show_pv", "focus_node", "open_panel"]);

const FALLBACK: Record<string, (lost: number | null, best: string | null) => string> = {
  zh: (lost, best) =>
    best
      ? `这手亏 ${lost ?? "?"} 目，最佳是 ${best}。`
      : `这手亏 ${lost ?? "?"} 目。`,
  cn: (lost, best) =>
    best
      ? `这手亏 ${lost ?? "?"} 目，最佳是 ${best}。`
      : `这手亏 ${lost ?? "?"} 目。`,
  tw: (lost, best) =>
    best ? `這手虧 ${lost ?? "?"} 目，最佳是 ${best}。` : `這手虧 ${lost ?? "?"} 目。`,
  jp: (lost, best) =>
    best ? `この手で ${lost ?? "?"} 目損しました。最善手は ${best} です。` : `この手で ${lost ?? "?"} 目損しました。`,
  ko: (lost, best) =>
    best ? `이 수로 ${lost ?? "?"} 집 손해 봤습니다. 최선수는 ${best}입니다.` : `이 수로 ${lost ?? "?"} 집 손해 봤습니다.`,
  en: (lost, best) =>
    best ? `${lost ?? "?"} points lost; best move ${best}.` : `${lost ?? "?"} points lost.`,
};

interface OfflineLine {
  [lang: string]: (gained: number | null, best: string | null, coords: string | null) => string;
  zh: (gained: number | null, best: string | null, coords: string | null) => string;
  tw: (gained: number | null, best: string | null, coords: string | null) => string;
  en: (gained: number | null, best: string | null, coords: string | null) => string;
}

/** Praise wording: always says *why*, never a bare "well done". */
const PRAISE: OfflineLine = {
  zh: (gained, best, coords) =>
    gained != null && gained > 0
      ? `这手好，多得了 ${gained.toFixed(1)} 目${coords ? `，${coords} 一带先手便宜` : ""}。`
      : `这手好，${best ? `正中要点 ${best}` : "走在要点上"}${coords ? `，${coords} 一带占到了便宜` : ""}。`,
  cn: (gained, best, coords) =>
    gained != null && gained > 0
      ? `这手好，多得了 ${gained.toFixed(1)} 目${coords ? `，${coords} 一带先手便宜` : ""}。`
      : `这手好，${best ? `正中要点 ${best}` : "走在要点上"}${coords ? `，${coords} 一带占到了便宜` : ""}。`,
  tw: (gained, best, coords) =>
    gained != null && gained > 0
      ? `這手好，多得了 ${gained.toFixed(1)} 目${coords ? `，${coords} 一帶先手便宜` : ""}。`
      : `這手好，${best ? `正中要點 ${best}` : "走在要點上"}${coords ? `，${coords} 一帶佔到了便宜` : ""}。`,
  jp: (gained, best, coords) =>
    gained != null && gained > 0
      ? `好手です。${coords ? `${coords} 周辺で` : ""}${gained.toFixed(1)} 目得しました。`
      : `好手です。${best ? `急所の ${best} を的確に捉えています` : "急所を押さえています"}。`,
  ko: (gained, best, coords) =>
    gained != null && gained > 0
      ? `좋은 수입니다. ${coords ? `${coords} 부근에서 ` : ""}${gained.toFixed(1)} 집 이득을 봤습니다.`
      : `좋은 수입니다. ${best ? `급소인 ${best}를 정확히 짚었습니다` : "급소를 정확히 짚었습니다"}.`,
  en: (gained, best, coords) =>
    gained != null && gained > 0
      ? `Good move: you gained ${gained.toFixed(1)} points${coords ? ` around ${coords}` : ""}.`
      : `Good move${best ? `, right on the key point ${best}` : ""}${coords ? `; ${coords} is the vital spot` : ""}.`,
};

/** The opponent moved: warn, never scold. */
const THREAT: OfflineLine = {
  zh: (_g, best, coords) =>
    `对手这手要留意${coords ? `，${coords} 一带` : ""}，${best ? `先走 ${best} 应对` : "先补一手"}。`,
  cn: (_g, best, coords) =>
    `对手这手要留意${coords ? `，${coords} 一带` : ""}，${best ? `先走 ${best} 应对` : "先补一手"}。`,
  tw: (_g, best, coords) =>
    `對手這手要留意${coords ? `，${coords} 一帶` : ""}，${best ? `先走 ${best} 應對` : "先補一手"}。`,
  jp: (_g, best, coords) =>
    `相手の${coords ? `${coords} の` : ""}手に注意が必要です。${best ? `まず ${best} で対応しましょう` : "一手守るのが無難です"}。`,
  ko: (_g, best, coords) =>
    `상대의 ${coords ? `${coords} ` : ""}수에 주의하세요. ${best ? `먼저 ${best}로 응수하세요` : "한 수 보강하세요"}.`,
  en: (_g, best, coords) =>
    `Watch out${coords ? ` around ${coords}` : ""}${best ? `; answer with ${best}` : ""}.`,
};

/** The opponent blundered: a concrete chance. */
const OPPORTUNITY: OfflineLine = {
  zh: (_g, best, coords) =>
    `对手失误了${coords ? `（${coords}）` : ""}，${best ? `走 ${best} 就能吃到` : "抓住机会"}。`,
  cn: (_g, best, coords) =>
    `对手失误了${coords ? `（${coords}）` : ""}，${best ? `走 ${best} 就能吃到` : "抓住机会"}。`,
  tw: (_g, best, coords) =>
    `對手失誤了${coords ? `（${coords}）` : ""}，${best ? `走 ${best} 就能吃到` : "抓住機會"}。`,
  jp: (_g, best, coords) =>
    `相手にミスが出ました${coords ? `（${coords}）` : ""}。${best ? `${best} で厳しく咎められます` : "好機を逃さないようにしましょう"}。`,
  ko: (_g, best, coords) =>
    `상대가 실수했습니다${coords ? `(${coords})` : ""}. ${best ? `${best}로 응징할 기회입니다` : "기회를 잡으세요"}.`,
  en: (_g, best, coords) =>
    `The opponent slipped${coords ? ` at ${coords}` : ""}${best ? `; ${best} punishes it` : ""}.`,
};

function fallbackText(evidence: EvidencePack, lang: string): string {
  const moment = evidence.moment;
  const best = evidence.best?.move ?? null;
  const replyMove = evidence.continuation?.move ?? best;
  const coords = moment?.played ?? null;
  const gained = moment?.points_gained ?? null;
  const tone = moment?.tone ?? "neutral";

  if (tone === "praise") return (PRAISE[lang] || PRAISE.en)(gained, best, coords);
  if (tone === "threat") return (THREAT[lang] || THREAT.en)(gained, replyMove, coords);
  if (tone === "opportunity") return (OPPORTUNITY[lang] || OPPORTUNITY.en)(gained, replyMove, coords);

  // Blame (or neutral): keep the original numeric line, but do not blame the student
  // for the opponent's move.
  if (moment?.by === "opponent") return (THREAT[lang] || THREAT.en)(gained, replyMove, coords);
  const fn = FALLBACK[lang] || FALLBACK.en;
  return fn(moment?.points_lost ?? null, best);
}

/** Template line used when no LLM is configured or reachable (offline degradation). */
export function offlineLine(evidence: EvidencePack, lang: string): string {
  return fallbackText(evidence, lang);
}

function extractJson(raw: string): Record<string, unknown> | null {
  const text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const end = text.lastIndexOf("}");
  if (end < 0) return null;

  // Try from the earliest `{` first, then fall back to later `{` positions (right-to-left).
  // This cleanly recovers valid JSON when an upstream LLM gateway aborts mid-stream
  // (e.g. injecting a safety-filter notice) and retries a fresh `{"say":...}` in the same stream.
  const firstStart = text.indexOf("{");
  if (firstStart < 0 || end <= firstStart) return null;
  try {
    return JSON.parse(text.slice(firstStart, end + 1)) as Record<string, unknown>;
  } catch {
    /* scan subsequent candidate object starts */
  }

  let cursor = text.lastIndexOf("{", end - 1);
  while (cursor > firstStart) {
    try {
      const candidate = JSON.parse(text.slice(cursor, end + 1)) as unknown;
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
        return candidate as Record<string, unknown>;
      }
    } catch {
      /* keep scanning backwards */
    }
    cursor = text.lastIndexOf("{", cursor - 1);
  }
  return null;
}

function extractLastSayFallback(raw: string): string | null {
  const matches = [...raw.matchAll(/"say"\s*:\s*"((?:[^"\\]|\\.)*)/g)];
  if (!matches.length) return null;
  const last = matches[matches.length - 1][1];
  try {
    return JSON.parse(`"${last}"`) as string;
  } catch {
    return last;
  }
}

function numbersIn(text: string): number[] {
  // Coordinates (K10, D4, D4E4…) are checked separately; do not read their digits as numbers.
  const withoutCoords = text.replace(/[A-HJ-T]\d{1,2}/g, " ");
  return (withoutCoords.match(/-?\d+(?:\.\d+)?/g) || [])
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n));
}

function coordsIn(text: string): string[] {
  return text.toUpperCase().match(/[A-HJ-T]\d{1,2}/g) || [];
}

function numberAllowed(value: number, allowed: number[]): boolean {
  return allowed.some((a) => Math.abs(a - value) <= 0.11 || Math.abs(a - value) <= Math.max(0.11, Math.abs(a) * 0.02));
}

/**
 * Split into sentences without breaking decimals.
 *
 * CJK enders end a sentence immediately; a Latin period only ends one before whitespace, so
 * "9.4 points" survives as a single sentence. (A lookbehind would be shorter, but older WebKit
 * builds in the desktop shell do not support it.)
 */
function splitSentences(text: string): string[] {
  const out: string[] = [];
  const chunks = text.match(/[^。！？!?…\n]+[。！？!?…\n]*/g) || [text];
  for (const chunk of chunks) {
    const pieces = chunk.split(/\.\s+/);
    pieces.forEach((piece, index) => {
      const withStop = index < pieces.length - 1 ? `${piece}. ` : piece;
      if (withStop.trim()) out.push(withStop);
    });
  }
  return out;
}

/**
 * Keep at most `maxSentences` sentences and `maxChars` characters.
 *
 * The old version hard-cut at `maxChars * 1.4`, which chopped a Chinese reply mid-clause. Now
 * the sentence budget does the shaping and the character budget is only a backstop.
 */
export function clampToSentences(text: string, maxChars: number, maxSentences: number): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  const parts = splitSentences(trimmed);
  const kept: string[] = [];
  for (const part of parts) {
    if (!part.trim()) continue;
    if (kept.length >= maxSentences) break;
    const length = kept.join("").trim().length + part.trim().length;
    if (kept.length && length > maxChars) break;
    kept.push(part);
  }
  let out = (kept.length ? kept.join("") : parts[0] || trimmed).trim();
  if (out.length > maxChars) {
    const cut = out.slice(0, maxChars);
    const m = cut.match(/^[\s\S]*[。！？.!?…]/);
    out = (m ? m[0] : cut).trim();
  }
  return out;
}

export function validateCoachReply(
  raw: string,
  evidence: EvidencePack,
  lang: string,
  maxChars: number,
  maxSentences = 3
): CoachReply {
  const violations: string[] = [];
  const parsed = extractJson(raw);
  const allowed = evidence.allowed || { coords: [], numbers: [] };
  const allowedNumbers = (allowed.numbers || []).map((n) => Number(n));
  const allowedCoords = new Set((allowed.coords || []).map((c) => String(c).toUpperCase()));

  const factualIssues = (text: string): string[] => {
    const issues: string[] = [];
    for (const c of coordsIn(text)) {
      if (!allowedCoords.has(c)) issues.push(`coord-not-allowed:${c}`);
    }
    const badNumbers = numbersIn(text).filter((n) => !numberAllowed(n, allowedNumbers));
    if (badNumbers.length) issues.push(`number-not-allowed:${badNumbers.join(",")}`);
    return issues;
  };

  // Keep prompt budgets as the target, while giving the post-hoc validator ~30% char
  // headroom (+1 sentence when multi-sentence) so minor overruns are not abruptly chopped
  // right after streaming finishes.
  const guardChars = Math.max(80, Math.round(maxChars * 1.3));
  const guardSentences = maxSentences <= 1 ? 1 : maxSentences + 1;

  if (!parsed) {
    // If the raw string looks like truncated/corrupted JSON containing `"say":`, rescue the last `"say"`
    // string so raw JSON wrapper syntax never leaks to the user.
    const rescued = extractLastSayFallback(raw);
    const cleaned = rescued ?? raw.trim().replace(/^```[a-z]*$/gim, "").trim();
    const text = clampToSentences(cleaned, guardChars, guardSentences);
    if (!text) {
      violations.push("empty-say");
      return {
        say: fallbackText(evidence, lang),
        refs: [],
        ui: [],
        violations,
        fallback: true,
      };
    }
    return { say: text, refs: [], ui: [], violations: factualIssues(text), fallback: false };
  }

  let say = typeof parsed.say === "string" ? parsed.say.trim() : "";
  const ask = typeof parsed.ask === "string" ? parsed.ask.trim() : undefined;
  if (!say) {
    violations.push("empty-say");
    say = fallbackText(evidence, lang);
  }

  const refs: string[] = [];
  for (const r of Array.isArray(parsed.refs) ? parsed.refs : []) {
    const key = String(r).toUpperCase();
    if (allowedCoords.has(key)) refs.push(key);
    else violations.push(`ref-not-allowed:${key}`);
  }

  // coordinates and numbers used inside the sentence must be allow-listed as well
  violations.push(...factualIssues(say));
  if (ask) violations.push(...factualIssues(ask));

  const ui: UiIntent[] = [];
  for (const intent of Array.isArray(parsed.ui) ? parsed.ui : []) {
    const item = intent as Record<string, unknown>;
    if (typeof item?.kind !== "string" || !UI_KINDS.has(item.kind)) {
      violations.push("intent-not-allowed");
      continue;
    }
    if (item.kind === "focus_node" || item.kind === "show_pv") {
      // T3-ish intents are always rendered as a propose-then-click affordance downstream
      ui.push(item as unknown as UiIntent);
    } else if (item.kind === "highlight_region" || item.kind === "open_panel") {
      ui.push(item as unknown as UiIntent);
    }
  }

  // Unlisted coordinates/numbers are recorded for diagnostics but do not replace the
  // answer. Concrete engine metrics are still rendered from `evidence` by the card; the
  // prose is allowed to use general Go knowledge, analogies and unlisted points.
  return {
    say: clampToSentences(say, guardChars, guardSentences),
    ask: ask ? clampToSentences(ask, guardChars, 2) : undefined,
    refs,
    ui,
    violations,
    fallback: false,
  };
}