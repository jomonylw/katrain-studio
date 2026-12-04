import { useEffect } from "react";

import { FloatingBoardDock } from "@/components/board/FloatingBoardDock";
import { GoBoardCanvas } from "@/components/board/GoBoardCanvas";
import { AskPointMenu } from "@/components/coach/AskPointMenu";
import { CoachRunner } from "@/components/coach/CoachRunner";
import { DemoPlayer } from "@/components/coach/DemoPlayer";
import { ProfileDialog } from "@/components/coach/ProfileDialog";
import { ReviewCard } from "@/components/coach/ReviewCard";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppDrawer } from "@/components/layout/AppDrawer";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { StatusBanner } from "@/components/layout/StatusBanner";
import { TopCommandBar } from "@/components/layout/TopCommandBar";
import { ZenExitHint } from "@/components/layout/ZenExitHint";
import { ZenHudBar } from "@/components/layout/ZenHudBar";
import { EngineRecoveryDialog } from "@/components/modals/EngineRecoveryDialog";
import { GameHistoryDialog } from "@/components/modals/GameHistoryDialog";
import { GameReportDialog } from "@/components/modals/GameReportDialog";
import { NewGameDialog } from "@/components/modals/NewGameDialog";
import { ReAnalyzeDialog } from "@/components/modals/ReAnalyzeDialog";
import { SettingsDialog } from "@/components/modals/SettingsDialog";
import { TsumegoDialog } from "@/components/modals/TsumegoDialog";
import { RightSidebar } from "@/components/sidebar/RightSidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGlobalShortcuts } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export function App() {
  const theme = useKaTrainStore((s) => s.theme);
  const zen = useKaTrainStore((s) => s.zen);
  const connected = useKaTrainStore((s) => s.connected);
  const initConnection = useKaTrainStore((s) => s.initConnection);
  const t = useKaTrainStore((s) => s.t);

  useGlobalShortcuts();

  useEffect(() => {
    return initConnection();
  }, [initConnection]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove("theme-obsidian", "theme-hinoki", "dark");
    if (theme === "hinoki") {
      root.classList.add("theme-hinoki");
    } else {
      root.classList.add("theme-obsidian", "dark");
    }
  }, [theme]);

  return (
    <ErrorBoundary>
      <TooltipProvider delayDuration={300}>
        <div
          className={cn(
            "flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground",
            theme === "hinoki" ? "theme-hinoki" : "theme-obsidian"
          )}
        >
          {zen === 0 && <TopCommandBar />}

          <main className="flex flex-1 min-h-0 overflow-hidden">
            <section className="relative flex flex-1 min-w-0 min-h-0 flex-col bg-background">
              {!connected && (
                <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-[11px] font-medium text-amber-300 backdrop-blur-sm">
                  {t("ui:connecting", undefined, "Connecting to KaTrain Python Core...")}
                </div>
              )}
              {zen > 0 && <ZenHudBar />}
              <GoBoardCanvas />
              {zen === 0 && <FloatingBoardDock />}
            </section>

            {zen === 0 && <RightSidebar />}
          </main>

          <ErrorBoundary>
            <AppDrawer />
          </ErrorBoundary>
          <StatusBanner />
          <ZenExitHint />
          <CoachRunner />
          <AskPointMenu />
          <DemoPlayer />
          <ProfileDialog />
          <ReviewCard />
          <CommandPalette />
          <NewGameDialog />
          <GameHistoryDialog />
          <GameReportDialog />
          <ReAnalyzeDialog />
          <TsumegoDialog />
          <EngineRecoveryDialog />
          <SettingsDialog />
        </div>
      </TooltipProvider>
    </ErrorBoundary>
  );
}

export default App;
