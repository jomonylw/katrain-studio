import { useEffect, useState } from "react";
import { BarChart3, ListOrdered, MessageCircleQuestion, Sparkles, StickyNote } from "lucide-react";

import { CoachPanel } from "@/components/coach/CoachPanel";
import { LiveBattleReportTab } from "@/components/sidebar/LiveBattleReportTab";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { classifyCandidateStyles } from "@/lib/candidateStyle";
import { cn } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export function MoveInspectorTabs() {
  const gameState = useKaTrainStore((s) => s.gameState);
  const analysis = useKaTrainStore((s) => s.analysis);
  const setHoveredCandidate = useKaTrainStore((s) => s.setHoveredCandidate);
  const setNoteFocused = useKaTrainStore((s) => s.setNoteFocused);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);
  const askPoint = useCoachStore((s) => s.askPoint);
  const whyMove = useCoachStore((s) => s.whyMove);
  const startInterview = useCoachStore((s) => s.startInterview);
  const startGuess = useCoachStore((s) => s.startGuess);
  const problemCount = useCoachStore((s) => s.problemCount);
  const refreshProblemCount = useCoachStore((s) => s.refreshProblemCount);
  const openModal = useKaTrainStore((s) => s.openModal);
  const connected = useKaTrainStore((s) => s.connected);
  // Controlled so the coach can jump the user to its own tab when it has something to say.
  const tab = useCoachStore((s) => s.tab);
  const setTab = useCoachStore((s) => s.setTab);
  const coachHoldWaiting = useCoachStore((s) => s.coachHold.active && s.coachHold.phase === "waiting_user");
  const interviewActive = useCoachStore((s) => Boolean(s.interview && s.interviewOpen));
  const stashedInterview = useCoachStore((s) =>
    s.interview && !s.interviewOpen && s.interviewGameId === gameState?.game_id && s.interview.items.length > 0
      ? s.interview
      : null
  );
  const coachEnabled = useSettingsStore((s) => s.coach.mode !== "off");

  const [noteDraft, setNoteDraft] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const currentNote = gameState?.note ?? "";
  const hasNote = currentNote.trim().length > 0;
  const activeTab = tab === "candidates" ? "candidates" : tab === "report" ? "report" : "coach";

  useEffect(() => {
    setNoteDraft(currentNote);
  }, [currentNote, gameState?.current_node_id]);

  const saveNoteIfDirty = () => {
    if (noteDraft !== currentNote) {
      void rpc("set_note", { note: noteDraft, node_id: gameState?.current_node_id });
    }
  };

  useEffect(() => {
    if (connected) {
      void refreshProblemCount();
    }
  }, [connected, refreshProblemCount]);

  const winrateB = analysis?.winrate !== null && analysis?.winrate !== undefined ? analysis.winrate * 100 : null;
  const scoreB = analysis?.score;
  const ptsLost = analysis?.points_lost;
  const candidates = analysis?.candidate_moves || [];
  const candidateStyles = classifyCandidateStyles(candidates);

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-2">
      {/* KPI Stats Strip */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-card p-2">
        <div className="rounded-lg bg-secondary/50 px-2 py-1.5 text-center">
          <div className="text-[10px] text-muted-foreground">{t("stats:winrate", undefined, "Winrate")}</div>
          <div className="text-xs font-bold tabular-nums text-emerald-400">
            {winrateB !== null
              ? `${winrateB >= 50 ? "B" : "W"} ${Math.max(winrateB, 100 - winrateB).toFixed(1)}%`
              : "—"}
          </div>
        </div>
        <div className="rounded-lg bg-secondary/50 px-2 py-1.5 text-center">
          <div className="text-[10px] text-muted-foreground">{t("stats:score", undefined, "Score")}</div>
          <div className="text-xs font-bold tabular-nums text-sky-400">
            {scoreB !== null && scoreB !== undefined
              ? `${scoreB >= 0 ? "B" : "W"}+${Math.abs(scoreB).toFixed(1)}`
              : "—"}
          </div>
        </div>
        <div className="rounded-lg bg-secondary/50 px-2 py-1.5 text-center">
          <div className="text-[10px] text-muted-foreground">
            {ptsLost !== null && ptsLost !== undefined && ptsLost < 0
              ? t("stats:pointsgained", undefined, "Gained")
              : t("stats:pointslost", undefined, "Loss")}
          </div>
          <div
            className={cn(
              "text-xs font-bold tabular-nums",
              ptsLost === null || ptsLost === undefined
                ? "text-muted-foreground"
                : ptsLost > 3
                  ? "text-red-400"
                  : ptsLost > 1
                    ? "text-amber-400"
                    : "text-emerald-400"
            )}
          >
            {ptsLost !== null && ptsLost !== undefined ? `${gameState?.last_player}: ${Math.abs(ptsLost).toFixed(1)}` : "—"}
          </div>
        </div>
      </div>

      {/* Tabbed Coach, Candidate Moves & Live Battle Report + compact SGF Notes popover */}
      <Tabs
        value={activeTab}
        onValueChange={(v) => setTab(v as "coach" | "candidates" | "report")}
        className="flex flex-1 min-h-0 flex-col rounded-xl border border-border bg-card p-2"
      >
        <div className="flex items-center gap-1.5 shrink-0">
          <TabsList className="grid flex-1 grid-cols-3">
            <TabsTrigger value="coach" className="gap-1 px-1.5 text-[11px]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t("ui:coach-short", undefined, "Coach")}</span>
              {coachHoldWaiting && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />}
            </TabsTrigger>
            <TabsTrigger value="candidates" className="gap-1 px-1.5 text-[11px]">
              <ListOrdered className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t("ui:top-moves", undefined, "Top moves")}</span>
            </TabsTrigger>
            <TabsTrigger value="report" className="gap-1 px-1.5 text-[11px]">
              <BarChart3 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t("ui:live-report-tab", undefined, "Report")}</span>
            </TabsTrigger>
          </TabsList>

          <Popover
            open={noteOpen}
            onOpenChange={(open) => {
              setNoteOpen(open);
              if (!open) {
                setNoteFocused(false);
                saveNoteIfDirty();
              }
            }}
          >
            <PopoverTrigger asChild>
              <Button
                variant={hasNote || noteOpen ? "secondary" : "ghost"}
                size="icon-sm"
                className="relative h-7 w-7 shrink-0"
                title={
                  hasNote
                    ? t("ui:edit-sgf-note", undefined, "View / edit SGF note for this move")
                    : t("ui:add-sgf-note", undefined, "Add SGF note for this move")
                }
              >
                <StickyNote className={cn("h-3.5 w-3.5", hasNote ? "text-primary" : "text-muted-foreground")} />
                {hasNote && (
                  <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary" />
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-medium text-foreground">
                <span className="flex items-center gap-1.5">
                  <StickyNote className="h-3.5 w-3.5 text-primary" />
                  <span>{t("ui:move-note-title", undefined, "Move Note (SGF Comment)")}</span>
                </span>
                <span className="text-[10px] font-normal text-muted-foreground tabular-nums">
                  #{gameState?.move_number ?? 0}
                </span>
              </div>
              <textarea
                value={noteDraft}
                rows={4}
                onFocus={() => setNoteFocused(true)}
                onBlur={() => {
                  setNoteFocused(false);
                  saveNoteIfDirty();
                }}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={t("ui:note-placeholder", undefined, "Add a comment / study note for this move...")}
                className="w-full resize-none rounded-lg border border-border bg-secondary/40 p-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </PopoverContent>
          </Popover>
        </div>

        <TabsContent value="coach" className="mt-2 flex-1 min-h-0 flex flex-col overflow-y-auto">
          {coachEnabled && !interviewActive && (
            <div className="mb-2 flex shrink-0 flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => void startInterview()}
                className={cn(
                  "rounded-md border px-2 py-1 text-[10px] transition-colors cursor-pointer",
                  stashedInterview
                    ? "border-primary/40 bg-primary/12 text-primary font-medium hover:bg-primary/20"
                    : "border-border bg-secondary/40 text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                {stashedInterview
                  ? stashedInterview.summary
                    ? t("ui:view-interview-summary", undefined, "View Review Summary")
                    : t("ui:resume-interview", undefined, "Resume Interview")
                  : t("ui:coach-interview", undefined, "Review Interview")}
              </button>
              <button
                type="button"
                onClick={startGuess}
                className="rounded-md border border-border bg-secondary/40 px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
              >
                {t("ui:guess-move-btn", undefined, "Guess (G)")}
              </button>
              <button
                type="button"
                onClick={() => openModal("coach-review")}
                className={cn(
                  "rounded-md border px-2 py-1 text-[10px] transition-colors cursor-pointer",
                  problemCount > 0
                    ? "border-border bg-secondary/40 text-foreground/90 hover:bg-accent"
                    : "border-border bg-secondary/40 text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                {t("ui:problem-book", undefined, "Problems")}
                {problemCount > 0 ? ` (${problemCount})` : ""}
              </button>
            </div>
          )}
          <CoachPanel />
        </TabsContent>

        <TabsContent value="candidates" className="mt-2 flex-1 min-h-0 overflow-y-auto">
          {candidates.length > 0 ? (
            <table className="w-full text-[11px] tabular-nums">
              <thead className="sticky top-0 bg-card text-muted-foreground border-b border-border">
                <tr>
                  <th className="py-1 text-left font-medium">{t("ui:move", undefined, "Move")}</th>
                  <th className="py-1 text-right font-medium">{t("ui:loss", undefined, "Loss")}</th>
                  <th className="py-1 text-right font-medium">{t("ui:score", undefined, "Score")}</th>
                  <th className="py-1 text-right font-medium">{t("ui:winrate", undefined, "Win%")}</th>
                  <th className="py-1 text-right font-medium">{t("ui:visits", undefined, "Visits")}</th>
                  <th className="py-1 text-right font-medium">{t("ui:ask-short", undefined, "Ask")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {candidates.slice(0, 15).map((c, idx) => (
                  <tr
                    key={`${c.move}-${idx}`}
                    onMouseEnter={() => setHoveredCandidate(c)}
                    onMouseLeave={() => setHoveredCandidate(null)}
                    onClick={() => {
                      if (c.coords) rpc("play", { coords: c.coords });
                      else if (c.move.toLowerCase() === "pass") rpc("pass");
                    }}
                    className="cursor-pointer transition-colors hover:bg-accent/70"
                  >
                    <td className="py-1.5 font-semibold text-foreground whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <span className="inline-block w-4 text-muted-foreground">{idx + 1}.</span>
                        <span className="inline-block min-w-[1.75rem]">{c.move}</span>
                        {(() => {
                          const tag = candidateStyles.get(c.move);
                          if (!tag) return null;
                          const isCalm = tag.style === "calm";
                          const tip = isCalm
                            ? t(
                                "ui:candidate-calm-tip",
                                { stdev: tag.scoreStdev.toFixed(1) },
                                "Steadier, simpler line (score spread ±{stdev})"
                              )
                            : t(
                                "ui:candidate-sharp-tip",
                                { stdev: tag.scoreStdev.toFixed(1) },
                                "Sharper, higher-variance fight (score spread ±{stdev})"
                              );
                          return (
                            <span
                              title={tip}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium leading-none whitespace-nowrap shrink-0",
                                isCalm
                                  ? "bg-sky-500/12 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300"
                                  : "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300"
                              )}
                            >
                              <span
                                className={cn(
                                  "h-1 w-1 rounded-full",
                                  isCalm ? "bg-sky-500 dark:bg-sky-300" : "bg-amber-600 dark:bg-amber-300"
                                )}
                              />
                              {isCalm
                                ? t("ui:candidate-calm", undefined, "Calm")
                                : t("ui:candidate-sharp", undefined, "Sharp")}
                            </span>
                          );
                        })()}
                      </span>
                    </td>
                    <td
                      className={cn(
                        "py-1.5 text-right font-medium",
                        c.pointsLost <= 0.5
                          ? "text-emerald-400"
                          : c.pointsLost <= 2
                            ? "text-amber-400"
                            : "text-red-400"
                      )}
                    >
                      {c.pointsLost <= 0.05 ? "0.0" : `-${c.pointsLost.toFixed(1)}`}
                    </td>
                    <td className="py-1.5 text-right text-sky-400">
                      {c.scoreLead >= 0 ? `B+${c.scoreLead.toFixed(1)}` : `W+${Math.abs(c.scoreLead).toFixed(1)}`}
                    </td>
                    <td className="py-1.5 text-right text-muted-foreground">{(c.winrate * 100).toFixed(1)}%</td>
                    <td className="py-1.5 text-right text-muted-foreground">{c.visits}</td>
                    <td className="py-1.5 text-right">
                      {(() => {
                        const isGood = idx === 0 || c.pointsLost <= 1.5;
                        const tip =
                          idx === 0 || c.pointsLost <= 0.5
                            ? t("ui:ask-why-recommended", { move: c.move }, `Ask coach: Why is ${c.move} recommended?`)
                            : c.pointsLost <= 1.5
                              ? t("ui:ask-how-about-move", { move: c.move }, `Ask coach: How is ${c.move}?`)
                              : t("ui:ask-why-not-move", { move: c.move }, `Ask coach: Why not play ${c.move}?`);
                        return (
                          <button
                            type="button"
                            title={tip}
                            onClick={(e) => {
                              e.stopPropagation();
                              const nid = gameState?.current_node_id ?? null;
                              if (isGood) {
                                void whyMove(c.move, nid);
                              } else {
                                void askPoint(c.move, nid);
                              }
                            }}
                            className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-primary cursor-pointer"
                          >
                            <MessageCircleQuestion className="h-3.5 w-3.5" />
                          </button>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground py-6">
              {t("ui:waiting-analysis", undefined, "Waiting for KataGo analysis...")}
            </div>
          )}
        </TabsContent>

        <TabsContent value="report" className="mt-2 flex-1 min-h-0 overflow-hidden">
          <LiveBattleReportTab active={activeTab === "report"} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

