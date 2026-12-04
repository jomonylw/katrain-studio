import { useState } from "react";
import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Compass,
  Contrast,
  Crown,
  Feather,
  Flame,
  Grid3x3,
  Lock,
  Scale,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  Swords,
  Target,
  TrendingUp,
  Trophy,
  Zap,
} from "lucide-react";

import { formatGameResult, formatRankLabel } from "@/lib/formatGameResult";
import { cn } from "@/lib/utils";
import type { AchievementRarity } from "@/stores/feedbackStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export interface TrackTier {
  index: number;
  target: number;
  rarity: AchievementRarity;
  label?: string | null;
  unlocked: boolean;
}

export interface AchievementTrack {
  id: string;
  category: string;
  icon: string;
  current_value: number;
  achieved_tier: number;
  max_tiers: number;
  rarity: AchievementRarity;
  next_target: number;
  next_label?: string | null;
  current_label?: string | null;
  completed: boolean;
  unlocked_at: number | null;
  tiers: TrackTier[];
}

export interface AchievementMilestone {
  id: string;
  category: string;
  rarity: AchievementRarity;
  icon: string;
  target: number;
  current: number;
  unlocked: boolean;
  unlocked_at: number | null;
}

export interface HallOfFameEntry {
  tier: "divine" | "brilliant";
  game_id: string | null;
  move_number: number;
  gtp: string;
  board_size: number | null;
  ts: number;
  player?: "B" | "W" | null;
  ai_rank?: string | null;
  end_result?: string | null;
  outcome?: "win" | "loss" | "unknown";
  score_gap?: number | null;
  wr_gap?: number | null;
}

export interface CareerLevelInfo {
  level: number;
  max_level: number;
  title_key: string;
  ap: number;
  current_floor: number;
  next_level?: number | null;
  next_target: number | null;
  next_min_board?: number;
  next_min_ai_rank?: string;
  ap_ready?: boolean;
  gate_met?: boolean;
  blocked_by_gate?: boolean;
  progress_pct: number;
}

export interface AchievementsSummary {
  level_info: CareerLevelInfo;
  totals: {
    best_count: number;
    brilliant_count: number;
    divine_count: number;
    max_streak: number;
  };
  unlocked_count: number;
  total_count: number;
  hall_of_fame: HallOfFameEntry[];
  tracks: AchievementTrack[];
  milestones: AchievementMilestone[];
}

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

function renderIcon(name: string, className: string) {
  switch (name) {
    case "star":
      return <Star className={className} />;
    case "sparkles":
      return <Sparkles className={className} />;
    case "zap":
      return <Zap className={className} />;
    case "flame":
      return <Flame className={className} />;
    case "crown":
      return <Crown className={className} />;
    case "swords":
      return <Swords className={className} />;
    case "shield":
      return <Shield className={className} />;
    case "shield-check":
      return <ShieldCheck className={className} />;
    case "target":
      return <Target className={className} />;
    case "trending-up":
      return <TrendingUp className={className} />;
    case "grid":
      return <Grid3x3 className={className} />;
    case "compass":
      return <Compass className={className} />;
    case "calendar":
      return <Calendar className={className} />;
    case "book-open":
      return <BookOpen className={className} />;
    case "check-circle":
      return <CheckCircle2 className={className} />;
    case "scale":
      return <Scale className={className} />;
    case "contrast":
      return <Contrast className={className} />;
    case "award":
      return <Award className={className} />;
    case "feather":
      return <Feather className={className} />;
    default:
      return <Trophy className={className} />;
  }
}

function formatDateTime(ts: number | null): string {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${m}/${day} ${hh}:${mm}`;
}

function formatShortDate(ts: number | null): string {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}/${m}/${day}`;
}

const RARITY_STYLES: Record<
  AchievementRarity,
  { card: string; iconBg: string; iconFg: string; pill: string; bar: string; dot: string }
> = {
  bronze: {
    card: "border-amber-700/30 bg-amber-700/[0.04]",
    iconBg: "bg-amber-700/14",
    iconFg: "text-amber-700 dark:text-amber-400",
    pill: "bg-amber-700/12 text-amber-800 dark:text-amber-300",
    bar: "bg-amber-700/75",
    dot: "bg-amber-700 dark:bg-amber-400",
  },
  silver: {
    card: "border-sky-500/35 bg-sky-500/[0.045]",
    iconBg: "bg-sky-500/15",
    iconFg: "text-sky-600 dark:text-sky-400",
    pill: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
    bar: "bg-sky-500",
    dot: "bg-sky-500",
  },
  gold: {
    card: "border-amber-500/45 bg-amber-500/[0.06]",
    iconBg: "bg-amber-500/18",
    iconFg: "text-amber-600 dark:text-amber-400",
    pill: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
    bar: "bg-amber-500",
    dot: "bg-amber-500",
  },
  emerald: {
    card: "border-emerald-500/45 bg-emerald-500/[0.06]",
    iconBg: "bg-emerald-500/18",
    iconFg: "text-emerald-600 dark:text-emerald-400",
    pill: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    bar: "bg-emerald-500",
    dot: "bg-emerald-500",
  },
  amethyst: {
    card: "border-violet-500/45 bg-violet-500/[0.07]",
    iconBg: "bg-violet-500/18",
    iconFg: "text-violet-600 dark:text-violet-300",
    pill: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
    bar: "bg-violet-500",
    dot: "bg-violet-500",
  },
  divine: {
    card: "border-purple-500/55 bg-gradient-to-br from-purple-500/[0.11] to-amber-500/[0.08]",
    iconBg: "bg-purple-500/20",
    iconFg: "text-purple-600 dark:text-purple-300",
    pill: "bg-purple-500/18 text-purple-700 dark:text-purple-200",
    bar: "bg-gradient-to-r from-purple-500 to-amber-500",
    dot: "bg-purple-500",
  },
};

type SectionFilter = "all" | "tracks" | "milestones";

export function AchievementsView({
  data,
  onJumpToMove,
}: {
  data: AchievementsSummary;
  onJumpToMove: (gameId: string, moveNumber: number) => void;
}) {
  const t = useKaTrainStore((s) => s.t);
  const [showAllHof, setShowAllHof] = useState(false);
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "unlocked" | "locked">("all");

  const lv = data.level_info;
  const visibleHof = showAllHof ? data.hall_of_fame : data.hall_of_fame.slice(0, 6);

  const filteredTracks = (data.tracks || []).filter((tr) => {
    if (statusFilter === "unlocked") return tr.achieved_tier > 0;
    if (statusFilter === "locked") return !tr.completed;
    return true;
  });

  const filteredMilestones = (data.milestones || []).filter((m) => {
    if (statusFilter === "unlocked") return m.unlocked;
    if (statusFilter === "locked") return !m.unlocked;
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Career Rank Title Banner + 4 KPIs */}
      <section className="rounded-xl border border-border/75 bg-secondary/20 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500/20 to-purple-500/20 border border-amber-500/35">
              <Crown className="h-4.5 w-4.5 text-amber-600 dark:text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-primary/15 px-1.5 py-0.2 font-mono text-[10.5px] font-bold text-primary">
                  Lv.{lv.level}
                </span>
                <span className="text-sm font-bold text-foreground">
                  {t(`ui:ach-level-${lv.title_key}`, undefined, `Level ${lv.level}`)}
                </span>
              </div>
              <div className="text-[10.5px] tabular-nums text-muted-foreground">
                {lv.next_target !== null
                  ? t(
                      "ui:ach-ap-progress",
                      { ap: lv.ap, next: lv.next_target },
                      `${lv.ap} / ${lv.next_target} AP`
                    )
                  : t("ui:ach-ap-max", { ap: lv.ap }, `${lv.ap} AP · Max Level`)}
              </div>
            </div>
          </div>

          <div className="text-right tabular-nums">
            <div className="text-xs font-semibold text-foreground">
              {t(
                "ui:ach-tiers-summary",
                { unlocked: data.unlocked_count, total: data.total_count },
                `${data.unlocked_count} / ${data.total_count} tiers`
              )}
            </div>
            <div className="text-[10px] text-muted-foreground">
              {Math.round((data.unlocked_count / Math.max(1, data.total_count)) * 100)}%
            </div>
          </div>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
          <div
            className={cn(
              "h-full rounded-full transition-all duration-300",
              lv.blocked_by_gate
                ? "bg-gradient-to-r from-amber-500 to-orange-500"
                : "bg-gradient-to-r from-amber-500 via-emerald-500 to-purple-500"
            )}
            style={{ width: `${lv.progress_pct}%` }}
          />
        </div>

        {lv.next_level != null && lv.next_min_ai_rank ? (
          (() => {
            const boardLabel =
              (lv.next_min_board ?? 0) >= 19
                ? t("ui:ach-gate-board-19", undefined, "19×19")
                : (lv.next_min_board ?? 0) >= 13
                  ? t("ui:ach-gate-board-13", undefined, "13×13+")
                  : t("ui:ach-gate-board-any", undefined, "Any board");
            const rankLabel = lv.next_min_ai_rank.toUpperCase();
            if (lv.blocked_by_gate) {
              return (
                <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  <Swords className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {t(
                      "ui:ach-gate-blocked",
                      { board: boardLabel, rank: rankLabel, nextLevel: lv.next_level },
                      `AP ready · Beat ${rankLabel}+ AI on ${boardLabel} to reach Lv.${lv.next_level}`
                    )}
                  </span>
                </div>
              );
            }
            return (
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  {lv.gate_met ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  ) : (
                    <Target className="h-3.5 w-3.5 shrink-0 text-muted-foreground/80" />
                  )}
                  <span>
                    {t(
                      "ui:ach-gate-req",
                      { board: boardLabel, rank: rankLabel, nextLevel: lv.next_level },
                      `Lv.${lv.next_level} trial: Beat ${rankLabel}+ AI on ${boardLabel}`
                    )}
                  </span>
                </div>
                {lv.gate_met && (
                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                    {t("ui:ach-gate-met", undefined, "Met")}
                  </span>
                )}
              </div>
            );
          })()
        ) : null}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
          <div className="rounded-lg border border-border/60 bg-card/80 px-2.5 py-2">
            <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
              <Star className="h-3 w-3 text-amber-500" />
              <span>{t("ui:ach-stat-best", undefined, "AI Best Moves")}</span>
            </div>
            <div className="mt-0.5 text-base font-bold tabular-nums text-foreground">
              {data.totals.best_count}
            </div>
          </div>
          <div className="rounded-lg border border-border/60 bg-card/80 px-2.5 py-2">
            <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
              <Sparkles className="h-3 w-3 text-cyan-500" />
              <span>{t("ui:ach-stat-brilliant", undefined, "Brilliant Moves")}</span>
            </div>
            <div className="mt-0.5 text-base font-bold tabular-nums text-foreground">
              {data.totals.brilliant_count}
            </div>
          </div>
          <div className="rounded-lg border border-border/60 bg-card/80 px-2.5 py-2">
            <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
              <Zap className="h-3 w-3 text-purple-500" />
              <span>{t("ui:ach-stat-divine", undefined, "Divine Moves")}</span>
            </div>
            <div className="mt-0.5 text-base font-bold tabular-nums text-foreground">
              {data.totals.divine_count}
            </div>
          </div>
          <div className="rounded-lg border border-border/60 bg-card/80 px-2.5 py-2">
            <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
              <Flame className="h-3 w-3 text-orange-500" />
              <span>{t("ui:ach-stat-streak", undefined, "Best Streak")}</span>
            </div>
            <div className="mt-0.5 text-base font-bold tabular-nums text-foreground">
              {data.totals.max_streak}
            </div>
          </div>
        </div>
      </section>

      {/* Hall of Fame Showcase (2-column Editorial Cards) */}
      {data.hall_of_fame.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <Crown className="h-3.5 w-3.5 text-amber-500" />
              {t("ui:ach-hof-title", undefined, "Hall of Fame Moments")}
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-[10.5px] text-muted-foreground">
                {t("ui:ach-hof-hint", undefined, "Click a moment to replay that move")}
              </span>
              {data.hall_of_fame.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllHof((v) => !v)}
                  className="text-[10.5px] font-medium text-primary hover:underline cursor-pointer"
                >
                  {showAllHof
                    ? t("ui:ach-hof-collapse", undefined, "Collapse")
                    : t("ui:ach-hof-show-all", { count: data.hall_of_fame.length }, `Show all (${data.hall_of_fame.length})`)}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {visibleHof.map((entry, idx) => {
              const isDivine = entry.tier === "divine";
              const clickable = Boolean(entry.game_id);
              const hasScoreGap = typeof entry.score_gap === "number" && entry.score_gap >= 0.8;
              const hasWrGap = !hasScoreGap && typeof entry.wr_gap === "number" && entry.wr_gap >= 0.04;
              return (
                <button
                  key={`${entry.game_id ?? "live"}-${entry.move_number}-${entry.gtp}-${idx}`}
                  type="button"
                  disabled={!clickable}
                  onClick={() => {
                    if (entry.game_id) onJumpToMove(entry.game_id, entry.move_number);
                  }}
                  className={cn(
                    "group flex flex-col gap-1.5 rounded-xl border border-l-2 px-3 py-2 text-left transition-all",
                    isDivine
                      ? "border-purple-500/35 border-l-purple-500 bg-gradient-to-r from-purple-500/[0.08] to-amber-500/[0.04]"
                      : "border-border/75 border-l-cyan-500 bg-card/75",
                    clickable
                      ? "hover:border-primary/45 hover:bg-secondary/35 cursor-pointer"
                      : "opacity-80 cursor-default"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold",
                          isDivine
                            ? "bg-purple-500/15 text-purple-700 dark:text-purple-300"
                            : "bg-cyan-500/12 text-cyan-700 dark:text-cyan-300"
                        )}
                      >
                        {isDivine ? (
                          <Zap className="h-3 w-3 fill-current" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        {isDivine
                          ? t("ui:feedback-divine", undefined, "Divine Move")
                          : t("ui:feedback-brilliant", undefined, "Brilliant")}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground tabular-nums truncate">
                        <span>{t("coach:move-number", { move: entry.move_number }, `Move ${entry.move_number}`)}</span>
                        <span className="text-muted-foreground/50">·</span>
                        {entry.player && (
                          <span
                            className={cn(
                              "inline-block h-2.5 w-2.5 shrink-0 rounded-full border",
                              entry.player === "B"
                                ? "bg-zinc-900 border-zinc-700 dark:bg-zinc-100 dark:border-zinc-300"
                                : "bg-white border-zinc-400 dark:bg-zinc-800 dark:border-zinc-500"
                            )}
                          />
                        )}
                        <span className="font-mono">{entry.gtp}</span>
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                      {formatDateTime(entry.ts)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                      {entry.board_size && (
                        <span className="shrink-0 rounded bg-secondary px-1.5 py-0.2 text-[10px] font-medium text-foreground/80">
                          {entry.board_size}×{entry.board_size}
                        </span>
                      )}
                      {entry.ai_rank && <span className="shrink-0">vs {formatRankLabel(entry.ai_rank, t)}</span>}
                      {entry.end_result && (
                        <span
                          className={cn(
                            "shrink-0 rounded px-1.5 py-0.2 text-[10px] font-medium",
                            entry.outcome === "win"
                              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                              : entry.outcome === "loss"
                                ? "bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                : "bg-secondary text-muted-foreground"
                          )}
                        >
                          {formatGameResult(entry.end_result, t)}
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {hasScoreGap && (
                        <span className="rounded bg-amber-500/12 px-1.5 py-0.2 text-[10px] font-medium tabular-nums text-amber-700 dark:text-amber-300">
                          {t(
                            "ui:ach-hof-gap-pts",
                            { pts: entry.score_gap!.toFixed(1) },
                            `+${entry.score_gap!.toFixed(1)} vs #2`
                          )}
                        </span>
                      )}
                      {hasWrGap && (
                        <span className="rounded bg-amber-500/12 px-1.5 py-0.2 text-[10px] font-medium tabular-nums text-amber-700 dark:text-amber-300">
                          {t(
                            "ui:ach-hof-gap-wr",
                            { pct: Math.round(entry.wr_gap! * 100) },
                            `+${Math.round(entry.wr_gap! * 100)}% WR`
                          )}
                        </span>
                      )}
                      {clickable && (
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Compact Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
        <div className="inline-flex items-center rounded-lg bg-secondary/70 p-0.5 text-[11px]">
          {(
            [
              { id: "all", label: t("ui:ach-filter-all", undefined, "All") },
              { id: "tracks", label: t("ui:ach-section-tracks", undefined, "Progressive Tracks") },
              { id: "milestones", label: t("ui:ach-section-milestones", undefined, "Highlights") },
            ] as { id: SectionFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSectionFilter(tab.id)}
              className={cn(
                "rounded-md px-2.5 py-0.5 transition-colors cursor-pointer",
                sectionFilter === tab.id
                  ? "bg-card text-foreground font-medium shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center rounded-lg bg-secondary/70 p-0.5 text-[11px]">
          {(
            [
              { id: "all", label: t("ui:ach-filter-all", undefined, "All") },
              { id: "unlocked", label: t("ui:ach-unlocked", undefined, "Unlocked") },
              { id: "locked", label: t("ui:ach-in-progress", undefined, "In Progress") },
            ] as const
          ).map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStatusFilter(st.id)}
              className={cn(
                "rounded-md px-2 py-0.5 transition-colors cursor-pointer",
                statusFilter === st.id
                  ? "bg-card text-foreground font-medium shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>

      {/* 12 Progressive Tiered Tracks */}
      {(sectionFilter === "all" || sectionFilter === "tracks") && filteredTracks.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-foreground/90">
              {t("ui:ach-section-tracks", undefined, "Progressive Tracks")}
            </h3>
            <span className="text-[10.5px] text-muted-foreground">
              {t("ui:ach-tracks-hint", undefined, "Multi-tier career ladders up to 1,000 games & 5D")}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {filteredTracks.map((tr) => {
              const hasAny = tr.achieved_tier > 0;
              const st = RARITY_STYLES[tr.rarity] || RARITY_STYLES.bronze;
              const progPct = tr.completed
                ? 100
                : tr.next_target > 0
                  ? Math.min(100, Math.round((tr.current_value / tr.next_target) * 100))
                  : 0;
              const nextDisplay = tr.next_label
                ? tr.next_label
                : `${tr.current_value} / ${tr.next_target}`;

              return (
                <div
                  key={tr.id}
                  className={cn(
                    "rounded-xl border p-3 transition-colors flex flex-col justify-between gap-2.5",
                    hasAny ? st.card : "border-border/60 bg-secondary/15 opacity-82"
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                        hasAny ? st.iconBg : "bg-secondary/70"
                      )}
                    >
                      {hasAny ? (
                        renderIcon(tr.icon, cn("h-4 w-4", st.iconFg))
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-foreground truncate">
                          {t(`ui:ach-${tr.id}-title`, undefined, tr.id)}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-1.5 py-0.2 text-[9.5px] font-semibold tabular-nums",
                            hasAny ? st.pill : "bg-secondary text-muted-foreground"
                          )}
                        >
                          {hasAny
                            ? `${ROMAN[tr.achieved_tier] || tr.achieved_tier} · ${t(`ui:ach-rarity-${tr.rarity}`, undefined, tr.rarity)}`
                            : `0/${tr.max_tiers}`}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                        {t(`ui:ach-${tr.id}-desc`, undefined, "")}
                      </p>
                    </div>
                  </div>

                  {/* Tier step dots + progress bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1" title={`${tr.achieved_tier} / ${tr.max_tiers}`}>
                        {tr.tiers.map((td) => (
                          <span
                            key={td.index}
                            title={td.label ? `${td.label}` : `${td.target}`}
                            className={cn(
                              "h-1.5 w-1.5 rounded-full transition-colors",
                              td.unlocked ? st.dot : "bg-border"
                            )}
                          />
                        ))}
                      </div>
                      <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
                        {tr.completed
                          ? t("ui:ach-maxed", undefined, "MAX")
                          : tr.next_label
                            ? t("ui:ach-next-rank", { rank: tr.next_label }, `Next: ${tr.next_label}`)
                            : nextDisplay}
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className={cn("h-full rounded-full transition-all", hasAny ? st.bar : "bg-primary/55")}
                        style={{ width: `${progPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 10 Standalone Highlight Milestones */}
      {(sectionFilter === "all" || sectionFilter === "milestones") && filteredMilestones.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-foreground/90">
            {t("ui:ach-section-milestones", undefined, "Special Highlights")}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {filteredMilestones.map((item) => {
              const st = RARITY_STYLES[item.rarity] || RARITY_STYLES.bronze;
              const progPct =
                item.target > 0 ? Math.min(100, Math.round((item.current / item.target) * 100)) : 0;
              return (
                <div
                  key={item.id}
                  className={cn(
                    "rounded-xl border p-3 transition-colors flex flex-col justify-between gap-2",
                    item.unlocked ? st.card : "border-border/60 bg-secondary/15 opacity-78"
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                        item.unlocked ? st.iconBg : "bg-secondary/70"
                      )}
                    >
                      {item.unlocked ? (
                        renderIcon(item.icon, cn("h-4 w-4", st.iconFg))
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-foreground truncate">
                          {t(`ui:ach-${item.id}-title`, undefined, item.id)}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-1.5 py-0.2 text-[9.5px] font-medium",
                            item.unlocked ? st.pill : "bg-secondary text-muted-foreground"
                          )}
                        >
                          {t(`ui:ach-rarity-${item.rarity}`, undefined, item.rarity)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                        {t(`ui:ach-${item.id}-desc`, undefined, "")}
                      </p>
                    </div>
                  </div>

                  {item.unlocked ? (
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-0.5">
                      <span className="font-medium text-emerald-600 dark:text-emerald-400">
                        {t("ui:ach-unlocked", undefined, "Unlocked")}
                      </span>
                      <span className="tabular-nums">{formatShortDate(item.unlocked_at)}</span>
                    </div>
                  ) : (
                    <div className="space-y-1 pt-0.5">
                      <div className="flex items-center justify-between text-[10px] tabular-nums text-muted-foreground">
                        <span>{t("ui:ach-progress", undefined, "Progress")}</span>
                        <span>
                          {item.current} / {item.target}
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-secondary">
                        <div
                          className="h-full rounded-full bg-primary/65 transition-all"
                          style={{ width: `${progPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
