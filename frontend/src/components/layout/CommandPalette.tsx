import { useMemo, useState } from "react";
import { Search } from "lucide-react";

import { openSgfDialog, saveSgfDialog } from "@/api/fileDialogs";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { navigateBoard } from "@/lib/boardNavigation";
import { Input } from "@/components/ui/input";
import { useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export function CommandPalette() {
  const activeModal = useKaTrainStore((s) => s.activeModal);
  const closeModal = useKaTrainStore((s) => s.closeModal);
  const openModal = useKaTrainStore((s) => s.openModal);
  const rpc = useKaTrainStore((s) => s.rpc);
  const cycleZen = useKaTrainStore((s) => s.cycleZen);
  const setTheme = useKaTrainStore((s) => s.setTheme);
  const theme = useKaTrainStore((s) => s.theme);
  const t = useKaTrainStore((s) => s.t);
  const coachEnabled = useSettingsStore((s) => s.coach.mode !== "off");
  const [query, setQuery] = useState("");

  const actions = useMemo(
    () => [
      { id: "new", label: t("ui:cmd-new-game", undefined, "New Game"), kbd: "Ctrl+N", run: () => openModal("new-game") },
      { id: "open", label: t("ui:cmd-open-sgf", undefined, "Open SGF file..."), kbd: "Ctrl+L", run: () => { closeModal(); openSgfDialog(); } },
      { id: "save", label: t("ui:cmd-save-as", undefined, "Save SGF as..."), kbd: "Ctrl+D", run: () => { closeModal(); saveSgfDialog(); } },
      { id: "report", label: t("ui:cmd-report", undefined, "Open game report"), kbd: "F3", run: () => openModal("report") },
      { id: "reanalyze", label: t("ui:cmd-reanalyze", undefined, "Re-analyze full game"), kbd: "F2", run: () => openModal("reanalyze") },
      { id: "tsumego", label: t("ui:cmd-tsumego", undefined, "Generate tsumego frame"), kbd: "F10", run: () => openModal("tsumego") },
      { id: "ai-move", label: t("ui:cmd-ai-move", undefined, "Play AI move"), kbd: "Enter", run: () => { closeModal(); rpc("ai_move"); } },
      { id: "ponder", label: t("ui:cmd-ponder", undefined, "Toggle continuous analysis"), kbd: "Shift+Space", run: () => { closeModal(); rpc("toggle_ponder"); } },
      { id: "extra", label: t("ui:cmd-extra", undefined, "Deeper analysis on current position"), kbd: "A", run: () => { closeModal(); rpc("analyze_extra", { mode: "extra" }); } },
      { id: "mistake", label: t("ui:cmd-mistake", undefined, "Jump to next mistake"), kbd: "N", run: () => { closeModal(); void navigateBoard({ action: "mistake", direction: "redo" }); } },
      { id: "zen", label: t("ui:cmd-zen", undefined, "Cycle zen mode"), kbd: "F12", run: () => { closeModal(); cycleZen(); } },
      {
        id: "theme",
        label: t(
          "ui:cmd-theme",
          { name: theme === "obsidian" ? t("ui:theme-hinoki") : t("ui:theme-obsidian") },
          `Switch UI theme`
        ),
        kbd: "",
        run: () => {
          setTheme(theme === "obsidian" ? "hinoki" : "obsidian");
          closeModal();
        },
      },
      { id: "settings-engine", label: t("ui:cmd-settings-engine", undefined, "Settings: engine & models"), kbd: "F8", run: () => openModal("settings", "engine") },
      { id: "settings-ai", label: t("ui:cmd-settings-ai", undefined, "Settings: AI strategies"), kbd: "F7", run: () => openModal("settings", "ai") },
      { id: "settings-coach", label: t("ui:cmd-settings-coach", undefined, "Settings: AI Coach & Model"), kbd: "", run: () => openModal("settings", "coach") },
      { id: "game-history", label: t("ui:cmd-game-history", undefined, "Game History & Auto-saved Games"), kbd: "Ctrl+Shift+H", run: () => openModal("game-history") },
      { id: "coach-interview", label: t("ui:cmd-coach-interview", undefined, "AI Coach: Game Review Interview"), kbd: "", run: () => { closeModal(); void useCoachStore.getState().startInterview(); } },
      { id: "coach-review", label: t("ui:cmd-coach-review", undefined, "AI Coach: Problem Book Review"), kbd: "", run: () => openModal("coach-review") },
      { id: "coach-profile", label: t("ui:cmd-coach-profile", undefined, "AI Coach: Profile & Report"), kbd: "", run: () => openModal("coach-profile") },
      { id: "coach-guess", label: t("ui:cmd-coach-guess", undefined, "AI Coach: Guess Best Move"), kbd: "G", run: () => { closeModal(); useCoachStore.getState().startGuess(); } },
      { id: "coach-demo", label: t("ui:cmd-coach-demo", undefined, "AI Coach: Demo Best Line"), kbd: "", run: () => { closeModal(); void useCoachStore.getState().startDemo(); } },
      { id: "settings-teacher", label: t("ui:cmd-settings-teacher", undefined, "Settings: teaching & thresholds"), kbd: "F6", run: () => openModal("settings", "teacher") },
    ],
    [closeModal, cycleZen, openModal, rpc, setTheme, t, theme]
  );

  const filtered = actions
    .filter((a) => coachEnabled || !a.id.startsWith("coach-"))
    .filter((a) => a.label.toLowerCase().includes(query.toLowerCase()));

  return (
    <Dialog open={activeModal === "command"} onOpenChange={(o) => !o && closeModal()}>
      <DialogContent className="p-0 max-w-md overflow-hidden">
        <div className="flex items-center border-b border-border px-3">
          <Search className="h-4 w-4 text-muted-foreground mr-2" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("ui:command-placeholder", undefined, "Type a command or search...")}
            className="border-0 bg-transparent focus-visible:ring-0 h-11 px-0"
          />
        </div>
        <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.run}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs hover:bg-accent cursor-pointer"
            >
              <span>{item.label}</span>
              {item.kbd && <kbd className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{item.kbd}</kbd>}
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="py-6 text-center text-xs text-muted-foreground">
              {t("ui:no-matching-commands", undefined, "No matching commands")}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
