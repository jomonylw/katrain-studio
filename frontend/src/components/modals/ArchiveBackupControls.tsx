import { useState } from "react";
import { AlertTriangle, Archive, CheckCircle2, Download, Loader2, Upload } from "lucide-react";

import { exportBackupZipDialog, importBackupZipDialog } from "@/api/fileDialogs";
import { Button } from "@/components/ui/button";
import { useCoachStore } from "@/stores/coachStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

interface ArchiveBackupControlsProps {
  variant: "card" | "toolbar";
  onImported?: () => void;
}

export function ArchiveBackupControls({ variant, onImported }: ArchiveBackupControlsProps) {
  const t = useKaTrainStore((s) => s.t);
  const setStatusToast = useKaTrainStore((s) => s.setStatusToast);
  const refreshHistoryCount = useCoachStore((s) => s.refreshHistoryCount);
  const refreshProblemCount = useCoachStore((s) => s.refreshProblemCount);

  const [busy, setBusy] = useState<"export" | "merge" | "overwrite" | null>(null);
  const [importPickerOpen, setImportPickerOpen] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const handleExport = async () => {
    setBusy("export");
    setNotice(null);
    try {
      const res = await exportBackupZipDialog();
      if (res.cancelled) return;
      if (!res.ok) {
        const msg = t("ui:backup-export-failed", { error: res.error || "unknown" }, "Export failed: {error}");
        setNotice({ kind: "err", text: msg });
        return;
      }
      const c = res.counts;
      const msg = t(
        "ui:backup-export-done",
        { games: c?.games ?? 0, problems: c?.problems ?? 0 },
        "Backup exported ({games} games · {problems} mistakes)"
      );
      setNotice({ kind: "ok", text: msg });
      setStatusToast({ message: msg, level: 0, ts: Date.now() });
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const handleImport = async (mode: "merge" | "overwrite") => {
    setBusy(mode);
    setNotice(null);
    try {
      const res = await importBackupZipDialog(mode);
      if (res.cancelled) return;
      if (!res.ok) {
        const errText =
          res.error === "not-a-katrain-backup" || res.error === "invalid-zip"
            ? t("ui:backup-invalid-file", undefined, "Not a valid KaTrain backup (.zip) file.")
            : t("ui:backup-import-failed", { error: res.error || "unknown" }, "Import failed: {error}");
        setNotice({ kind: "err", text: errText });
        return;
      }
      setConfirmOverwrite(false);
      setImportPickerOpen(false);
      const imp = res.imported;
      const msg =
        mode === "overwrite"
          ? t(
              "ui:backup-import-overwrite-done",
              { games: imp?.games ?? 0, problems: imp?.problems ?? 0 },
              "Restored backup ({games} games · {problems} mistakes)"
            )
          : t(
              "ui:backup-import-merge-done",
              { games: imp?.games ?? 0, problems: imp?.problems ?? 0 },
              "Merged backup ({games} games · {problems} mistakes)"
            );
      setNotice({ kind: "ok", text: msg });
      setStatusToast({ message: msg, level: 0, ts: Date.now() });
      void refreshHistoryCount();
      void refreshProblemCount();
      onImported?.();
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  if (variant === "toolbar") {
    return (
      <div className="flex flex-col items-end gap-1.5">
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void handleExport()}>
            {busy === "export" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {t("ui:backup-export-btn", undefined, "Export Backup")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => {
              setImportPickerOpen((v) => !v);
              setConfirmOverwrite(false);
            }}
          >
            {busy === "merge" || busy === "overwrite" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            {t("ui:backup-import-btn", undefined, "Import")}
          </Button>
        </div>

        {importPickerOpen && (
          <div className="flex flex-wrap items-center justify-end gap-1.5 rounded-lg border border-border bg-secondary/50 px-2.5 py-1.5 text-[11px]">
            {!confirmOverwrite ? (
              <>
                <span className="text-muted-foreground">
                  {t("ui:backup-import-mode-label", undefined, "Restore mode:")}
                </span>
                <Button size="sm" className="h-6 px-2 text-[11px]" disabled={busy !== null} onClick={() => void handleImport("merge")}>
                  {t("ui:backup-mode-merge-rec", undefined, "Merge (Recommended)")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[11px] text-rose-600 dark:text-rose-400 hover:text-rose-600"
                  disabled={busy !== null}
                  onClick={() => setConfirmOverwrite(true)}
                >
                  {t("ui:backup-mode-overwrite", undefined, "Overwrite")}
                </Button>
                <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[11px]" onClick={() => setImportPickerOpen(false)}>
                  {t("ui:cancel", undefined, "Cancel")}
                </Button>
              </>
            ) : (
              <>
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                <span className="text-amber-700 dark:text-amber-300">
                  {t("ui:backup-overwrite-confirm", undefined, "Overwrite replaces all local history & progress.")}
                </span>
                <Button
                  size="sm"
                  variant="destructive"
                  className="h-6 px-2 text-[11px]"
                  disabled={busy !== null}
                  onClick={() => void handleImport("overwrite")}
                >
                  {t("ui:backup-choose-zip", undefined, "Choose .zip")}
                </Button>
                <Button size="sm" variant="ghost" className="h-6 px-1.5 text-[11px]" onClick={() => setConfirmOverwrite(false)}>
                  {t("ui:cancel", undefined, "Cancel")}
                </Button>
              </>
            )}
          </div>
        )}

        {notice && (
          <div
            className={
              notice.kind === "ok"
                ? "flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400"
                : "flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400"
            }
          >
            {notice.kind === "ok" ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
            <span>{notice.text}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-2.5 border-t border-border pt-4">
      <div className="flex items-center gap-2">
        <Archive className="h-3.5 w-3.5 text-primary" />
        <span className="text-xs font-semibold text-foreground">
          {t("ui:backup-section-title", undefined, "Archive Backup & Restore")}
        </span>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        {t(
          "ui:backup-section-desc",
          undefined,
          "Packages all game history, review notes, coach profile, mistake bank, and puzzle progress into a single .zip file (API keys excluded)."
        )}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void handleExport()}>
          {busy === "export" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          {t("ui:backup-export-zip", undefined, "Export Backup (.zip)")}
        </Button>
        <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => void handleImport("merge")}>
          {busy === "merge" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          {t("ui:backup-import-merge", undefined, "Import (Merge)")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-rose-600 dark:text-rose-400 hover:text-rose-600"
          disabled={busy !== null}
          onClick={() => setConfirmOverwrite((v) => !v)}
        >
          {t("ui:backup-import-overwrite", undefined, "Import (Overwrite)")}
        </Button>
      </div>

      {confirmOverwrite && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px]">
          <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              {t("ui:backup-overwrite-confirm", undefined, "Overwrite replaces all local history & progress.")}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="destructive"
              className="h-6 px-2.5 text-[11px]"
              disabled={busy !== null}
              onClick={() => void handleImport("overwrite")}
            >
              {busy === "overwrite" && <Loader2 className="h-3 w-3 animate-spin" />}
              {t("ui:backup-choose-zip", undefined, "Choose .zip")}
            </Button>
            <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => setConfirmOverwrite(false)}>
              {t("ui:cancel", undefined, "Cancel")}
            </Button>
          </div>
        </div>
      )}

      {notice && (
        <div
          className={
            notice.kind === "ok"
              ? "flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300"
              : "flex items-center gap-1.5 rounded-md bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-300"
          }
        >
          {notice.kind === "ok" ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}
    </div>
  );
}
