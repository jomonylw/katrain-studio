import { useEffect } from "react";
import { openSgfDialog, saveSgfDialog } from "@/api/fileDialogs";
import { navigateBoard } from "@/lib/boardNavigation";
import { getHoveredPoint } from "@/lib/hoverState";
import { coordsToGtp } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export function useGlobalShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const store = useKaTrainStore.getState();
      const target = e.target as HTMLElement | null;
      const inInput =
        store.noteFocused ||
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";

      const ctrl = e.ctrlKey || e.metaKey;
      const shift = e.shiftKey;
      const key = e.key.toLowerCase();

      // Zen mode hides its own exit button, so its shortcut must work even while a text
      // field has focus (otherwise the app is effectively unexitable).
      if (key === "f12" || key === "`" || key === "~") {
        e.preventDefault();
        store.cycleZen();
        return;
      }
      if (key === "escape" && store.zen >= 1) {
        e.preventDefault();
        store.setZen(0);
        return;
      }

      if (ctrl && key === "k") {
        e.preventDefault();
        store.openModal(store.activeModal === "command" ? null : "command");
        return;
      }
      if (inInput) return;

      if (key === "f2") { e.preventDefault(); store.openModal("reanalyze"); return; }
      if (key === "f3") { e.preventDefault(); store.openModal("report"); return; }
      if (key === "f5") { e.preventDefault(); store.openModal("settings", "timer"); return; }
      if (key === "f6") { e.preventDefault(); store.openModal("settings", "teacher"); return; }
      if (key === "f7") { e.preventDefault(); store.openModal("settings", "ai"); return; }
      if (key === "f8") { e.preventDefault(); store.openModal("settings", "engine"); return; }
      if (key === "f9") { e.preventDefault(); store.openModal("settings", "contribute"); return; }
      if (key === "f10") { e.preventDefault(); store.openModal("tsumego"); return; }

      if (store.activeModal) {
        if (key === "escape") store.closeModal();
        return;
      }

      // --- coach gestures (never steal plain board clicks) ---
      const coach = useCoachStore.getState();
      if (coach.demo) {
        if (key === "escape") {
          e.preventDefault();
          coach.demoStop();
          return;
        }
        if (key === " ") {
          e.preventDefault();
          coach.demoToggle();
          return;
        }
        if (key === "arrowright") {
          e.preventDefault();
          coach.demoStep(1);
          return;
        }
        if (key === "arrowleft") {
          e.preventDefault();
          coach.demoStep(-1);
          return;
        }
      }

      // The continue accelerator is context-only when the board is parked on a coach verdict.
      const coachSettings = useSettingsStore.getState().coach;
      const hold = coach.coachHold;
      const canContinue =
        coachSettings.mode !== "off" && hold.active && hold.phase === "waiting_user" && !hold.releasing;
      const continuePressed =
        (coachSettings.aiContinueShortcut === "space" && key === " " && !ctrl && !shift) ||
        (coachSettings.aiContinueShortcut === "ctrl_enter" && ctrl && !shift && key === "enter");
      if (canContinue && continuePressed) {
        e.preventDefault();
        void coach.releaseCoachHold("shortcut");
        return;
      }
      if (key === "g" && shift && !ctrl) {
        e.preventDefault();
        store.setSelectingRoi(true);
        return;
      }
      if (coachSettings.mode === "off" && (key === "g" || key === "?")) return;

      if (key === "escape") {
        if (store.selectingRoi) {
          e.preventDefault();
          store.setSelectingRoi(false);
          return;
        }
        if (coach.askMenu) {
          e.preventDefault();
          coach.closeAskMenu();
          return;
        }
        if (coach.guessMode) {
          e.preventDefault();
          coach.exitGuess();
          return;
        }
      }
      if (key === "g" && !ctrl && !shift) {
        e.preventDefault();
        if (coach.guessMode) coach.exitGuess();
        else coach.startGuess();
        return;
      }
      if (key === "?") {
        const point = getHoveredPoint();
        if (point) {
          e.preventDefault();
          void coach.askPoint(coordsToGtp(point[0], point[1]), store.gameState?.current_node_id ?? null);
          return;
        }
      }

      if (ctrl) {
        if (key === "n") { e.preventDefault(); store.openModal("new-game"); }
        else if (key === "l") { e.preventDefault(); openSgfDialog(); }
        else if (key === "s") {
          e.preventDefault();
          if (store.gameState?.sgf_filename) store.rpc("save_sgf");
          else saveSgfDialog();
        }
        else if (key === "d") { e.preventDefault(); saveSgfDialog(); }
        else if (key === "h" && shift) { e.preventDefault(); store.openModal("game-history"); }
        else if (key === "h") { e.preventDefault(); store.rpc("reset_analysis"); }
        else if (key === "c") {
          // Let native copy work when the user has selected text (e.g. inside CoachPanel).
          if (window.getSelection()?.toString()) return;
          e.preventDefault();
          store.rpc<{ sgf: string }>("export_sgf").then((res) => navigator.clipboard?.writeText(res.sgf));
        } else if (key === "v") {
          e.preventDefault();
          navigator.clipboard?.readText().then((txt) => {
            if (txt) store.rpc("load_sgf_content", { content: txt, fast: true, rewind: false });
          });
        } else if (key === "z" && !shift) {
          e.preventDefault();
          store.rpc("undo", { n_times: "smart" });
        } else if (key === "delete" || key === "backspace") { e.preventDefault(); store.rpc("delete_node"); }
        else if (key === "arrowleft") { e.preventDefault(); void navigateBoard({ action: "start" }); }
        else if (key === "arrowright") { e.preventDefault(); void navigateBoard({ action: "end" }); }
        return;
      }

      if (key === "arrowleft" || key === "z") { e.preventDefault(); void navigateBoard({ action: "prev", steps: shift ? 10 : 1 }); }
      else if (key === "arrowright" || key === "x") { e.preventDefault(); void navigateBoard({ action: "next", steps: shift ? 10 : 1 }); }
      else if (key === "arrowup") { e.preventDefault(); void navigateBoard({ action: "branch", direction: -1 }); }
      else if (key === "arrowdown") { e.preventDefault(); void navigateBoard({ action: "branch", direction: 1 }); }
      else if (key === "home") { e.preventDefault(); void navigateBoard({ action: "start" }); }
      else if (key === "end") { e.preventDefault(); void navigateBoard({ action: "end" }); }
      else if (key === "pageup") { e.preventDefault(); store.rpc("make_main_branch"); }
      else if (key === "b" && shift) { void navigateBoard({ action: "prev_branch" }); }
      else if (key === "n") { void navigateBoard({ action: "mistake", direction: shift ? "undo" : "redo" }); }
      else if (key === "enter") { e.preventDefault(); store.rpc("ai_move"); }
      else if (key === " " && shift) { e.preventDefault(); store.rpc("toggle_ponder"); }
      else if (key === "escape") {
        if (store.zen > 0) {
          store.setZen(0);
        } else {
          store.rpc("analyze_extra", { mode: "stop" });
        }
      }
      else if (key === "p") { store.rpc("pass"); }
      else if (key === "q") { store.toggleOverlay("showChildren"); }
      else if (key === "w") { store.toggleOverlay("eval"); }
      else if (key === "e") { store.toggleOverlay("hints"); }
      else if (key === "r") { store.toggleOverlay("policy"); }
      else if (key === "t") { store.toggleOverlay("ownership"); }
      else if (key === "y") { store.toggleOverlay("liberties"); }
      else if (key === "a") { store.rpc("analyze_extra", { mode: "extra" }); }
      else if (key === "s") { store.rpc("analyze_extra", { mode: "equalize" }); }
      else if (key === "d") { store.rpc("analyze_extra", { mode: "sweep" }); }
      else if (key === "f") { store.rpc("analyze_extra", { mode: "alternative" }); }
      else if (key === "i") { store.rpc("insert_mode", { mode: "toggle" }); }
      else if (key === "m") { store.toggleMoveNumbers(); }
      else if (key === "k") { store.toggleCoordinates(); }
      else if (key === "h" && !shift) {
        e.preventDefault();
        if (!e.repeat) store.setPeekingHints(true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "h" && useKaTrainStore.getState().peekingHints) {
        useKaTrainStore.getState().setPeekingHints(false);
      }
    };

    const onBlur = () => {
      if (useKaTrainStore.getState().peekingHints) {
        useKaTrainStore.getState().setPeekingHints(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
}
