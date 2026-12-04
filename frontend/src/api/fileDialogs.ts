import { isTauriRuntime, wsClient } from "@/api/wsClient";

export async function openSgfDialog(): Promise<void> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      multiple: false,
      filters: [{ name: "Go Games", extensions: ["sgf", "ngf", "gib"] }],
    });
    if (typeof selected === "string" && selected) {
      await wsClient.call("load_sgf", { path: selected, fast: true, rewind: true });
    }
    return;
  }

  // Browser fallback
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".sgf,.ngf,.gib";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text();
    await wsClient.call("load_sgf_content", { content: text, fast: true, rewind: true });
  };
  input.click();
}

export async function saveSgfDialog(suggestedName = "game.sgf"): Promise<void> {
  if (isTauriRuntime()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const target = await save({
      defaultPath: suggestedName,
      filters: [{ name: "SGF", extensions: ["sgf"] }],
    });
    if (target) {
      await wsClient.call("save_sgf", { path: target });
    }
    return;
  }

  // Browser fallback
  const res = await wsClient.call<{ sgf: string }>("export_sgf", {});
  const blob = new Blob([res.sgf], { type: "application/x-go-sgf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = suggestedName;
  a.click();
  URL.revokeObjectURL(url);
}

export interface BackupCounts {
  games: number;
  events: number;
  problems: number;
  puzzles_solved: number;
}

export interface BackupExportResult {
  cancelled?: boolean;
  ok?: boolean;
  path?: string;
  filename?: string;
  size_bytes?: number;
  base64?: string;
  counts?: BackupCounts;
  error?: string;
}

export interface BackupImportResult {
  cancelled?: boolean;
  ok?: boolean;
  mode?: "merge" | "overwrite";
  imported?: BackupCounts;
  error?: string;
}

function defaultBackupFilename(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `katrain-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.zip`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function exportBackupZipDialog(): Promise<BackupExportResult> {
  const suggested = defaultBackupFilename();
  if (isTauriRuntime()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const target = await save({
      defaultPath: suggested,
      filters: [{ name: "KaTrain Backup", extensions: ["zip"] }],
    });
    if (!target) return { cancelled: true };
    return wsClient.call<BackupExportResult>("backup_export", { path: target });
  }

  const res = await wsClient.call<BackupExportResult>("backup_export", {});
  if (res.ok && res.base64) {
    const binary = Uint8Array.from(atob(res.base64), (c) => c.charCodeAt(0));
    const blob = new Blob([binary], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = res.filename || suggested;
    a.click();
    URL.revokeObjectURL(url);
  }
  return res;
}

export async function importBackupZipDialog(mode: "merge" | "overwrite"): Promise<BackupImportResult> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      multiple: false,
      filters: [{ name: "KaTrain Backup", extensions: ["zip"] }],
    });
    if (typeof selected !== "string" || !selected) return { cancelled: true };
    return wsClient.call<BackupImportResult>("backup_import", { path: selected, mode });
  }

  return new Promise<BackupImportResult>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".zip,application/zip";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve({ cancelled: true });
        return;
      }
      try {
        const b64 = arrayBufferToBase64(await file.arrayBuffer());
        const res = await wsClient.call<BackupImportResult>("backup_import", { base64: b64, mode });
        resolve(res);
      } catch (err) {
        resolve({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    };
    input.oncancel = () => resolve({ cancelled: true });
    input.click();
  });
}
