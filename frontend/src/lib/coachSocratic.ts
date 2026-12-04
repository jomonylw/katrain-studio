import { useKaTrainStore } from "@/stores/useKaTrainStore";

import type { EvidencePack } from "./coachTypes";

export type GuessVerdict = "exact" | "close" | "miss";

export interface GuessJudgement {
  verdict: GuessVerdict;
  pointsLost: number | null;
  best: string | null;
  /** The candidate the guess matched, if any. */
  matched: string | null;
}

/**
 * Judge a guessed point against the analyzed candidates.
 * exact: best move or within 0.8 pts of best; close: within 3.0 pts; otherwise miss.
 */
export function judgeGuess(gtp: string, evidence: EvidencePack): GuessJudgement {
  const guess = (gtp || "").trim().toUpperCase();
  const best = evidence.best?.move ? evidence.best.move.toUpperCase() : null;

  if (best && guess === best) {
    return { verdict: "exact", pointsLost: 0, best, matched: best };
  }
  for (const alt of evidence.alternatives || []) {
    if (!alt.move) continue;
    if (alt.move.toUpperCase() !== guess) continue;
    const lost = alt.points_lost ?? Infinity;
    return {
      verdict: lost <= 0.8 ? "exact" : lost <= 3.0 ? "close" : "miss",
      pointsLost: alt.points_lost ?? null,
      best,
      matched: alt.move.toUpperCase(),
    };
  }
  return { verdict: "miss", pointsLost: null, best, matched: null };
}

/** A guiding hint that never reveals the exact move: quadrant + one fact. */
export function hintFor(evidence: EvidencePack, level: number): string {
  const t = useKaTrainStore.getState().t;
  const best = evidence.best?.move;
  if (!best) {
    return level > 0
      ? t("coach:hint-no-best-weak", undefined, "Check which group is weakest.")
      : t("coach:hint-no-best-liberties", undefined, "Count liberties first.");
  }
  const [szx, szy] = useKaTrainStore.getState().gameState?.board_size ?? [19, 19];
  const letter = best[0].toUpperCase();
  const x = "ABCDEFGHJKLMNOPQRSTUVWXYZ".indexOf(letter);
  const number = parseInt(best.slice(1), 10);
  const y = Number.isFinite(number) ? number - 1 : -1;

  const horizontal =
    x < 0 || x >= szx
      ? ""
      : x < szx / 3
        ? t("coach:quadrant-left", undefined, "left")
        : x >= szx - szx / 3
          ? t("coach:quadrant-right", undefined, "right")
          : "";
  const vertical =
    y < 0 || y >= szy
      ? ""
      : y >= szy - szy / 3
        ? t("coach:quadrant-upper", undefined, "upper")
        : y < szy / 3
          ? t("coach:quadrant-lower", undefined, "lower")
          : "";
  const area =
    horizontal && vertical
      ? t("coach:quadrant-combine", { horizontal, vertical }, `${vertical} ${horizontal}`).trim()
      : horizontal || vertical || t("coach:region-center", undefined, "中腹");
  if (level <= 0) {
    return t(
      "coach:hint-level-0",
      { area },
      "Look at the {area} area first — a group there is short on liberties."
    );
  }
  return t(
    "coach:hint-level-1",
    { area, loss: evidence.moment.points_lost ?? "?" },
    "The best move is near the {area} area; hint: that's how {loss} pts were lost."
  );
}

/** Localised lines for the socratic flow (kept here so the store stays readable). */
const SOCRATIC_TEXTS: Record<string, Record<string, string>> = {
  ask: {
    en: "Where do you think this went wrong? Take a moment and tap where you'd play instead.",
    cn: "你觉得这手的问题在哪？再考虑考虑，点一下你觉得下哪里比较好。",
    tw: "你覺得這手的問題在哪？再考慮考慮，點一下你覺得下哪裡比較好。",
    jp: "この手の問題点はどこだと思いますか？もう一度考えて、良さそうな場所をクリックしてください。",
    ko: "이 수의 문제점이 어디라고 생각하시나요? 다시 생각해 보고 더 좋아 보이는 자리를 클릭해 보세요.",
  },
  again: {
    en: "Try another point?",
    cn: "再试一次？",
    tw: "再試一次？",
    jp: "もう一度試しますか？",
    ko: "다시 시도해 볼까요?",
  },
  exact: {
    en: "Yes, that is the move.",
    cn: "对，就是这个点。",
    tw: "對，就是這個點。",
    jp: "正解です、まさにこの一手です。",
    ko: "맞습니다, 바로 그 자리입니다.",
  },
  exact_alt: {
    en: "Nice find—that's also a strong move (virtually as good as the best).",
    cn: "很不错，这也是好手（和最佳点几乎无差）。",
    tw: "很不錯，這也是好手（和最佳點幾乎無差）。",
    jp: "素晴らしい、これも最善とほぼ同等の好手です。",
    ko: "좋습니다, 최선과 거의 같은 좋은 수입니다.",
  },
  close: {
    en: "Close, but not the best move.",
    cn: "接近了，但还不是最佳。",
    tw: "接近了，但還不是最佳。",
    jp: "惜しいですが、最善手ではありません。",
    ko: "가깝지만 최선의 수는 아닙니다.",
  },
  miss: {
    en: "Not this point.",
    cn: "这个点不对。",
    tw: "這個點不對。",
    jp: "この場所ではありません。",
    ko: "이 자리가 아닙니다.",
  },
  reveal: {
    en: "Let's look at the answer.",
    cn: "我们来看答案。",
    tw: "我們來看答案。",
    jp: "正解を見てみましょう。",
    ko: "정답을 확인해 보겠습니다.",
  },
  rewind: {
    en: "Want to play this move again?",
    cn: "要不要重下这一手？",
    tw: "要不要重下這一手？",
    jp: "この手を打ち直してみますか？",
    ko: "이 수를 다시 두어 보시겠습니까?",
  },
  threat: {
    en: "What is it threatening?",
    cn: "它在威胁什么？",
    tw: "它在威脅什麼？",
    jp: "相手は何を狙っていますか？",
    ko: "상대가 무엇을 노리고 있나요?",
  },
  hint: {
    en: "Hint",
    cn: "提示",
    tw: "提示",
    jp: "ヒント",
    ko: "힌트",
  },
};

export function socraticText(key: string, lang: string): string {
  const table = SOCRATIC_TEXTS[key];
  if (!table) return "";
  const normalized = lang === "zh" ? "cn" : lang;
  return table[normalized] || table.en;
}