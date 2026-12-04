import { useCallback, useEffect, useState } from "react";
import {
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  FolderOpen,
  History,
  Loader2,
  Pencil,
  Play,
  Save,
  Search,
  Sparkles,
  Star,
  Target,
  Trash2,
  Zap,
} from "lucide-react";

import { ArchiveBackupControls } from "@/components/modals/ArchiveBackupControls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatGameResult, formatPlayerName, formatRankLabel } from "@/lib/formatGameResult";
import { cn } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export interface HistoryGameEntry {
  game_id: string;
  started_at: number;
  updated_at: number;
  board_size: [number, number];
  komi: number;
  handicap: number;
  black_name: string;
  white_name: string;
  black_is_ai: boolean;
  white_is_ai: boolean;
  human_color: "B" | "W" | null;
  ai_rank: string | null;
  move_count: number;
  end_result: string | null;
  analyzed_moves: number;
  blunder_count: number;
  mean_loss: number | null;
  review_status: "unreviewed" | "in_progress" | "reviewed";
  action_rule: string | null;
  starred: boolean;
  note: string;
  feel?: {
    best_count: number;
    brilliant_count: number;
    divine_count: number;
    max_streak: number;
  } | null;
}

const PAGE_SIZE = 20;

interface RecentRule {
  game_id: string;
  action_rule: string;
  updated_at?: number;
  board_size?: [number, number];
}

type FilterKind = "all" | "unreviewed" | "unfinished" | "starred";

function formatTime(ts: number): string {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  return sameYear
    ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function GameHistoryDialog() {
  const activeModal = useKaTrainStore((s) => s.activeModal);
  const closeModal = useKaTrainStore((s) => s.closeModal);
  const rpc = useKaTrainStore((s) => s.rpc);
  const setStatusToast = useKaTrainStore((s) => s.setStatusToast);
  const currentGameId = useKaTrainStore((s) => s.gameState?.game_id ?? null);
  const currentMoves = useKaTrainStore((s) => s.gameState?.move_number ?? 0);
  const t = useKaTrainStore((s) => s.t);
  const startInterview = useCoachStore((s) => s.startInterview);
  const refreshHistoryCount = useCoachStore((s) => s.refreshHistoryCount);
  const refreshProblemCount = useCoachStore((s) => s.refreshProblemCount);

  const open = activeModal === "game-history";

  const [filter, setFilter] = useState<FilterKind>("all");
  const [boardSize, setBoardSize] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [games, setGames] = useState<HistoryGameEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [unreviewedCount, setUnreviewedCount] = useState(0);
  const [recentRules, setRecentRules] = useState<RecentRule[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");

  useEffect(() => {
    setPage(1);
  }, [filter, boardSize, query, open]);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await rpc<{
        games: HistoryGameEntry[];
        total: number;
        filtered_total?: number;
        unreviewed_count: number;
        recent_rules: RecentRule[];
      }>("history_list", {
        filter,
        board_size: boardSize,
        query,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      });
      setGames(res.games || []);
      setTotal(res.total || 0);
      setFilteredTotal(res.filtered_total ?? res.total ?? 0);
      setUnreviewedCount(res.unreviewed_count || 0);
      setRecentRules(res.recent_rules || []);
    } finally {
      setLoading(false);
    }
  }, [rpc, filter, boardSize, query, page]);

  useEffect(() => {
    if (!open) return;
    void loadList();
  }, [open, loadList]);

  const handleSaveCurrent = async () => {
    setBusyId("__save_current__");
    try {
      const res = await rpc<{ ok: boolean }>("history_save_current", { force: true });
      if (res?.ok) {
        setStatusToast({
          message: t("ui:history-saved-current", undefined, "Current game archived to history"),
          level: 0,
          ts: Date.now(),
        });
        await loadList();
        void refreshHistoryCount();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleLoad = async (entry: HistoryGameEntry, mode: "play" | "analyze", openReview: boolean) => {
    setBusyId(entry.game_id);
    try {
      const res = await rpc<{ ok?: boolean; error?: string }>("history_load", {
        game_id: entry.game_id,
        mode,
        rewind: false,
      });
      if (res?.ok) {
        closeModal();
        if (openReview) {
          setTimeout(() => void startInterview(), 120);
        }
      } else if (res?.error) {
        setStatusToast({ message: res.error, level: 2, ts: Date.now() });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleExtractProblems = async (entry: HistoryGameEntry) => {
    setBusyId(entry.game_id);
    try {
      if (currentGameId !== entry.game_id) {
        const loadRes = await rpc<{ ok?: boolean }>("history_load", {
          game_id: entry.game_id,
          mode: "analyze",
          rewind: false,
        });
        if (!loadRes?.ok) return;
      }
      const genRes = await rpc<{ problems?: unknown[] }>("coach_generate_problems", {
        limit: 5,
        min_points_lost: 3,
      });
      const count = genRes?.problems?.length ?? 0;
      void refreshProblemCount();
      setStatusToast({
        message:
          count > 0
            ? t("ui:history-extracted-problems", { count }, "Extracted {count} problem(s) into Practice Studio")
            : t("ui:history-no-problems", undefined, "No new mistakes above 3 pts found in this game"),
        level: 0,
        ts: Date.now(),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStar = async (entry: HistoryGameEntry) => {
    const next = !entry.starred;
    setGames((prev) => prev.map((g) => (g.game_id === entry.game_id ? { ...g, starred: next } : g)));
    await rpc("history_update_meta", { game_id: entry.game_id, starred: next });
  };

  const handleSaveNote = async (gameId: string) => {
    const trimmed = noteDraft.trim();
    setGames((prev) => prev.map((g) => (g.game_id === gameId ? { ...g, note: trimmed } : g)));
    setEditingNoteId(null);
    await rpc("history_update_meta", { game_id: gameId, note: trimmed });
  };

  const handleDelete = async (entry: HistoryGameEntry) => {
    setBusyId(entry.game_id);
    try {
      const res = await rpc<{ ok: boolean }>("history_delete", { game_id: entry.game_id });
      if (res?.ok) {
        setGames((prev) => prev.filter((g) => g.game_id !== entry.game_id));
        setTotal((v) => Math.max(0, v - 1));
        void refreshHistoryCount();
      }
    } finally {
      setBusyId(null);
    }
  };

  const filterButtons: { id: FilterKind; label: string }[] = [
    { id: "all", label: t("ui:history-filter-all", undefined, "All") },
    {
      id: "unreviewed",
      label:
        unreviewedCount > 0
          ? `${t("ui:history-filter-unreviewed", undefined, "To Review")} (${unreviewedCount})`
          : t("ui:history-filter-unreviewed", undefined, "To Review"),
    },
    { id: "unfinished", label: t("ui:history-filter-unfinished", undefined, "Unfinished") },
    { id: "starred", label: t("ui:history-filter-starred", undefined, "Starred") },
  ];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeModal()}>
      <DialogContent className="flex max-w-3xl h-[84vh] flex-col gap-3">
        <DialogHeader className="shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <div>
              <DialogTitle className="flex items-center gap-2 text-base">
                <History className="h-4 w-4 text-primary" />
                {t("ui:history-title", undefined, "Game History")}
                <span className="text-xs font-normal text-muted-foreground tabular-nums">({total})</span>
              </DialogTitle>
              <DialogDescription className="text-[11px] text-muted-foreground">
                {t(
                  "ui:history-description",
                  undefined,
                  "Games with 4+ moves are auto-saved with KataGo analysis. Resume unfinished games or jump straight into review."
                )}
              </DialogDescription>
            </div>
            <div className="flex flex-wrap items-start justify-end gap-1.5">
              {currentMoves > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyId === "__save_current__"}
                  onClick={() => void handleSaveCurrent()}
                >
                  {busyId === "__save_current__" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {t("ui:history-archive-now", undefined, "Save Current Game")}
                </Button>
              )}
              <ArchiveBackupControls variant="toolbar" onImported={() => void loadList()} />
            </div>
          </div>
        </DialogHeader>

        {/* Recent Action Rules notebook */}
        {recentRules.length > 0 && (
          <div className="shrink-0 rounded-xl border border-primary/25 bg-primary/6 px-3 py-2 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-primary">
              <Bookmark className="h-3.5 w-3.5" />
              <span>{t("ui:history-recent-rules", undefined, "Recent Action Rules")}</span>
            </div>
            <div className="space-y-1">
              {recentRules.slice(0, 3).map((r) => (
                <div key={r.game_id} className="flex items-start gap-2 text-[11px] leading-snug text-foreground/90">
                  <span className="mt-0.5 shrink-0 rounded bg-primary/15 px-1 text-[10px] font-mono text-primary">
                    {r.board_size ? `${r.board_size[0]}×${r.board_size[1]}` : "Go"}
                  </span>
                  <span className="line-clamp-2">{r.action_rule}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Filter bar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <div className="flex items-center gap-0.5 rounded-lg border border-border bg-secondary/35 p-0.5">
              {filterButtons.map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setFilter(btn.id)}
                  className={cn(
                    "rounded-md px-2 py-1 text-[11px] transition-colors cursor-pointer",
                    filter === btn.id
                      ? "bg-primary text-primary-foreground font-medium"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {btn.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-0.5 rounded-lg border border-border bg-secondary/35 p-0.5">
              {[null, 9, 13, 19].map((sz) => (
                <button
                  key={String(sz)}
                  type="button"
                  onClick={() => setBoardSize(sz)}
                  className={cn(
                    "rounded-md px-2 py-1 text-[11px] tabular-nums transition-colors cursor-pointer",
                    boardSize === sz
                      ? "bg-card text-foreground font-medium shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {sz === null ? t("ui:history-size-all", undefined, "Any") : `${sz}×${sz}`}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-48">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("ui:history-search", undefined, "Search notes / rules…")}
              className="h-7 pl-7 text-xs"
            />
          </div>
        </div>

        {/* Game list */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
          {loading && games.length === 0 ? (
            <div className="flex h-40 items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t("ui:loading", undefined, "Loading…")}</span>
            </div>
          ) : games.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-secondary/20 text-center px-6">
              <History className="h-6 w-6 text-muted-foreground/50" />
              <div className="text-xs font-medium text-foreground">
                {t("ui:history-empty-title", undefined, "No saved games yet")}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {t(
                  "ui:history-empty-hint",
                  undefined,
                  "Play at least 4 moves or finish a game and it will appear here automatically."
                )}
              </div>
            </div>
          ) : (
            games.map((g) => {
              const isCurrent = g.game_id === currentGameId;
              const isBusy = busyId === g.game_id;
              const bLabel = g.black_is_ai
                ? `AI${g.ai_rank ? ` ${formatRankLabel(g.ai_rank, t)}` : ""}`
                : formatPlayerName(g.black_name, t) || t("ui:black", undefined, "Black");
              const wLabel = g.white_is_ai
                ? `AI${g.ai_rank ? ` ${formatRankLabel(g.ai_rank, t)}` : ""}`
                : formatPlayerName(g.white_name, t) || t("ui:white", undefined, "White");

              return (
                <div
                  key={g.game_id}
                  className={cn(
                    "rounded-xl border bg-card p-3 transition-colors space-y-2",
                    isCurrent ? "border-primary/50 bg-primary/4" : "border-border hover:border-border/80"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                        {g.board_size?.[0] ?? 19}×{g.board_size?.[1] ?? 19}
                      </span>
                      <span className="font-semibold text-foreground">
                        ● {bLabel} vs ○ {wLabel}
                      </span>
                      {g.end_result ? (
                        <span
                          title={g.end_result}
                          className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-500"
                        >
                          {formatGameResult(g.end_result, t)}
                        </span>
                      ) : (
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-400">
                          {t("ui:history-status-unfinished", undefined, "In Progress")}
                        </span>
                      )}
                      {g.review_status === "reviewed" ? (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500">
                          <CheckCircle2 className="h-3 w-3" />
                          {t("ui:history-status-reviewed", undefined, "Reviewed")}
                        </span>
                      ) : g.review_status === "in_progress" ? (
                        <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          {t("ui:history-status-reviewing", undefined, "Reviewing")}
                        </span>
                      ) : (
                        <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          {t("ui:history-status-unreviewed", undefined, "To Review")}
                        </span>
                      )}
                      {isCurrent && (
                        <span className="rounded border border-primary/40 px-1.5 py-0.5 text-[10px] text-primary">
                          {t("ui:history-current-badge", undefined, "Current")}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                      {g.feel &&
                        (g.feel.best_count > 0 ||
                          g.feel.brilliant_count > 0 ||
                          g.feel.divine_count > 0 ||
                          g.feel.max_streak >= 3) && (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-secondary/70 px-1.5 py-0.5 text-[10px] font-medium">
                            {g.feel.divine_count > 0 && (
                              <span
                                title={t("ui:ach-stat-divine", undefined, "Divine Moves")}
                                className="inline-flex items-center gap-0.5 text-purple-600 dark:text-purple-300"
                              >
                                <Zap className="h-3 w-3 fill-current" />
                                {g.feel.divine_count}
                              </span>
                            )}
                            {g.feel.brilliant_count > 0 && (
                              <span
                                title={t("ui:ach-stat-brilliant", undefined, "Brilliant Moves")}
                                className="inline-flex items-center gap-0.5 text-cyan-600 dark:text-cyan-300"
                              >
                                <Sparkles className="h-3 w-3" />
                                {g.feel.brilliant_count}
                              </span>
                            )}
                            {g.feel.best_count > 0 && (
                              <span
                                title={t("ui:ach-stat-best", undefined, "AI Best Moves")}
                                className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-300"
                              >
                                <Star className="h-3 w-3 fill-current" />
                                {g.feel.best_count}
                              </span>
                            )}
                            {g.feel.max_streak >= 3 && (
                              <span
                                title={t("ui:ach-stat-streak", undefined, "Best Streak")}
                                className="inline-flex items-center gap-0.5 text-orange-600 dark:text-orange-300"
                              >
                                <Flame className="h-3 w-3" />
                                {g.feel.max_streak}
                              </span>
                            )}
                          </span>
                        )}
                      <span>{t("ui:history-moves", { count: g.move_count }, "{count} moves")}</span>
                      {g.blunder_count > 0 && (
                        <span className="text-red-400">
                          {t("ui:history-blunders", { count: g.blunder_count }, "{count} mistakes")}
                        </span>
                      )}
                      {g.mean_loss !== null && (
                        <span>
                          {t("ui:history-mean-loss", { loss: g.mean_loss.toFixed(1) }, "Avg −{loss}")}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-0.5 opacity-80">
                        <Clock className="h-3 w-3" />
                        {formatTime(g.started_at || g.updated_at)}
                      </span>
                    </div>
                  </div>

                  {g.action_rule && (
                    <div className="rounded-lg border border-primary/20 bg-primary/6 px-2.5 py-1.5 text-[11px] leading-relaxed text-foreground/90">
                      <span className="mr-1.5 font-semibold text-primary">
                        {t("ui:history-rule-label", undefined, "Takeaway:")}
                      </span>
                      {g.action_rule}
                    </div>
                  )}

                  {editingNoteId === g.game_id ? (
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleSaveNote(g.game_id);
                          if (e.key === "Escape") setEditingNoteId(null);
                        }}
                        placeholder={t("ui:history-note-placeholder", undefined, "Add a note about this game…")}
                        className="h-7 text-xs"
                        autoFocus
                      />
                      <Button size="sm" variant="default" className="h-7 px-2.5 text-xs" onClick={() => void handleSaveNote(g.game_id)}>
                        {t("ui:save", undefined, "Save")}
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setEditingNoteId(null)}>
                        {t("ui:cancel", undefined, "Cancel")}
                      </Button>
                    </div>
                  ) : g.note ? (
                    <div className="text-[11px] text-muted-foreground">
                      <span className="opacity-70">{t("ui:history-note-prefix", undefined, "Note: ")}</span>
                      {g.note}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {!g.end_result && (
                      <Button
                        size="sm"
                        variant="default"
                        className="h-7 px-2.5 text-[11px]"
                        disabled={isBusy}
                        onClick={() => void handleLoad(g, "play", false)}
                      >
                        <Play className="h-3 w-3" />
                        {t("ui:history-continue", undefined, "Resume")}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant={g.end_result ? "default" : "secondary"}
                      className="h-7 px-2.5 text-[11px]"
                      disabled={isBusy}
                      onClick={() => void handleLoad(g, "analyze", true)}
                    >
                      <Sparkles className="h-3 w-3" />
                      {g.review_status === "in_progress"
                        ? t("ui:history-resume-review", undefined, "Resume Review")
                        : t("ui:history-review", undefined, "Review")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-[11px]"
                      disabled={isBusy}
                      onClick={() => void handleLoad(g, "analyze", false)}
                    >
                      <FolderOpen className="h-3 w-3" />
                      {t("ui:history-open-board", undefined, "Open")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px]"
                      disabled={isBusy}
                      onClick={() => void handleExtractProblems(g)}
                    >
                      <Target className="h-3 w-3" />
                      {t("ui:history-extract-problems", undefined, "Extract Problems")}
                    </Button>

                    <div className="ml-auto flex items-center gap-0.5">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={t("ui:history-edit-note", undefined, "Edit note")}
                        onClick={() => {
                          setEditingNoteId(g.game_id);
                          setNoteDraft(g.note || "");
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={t("ui:history-star", undefined, "Star")}
                        onClick={() => void handleToggleStar(g)}
                      >
                        <Star
                          className={cn(
                            "h-3.5 w-3.5",
                            g.starred ? "fill-amber-400 text-amber-400" : "text-muted-foreground"
                          )}
                        />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        disabled={isBusy}
                        title={t("ui:delete", undefined, "Delete")}
                        onClick={() => void handleDelete(g)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Pagination footer */}
        {Math.ceil(filteredTotal / PAGE_SIZE) > 1 && (
          <div className="flex items-center justify-between border-t border-border/70 pt-2.5 text-xs text-muted-foreground">
            <span className="tabular-nums text-[11px]">
              {t(
                "ui:page-indicator",
                {
                  page,
                  pages: Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE)),
                  total: filteredTotal,
                },
                `Page ${page} / ${Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE))} (${filteredTotal})`
              )}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-7 px-2.5 text-xs"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>{t("ui:page-prev", undefined, "Prev")}</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= Math.ceil(filteredTotal / PAGE_SIZE) || loading}
                onClick={() => setPage((p) => Math.min(Math.ceil(filteredTotal / PAGE_SIZE), p + 1))}
                className="h-7 px-2.5 text-xs"
              >
                <span>{t("ui:page-next", undefined, "Next")}</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
