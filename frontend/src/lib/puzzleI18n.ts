type TranslateFn = (key: string, params?: Record<string, string | number>, fallback?: string) => string;

const PROMPT_KEY_MAP: Record<string, string> = {
  "下一手，让两颗目标黑棋上下左右相连，成为同一块棋。": "puzzle:prompt-connect-two",
  "两颗白棋相连。数整块棋的气，下一手把目标白棋全部提掉。": "puzzle:prompt-capture-two",
  "两颗目标白棋中间有一个直接连接点。黑棋下一手，占住这个点。": "puzzle:prompt-cut-two",
  "两颗相连黑棋共享气。下一手，让整块棋至少有两口气。": "puzzle:prompt-save-two",
  "先认出两个目标棋块。下一手，把它们连成同一块棋。": "puzzle:prompt-connect-groups",
  "找到目标白棋最后一口气，下一手把它提掉。": "puzzle:prompt-capture-one",
  "辨认两块目标白棋，下一手占住它们之间的直接连接点；不要求判断整盘死活。": "puzzle:prompt-cut-groups",
  "黑棋只剩一口气。下一手，让这块黑棋至少有两口气。": "puzzle:prompt-save-one",
  "白先。分断黑棋的联络，不让对手连成一片。": "puzzle:prompt-w-cut",
  "白先。局部死活计算，走出做活或杀棋的急所。": "puzzle:prompt-w-life-death",
  "白先。找出局部最优下法。": "puzzle:prompt-w-best-local",
  "白先。找出局部最佳手筋与后续变化。": "puzzle:prompt-w-tesuji",
  "白先。把分散的己方棋子连络起来。": "puzzle:prompt-w-connect",
  "白先做活。找出扩大眼位、确保己方棋块净活的急所。": "puzzle:prompt-w-live",
  "黑先。从大局出发，抢占空角、大场或效率最高的地盘要点。": "puzzle:prompt-b-territory",
  "黑先。分断白棋的联络，不让对手连成一片。": "puzzle:prompt-b-cut",
  "黑先。利用白棋棋型上的缺陷（断点/薄味），找出最严厉的打击。": "puzzle:prompt-b-exploit",
  "黑先。找出吃子或打吃的最佳着法。": "puzzle:prompt-b-capture",
  "黑先。找出局部最优下法。": "puzzle:prompt-b-best-local",
  "黑先。找出局部最佳下法（可能涉及做活、杀棋、劫或手筋）。": "puzzle:prompt-b-ggg",
  "黑先。找出局部最佳手筋与后续变化。": "puzzle:prompt-b-tesuji",
  "黑先。找出局部最佳手筋（征子对己方有利）。": "puzzle:prompt-b-tesuji-ladder",
  "黑先。把分散的己方棋子连络起来。": "puzzle:prompt-b-connect",
  "黑先。救出受威胁或被打吃的己方棋子，避免被吃。": "puzzle:prompt-b-save",
  "黑先。白棋刚在标记处提劫（不能立刻回提），找出局部最佳应对。": "puzzle:prompt-b-ko",
  "黑先。补好己方棋型上的缺陷（断点/薄味），防止被对手利用。": "puzzle:prompt-b-defend",
  "黑先。观察局部棋型，找出最佳应手。": "puzzle:prompt-b-shape",
  "黑先。针对白棋刚落下的标记子，找出局部最佳应手。": "puzzle:prompt-b-respond",
  "黑先做活。找出扩大眼位、确保己方棋块净活的急所。": "puzzle:prompt-b-live",
  "黑先杀白。找出破坏对手眼位、净杀白棋的急所。": "puzzle:prompt-b-kill",
  "黑先，提掉任一标记目标。请连续计算；白棋会按题目收录的变化应手。": "puzzle:prompt-b-capture-any",
  "黑先，提掉所有标记目标。请连续计算；白棋会按题目收录的变化应手。": "puzzle:prompt-b-capture-all",
};

const BASICS_TITLE_MAP: Record<string, string> = {
  "救出被打吃的黑棋": "puzzle:title-basics-1",
  "提掉一颗白棋": "puzzle:title-basics-2",
  "把两颗黑棋连起来": "puzzle:title-basics-3",
  "切断两颗白棋": "puzzle:title-basics-4",
  "救出整块黑棋": "puzzle:title-basics-5",
  "提掉整块白棋": "puzzle:title-basics-6",
  "连接两块黑棋": "puzzle:title-basics-7",
  "切断两块白棋": "puzzle:title-basics-8",
};

export function localizePuzzleIntent(intent: string, t: TranslateFn): string {
  switch (intent) {
    case "save_or_capture":
      return t("puzzle:intent-save-capture", undefined, "Save / Capture");
    case "connect_or_cut":
      return t("puzzle:intent-connect-cut", undefined, "Connect / Cut");
    case "life_and_weak_groups":
      return t("puzzle:intent-life-death", undefined, "Life & Death");
    case "territory":
      return t("puzzle:intent-territory", undefined, "Territory");
    default:
      return intent;
  }
}

export function localizePackTitle(packId: string, fallback: string, t: TranslateFn): string {
  return t(`puzzle:pack-${packId}-title`, undefined, fallback);
}

export function localizePackLevel(packId: string, fallback: string, t: TranslateFn): string {
  return t(`puzzle:pack-${packId}-level`, undefined, fallback);
}

export function localizeTierLabel(tier: string, t: TranslateFn): string {
  switch (tier) {
    case "beginner":
      return t("puzzle:tier-beginner", undefined, "Beginner (25k–16k)");
    case "elementary":
      return t("puzzle:tier-elementary", undefined, "Elementary (15k–9k)");
    case "intermediate":
      return t("puzzle:tier-intermediate", undefined, "Intermediate (8k–5k)");
    case "advanced":
      return t("puzzle:tier-advanced", undefined, "Advanced (4k–1k)");
    case "dan":
      return t("puzzle:tier-dan", undefined, "Dan (1D+)");
    default:
      return tier;
  }
}

export function localizePackBadge(badge: string | undefined, t: TranslateFn): string {
  switch (badge) {
    case "curated":
      return t("puzzle:badge-curated", undefined, "Curated");
    case "multi_step":
      return t("puzzle:badge-multi-step", undefined, "Multi-step");
    case "topic_13":
      return t("puzzle:badge-topic-13", undefined, "13×13 Topics");
    case "classic":
      return t("puzzle:badge-classic", undefined, "Classic");
    default:
      return "";
  }
}

export function localizeFoundationsUnit(unit: number, t: TranslateFn): string {
  const defaults: Record<number, string> = {
    1: "Capture",
    2: "Escape",
    3: "Connect",
    4: "Eyes",
    5: "Ladder",
    6: "Net",
    7: "Recount",
    8: "Protect Cut",
    9: "True Eye",
    10: "Legal Move",
  };
  return t(`puzzle:foundations-unit-${unit}`, undefined, defaults[unit] || `Unit ${unit}`);
}

export function resolvePuzzleText(
  i18nMap: Record<string, string> | undefined,
  lang: string,
  fallback: string
): string {
  if (!i18nMap) return fallback;
  return i18nMap[lang] || i18nMap.en || i18nMap.cn || fallback;
}

export function localizePuzzleTitle(title: string, t: TranslateFn): string {
  if (!title) return "";
  const basicKey = BASICS_TITLE_MAP[title];
  if (basicKey) {
    return t(basicKey, undefined, title);
  }
  const classicRef = title.match(/^([a-z0-9_]+):(\d+)$/);
  if (classicRef) {
    const packLabel = localizePackTitle(classicRef[1], classicRef[1], t);
    return `${packLabel} · #${classicRef[2]}`;
  }
  const ggg = title.match(/^Go Game Guru\s*·\s*(基础|进阶|挑战)\s*(\d+)$/);
  if (ggg) {
    const tierKey = ggg[1] === "基础" ? "basic" : ggg[1] === "进阶" ? "medium" : "hard";
    return t(
      `puzzle:title-ggg-${tierKey}`,
      { n: ggg[2] },
      `Go Game Guru · ${tierKey === "basic" ? "Basic" : tierKey === "medium" ? "Intermediate" : "Advanced"} ${ggg[2]}`
    );
  }
  const graded = title.match(/^入门分级题集\s*·\s*第\s*(\d+)\s*题$/);
  if (graded) {
    return t("puzzle:title-graded", { n: graded[1] }, `Graded Beginner · #${graded[1]}`);
  }
  const tesuji = title.match(/^经典手筋\s*501\s*·\s*第\s*(\d+)\s*题$/);
  if (tesuji) {
    return t("puzzle:title-tesuji", { n: tesuji[1] }, `501 Tesuji · #${tesuji[1]}`);
  }
  const capSeq = title.match(/^(.+?)：变化\s*(\d+)$/);
  if (capSeq) {
    return t("puzzle:title-capture-seq", { n: capSeq[2] }, `Capturing Sequence · #${capSeq[2]}`);
  }
  return title;
}

export function localizePuzzlePrompt(prompt: string, t: TranslateFn): string {
  if (!prompt) return "";
  const key = PROMPT_KEY_MAP[prompt];
  if (!key) return prompt;
  return t(key, undefined, prompt);
}
