type TranslateFn = (key: string, params?: Record<string, string | number>, fallback?: string) => string;

/**
 * Format an SGF game result (e.g. "B+R", "W+3.5", "黑+12.5", "白+中盘胜", "Draw")
 * into a beginner-friendly localized label. Unknown formats are returned as-is.
 */
export function formatGameResult(result: string | null | undefined, t: TranslateFn): string {
  if (!result) return "";
  const raw = result.trim();
  if (!raw) return "";

  const upper = raw.toUpperCase();
  if (upper === "0" || upper === "DRAW" || upper === "JIGO" || raw === "和棋" || raw === "持碁" || raw === "무승부") {
    return t("ui:result-draw", undefined, "Draw");
  }
  if (upper === "VOID" || upper === "?") {
    return t("ui:result-void", undefined, "No result");
  }

  const match = raw.match(/^(B|W|Black|White|黑|黒|白|흑|백)\s*\+\s*(.+)$/i);
  if (!match) return raw;

  const sideToken = match[1].toUpperCase();
  const isBlack = sideToken === "B" || sideToken === "BLACK" || match[1] === "黑" || match[1] === "黒" || match[1] === "흑";
  const detail = match[2].trim();
  const detailUpper = detail.toUpperCase();

  if (
    detailUpper === "R" ||
    detailUpper === "RESIGN" ||
    detail === "中盘胜" ||
    detail === "中盤勝" ||
    detail === "中押" ||
    detail === "中押し" ||
    detail === "불계승"
  ) {
    return isBlack
      ? t("ui:result-b-resign", undefined, "Black +R")
      : t("ui:result-w-resign", undefined, "White +R");
  }
  if (
    detailUpper === "T" ||
    detailUpper === "TIME" ||
    detail === "超时" ||
    detail === "超時" ||
    detail === "时间胜" ||
    detail === "時間勝" ||
    detail === "시간승"
  ) {
    return isBlack
      ? t("ui:result-b-time", undefined, "Black +Time")
      : t("ui:result-w-time", undefined, "White +Time");
  }
  if (detailUpper === "F" || detailUpper === "FORFEIT") {
    return isBlack
      ? t("ui:result-b-forfeit", undefined, "Black +Forfeit")
      : t("ui:result-w-forfeit", undefined, "White +Forfeit");
  }
  const numMatch = detail.match(/^(\d+(?:\.\d+)?)\s*(?:目|子|집|pts?)?$/i);
  if (numMatch) {
    const pts = numMatch[1];
    return isBlack
      ? t("ui:result-b-points", { points: pts }, "Black +{points}")
      : t("ui:result-w-points", { points: pts }, "White +{points}");
  }

  return raw;
}

/**
 * Localize a Go rank string saved in any language (e.g. "20级", "20k", "1段", "5d", "15급")
 * into the active UI language (e.g. "20k" in EN, "20级" in CN, "20級" in TW/JP, "20급" in KO).
 */
export function formatRankLabel(rank: string | null | undefined, t: TranslateFn): string {
  if (!rank) return "";
  const raw = rank.trim();
  if (!raw) return "";

  const kyuMatch = raw.match(/^(?:约|約|약|~)?\s*(\d+)\s*(?:k|kyu|级|級|급)$/i);
  if (kyuMatch) {
    const unit = t("strength:kyu", undefined, "k");
    return `${kyuMatch[1]}${unit}`;
  }
  const danMatch = raw.match(/^(?:约|約|약|~)?\s*(\d+)\s*(?:d|dan|段|단)$/i);
  if (danMatch) {
    const unit = t("strength:dan", undefined, "d");
    return `${danMatch[1]}${unit}`;
  }
  return raw;
}

const HUMAN_NAMES = new Set(["人类", "人類", "human", "人間", "사람", "mensch", "humano", "humain", "человек", "i̇nsan", "insan", "людина"]);
const NORMAL_GAME_LABELS = new Set(["分先对局", "分先對局", "normal game", "even game", "通常対局", "일반 대국", "normale partie", "normal", "обычная", "normal oyun", "звичайна"]);
const TEACH_GAME_LABELS = new Set(["教学对局", "教學對局", "teaching game", "teaching", "指導碁", "지도 대국"]);

/**
 * Localize default saved player names (e.g. "人类 (分先对局)", "AI 20级") to the current UI language,
 * while leaving custom user-entered player names untouched.
 */
export function formatPlayerName(name: string | null | undefined, t: TranslateFn): string {
  if (!name) return "";
  const raw = name.trim();
  if (!raw) return "";

  // "AI 20级" / "AI 18k"
  const aiMatch = raw.match(/^AI\s+(.+)$/i);
  if (aiMatch) {
    return `AI ${formatRankLabel(aiMatch[1], t)}`;
  }

  // "人类 (分先对局)" / "Human (Normal Game)"
  const parenMatch = raw.match(/^(.+?)\s*[（(](.+?)[）)]$/);
  if (parenMatch) {
    const base = parenMatch[1].trim();
    const mode = parenMatch[2].trim();
    if (HUMAN_NAMES.has(base.toLowerCase())) {
      const human = t("player:human", undefined, "Human");
      if (NORMAL_GAME_LABELS.has(mode.toLowerCase())) {
        return `${human} (${t("game:normal", undefined, "Normal Game")})`;
      }
      if (TEACH_GAME_LABELS.has(mode.toLowerCase())) {
        return `${human} (${t("game:teach", undefined, "Teaching Game")})`;
      }
      return `${human} (${mode})`;
    }
  }

  if (HUMAN_NAMES.has(raw.toLowerCase())) {
    return t("player:human", undefined, "Human");
  }

  return raw;
}

const WEAKNESS_TAG_KEYS: Record<string, string> = {
  "死活漏算": "life_death_miss",
  "漏看叫吃 / 没数气": "atari_liberties",
  "对杀气紧": "capturing_race",
  "紧跟对手随手应": "puppy_go",
  "方向对了选点差一格": "shape_off_by_one",
  "大局方向": "whole_board",
  "官子小亏": "endgame_leak",
  "中盘战斗": "middle_game_fight",
};

export function localizeWeaknessTag(tag: string, t: TranslateFn): string {
  const slug = WEAKNESS_TAG_KEYS[tag];
  if (!slug) return tag;
  return t(`coach:tag-${slug}`, undefined, tag);
}

export function localizeWeaknessAdvice(tag: string, fallbackText: string, t: TranslateFn): string {
  const slug = WEAKNESS_TAG_KEYS[tag];
  if (!slug) return fallbackText;
  return t(`coach:advice-${slug}`, undefined, fallbackText);
}
