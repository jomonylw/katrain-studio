import {
  BarChart3,
  Bot,
  Clock,
  Cpu,
  FilePlus2,
  FolderOpen,
  GraduationCap,
  History,
  Palette,
  Save,
  Settings,
  Share2,
  Sparkles,
  SunMoon,
  X,
} from "lucide-react";

import { openSgfDialog, saveSgfDialog } from "@/api/fileDialogs";
import { BOARD_THEMES } from "@/components/board/boardThemes";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useKaTrainStore } from "@/stores/useKaTrainStore";
import type { BoardThemeId } from "@/types/katrain";

export function AppDrawer() {
  const open = useKaTrainStore((s) => s.drawerOpen);
  const setOpen = useKaTrainStore((s) => s.setDrawerOpen);
  const openModal = useKaTrainStore((s) => s.openModal);
  const theme = useKaTrainStore((s) => s.theme);
  const setTheme = useKaTrainStore((s) => s.setTheme);
  const boardTheme = useKaTrainStore((s) => s.boardTheme);
  const setBoardTheme = useKaTrainStore((s) => s.setBoardTheme);
  const gameState = useKaTrainStore((s) => s.gameState);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);

  if (!open) return null;

  const closeAnd = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setOpen(false)} />
      <aside className="relative z-10 flex h-full w-80 flex-col border-r border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground font-bold text-sm">
              K
            </div>
            <div>
              <div className="text-sm font-semibold">KaTrain Studio</div>
              <div className="text-[11px] text-muted-foreground">v1.20.0 · Tauri + KataGo</div>
            </div>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={() => setOpen(false)}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          <div className="space-y-1">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("ui:game-and-sgf", undefined, "Game & SGF")}
            </div>
            <DrawerItem
              icon={<FilePlus2 className="h-4 w-4" />}
              label={t("menu:newgame", undefined, "New Game")}
              shortcut="Ctrl+N"
              onClick={() => openModal("new-game")}
            />
            <DrawerItem
              icon={<FolderOpen className="h-4 w-4" />}
              label={t("menu:load", undefined, "Open SGF...")}
              shortcut="Ctrl+L"
              onClick={() => closeAnd(() => openSgfDialog())}
            />
            <DrawerItem
              icon={<Save className="h-4 w-4" />}
              label={t("menu:save", undefined, "Save SGF")}
              shortcut="Ctrl+S"
              onClick={() =>
                closeAnd(() => {
                  if (gameState?.sgf_filename) rpc("save_sgf");
                  else saveSgfDialog();
                })
              }
            />
            <DrawerItem
              icon={<Save className="h-4 w-4" />}
              label={t("menu:save-as", undefined, "Save SGF As...")}
              shortcut="Ctrl+D"
              onClick={() => closeAnd(() => saveSgfDialog())}
            />
            <DrawerItem
              icon={<History className="h-4 w-4" />}
              label={t("ui:history-title", undefined, "Game History")}
              shortcut="Ctrl+Shift+H"
              onClick={() => openModal("game-history")}
            />
          </div>

          <div className="space-y-1">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("ui:configuration", undefined, "Configuration")}
            </div>
            <DrawerItem
              icon={<Clock className="h-4 w-4" />}
              label={t("menu:clocksettings", undefined, "Timer Settings")}
              shortcut="F5"
              onClick={() => openModal("settings", "timer")}
            />
            <DrawerItem
              icon={<GraduationCap className="h-4 w-4" />}
              label={t("menu:teachsettings", undefined, "Teaching Settings")}
              shortcut="F6"
              onClick={() => openModal("settings", "teacher")}
            />
            <DrawerItem
              icon={<Bot className="h-4 w-4" />}
              label={t("menu:aisettings", undefined, "AI Settings")}
              shortcut="F7"
              onClick={() => openModal("settings", "ai")}
            />
            <DrawerItem
              icon={<Sparkles className="h-4 w-4" />}
              label={t("ui:coach-settings", undefined, "AI Coach Settings")}
              onClick={() => openModal("settings", "coach")}
            />
            <DrawerItem
              icon={<BarChart3 className="h-4 w-4" />}
              label={t("ui:coach-profile-report", undefined, "Coach Profile / Report")}
              onClick={() => openModal("coach-profile")}
            />
            <DrawerItem
              icon={<Cpu className="h-4 w-4" />}
              label={t("menu:settings", undefined, "General & Engine")}
              shortcut="F8"
              onClick={() => openModal("settings", "engine")}
            />
            <DrawerItem
              icon={<Share2 className="h-4 w-4" />}
              label={t("menu:distributed", undefined, "KataGo Contribute")}
              shortcut="F9"
              onClick={() => openModal("settings", "contribute")}
            />
            <DrawerItem
              icon={<Settings className="h-4 w-4" />}
              label={t("ui:all-settings", undefined, "All Settings")}
              onClick={() => openModal("settings", "general")}
            />
          </div>

          <div className="space-y-2 rounded-xl border border-border bg-secondary/40 p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-medium">
                <SunMoon className="h-3.5 w-3.5 text-primary" />
                {t("ui:ui-theme", undefined, "UI Theme")}
              </span>
              <div className="flex gap-1">
                <Button size="sm" variant={theme === "obsidian" ? "default" : "ghost"} onClick={() => setTheme("obsidian")}>
                  Obsidian
                </Button>
                <Button size="sm" variant={theme === "hinoki" ? "default" : "ghost"} onClick={() => setTheme("hinoki")}>
                  Hinoki
                </Button>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <span className="flex items-center gap-1.5 text-xs font-medium">
                <Palette className="h-3.5 w-3.5 text-primary" />
                {t("ui:board-surface", undefined, "Board Surface")}
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(BOARD_THEMES) as BoardThemeId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setBoardTheme(id)}
                    className={cn(
                      "flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[11px] transition cursor-pointer",
                      boardTheme === id ? "border-primary bg-primary/10 font-semibold" : "border-border hover:bg-accent"
                    )}
                  >
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/30"
                      style={{ background: BOARD_THEMES[id].bgGradient[0] }}
                    />
                    <span className="truncate">{t(`ui:board-theme-${id}`, undefined, BOARD_THEMES[id].name)}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

function DrawerItem({
  icon,
  label,
  shortcut,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs text-foreground transition hover:bg-accent cursor-pointer"
    >
      <span className="flex items-center gap-2.5">
        <span className="text-muted-foreground">{icon}</span>
        <span>{label}</span>
      </span>
      {shortcut && <kbd className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">{shortcut}</kbd>}
    </button>
  );
}

