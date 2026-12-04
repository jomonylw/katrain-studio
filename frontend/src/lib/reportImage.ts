import { useKaTrainStore } from "@/stores/useKaTrainStore";

import type { BattleReport, CoachProfile } from "./coachProfile";

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number): number {
  const chars = Array.from(text);
  let line = "";
  let cursor = y;
  for (const char of chars) {
    const test = line + char;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cursor);
      line = char;
      cursor += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cursor);
  return cursor + lineHeight;
}

/** Render a 1080×1350 shareable growth report card and return it as a PNG data URL. */
export function buildReportImage(profile: CoachProfile | null, _report?: BattleReport | null): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const t = useKaTrainStore.getState().t;
  const summary = profile?.summary;

  const gradient = ctx.createLinearGradient(0, 0, 1080, 1350);
  gradient.addColorStop(0, "#0b1220");
  gradient.addColorStop(1, "#131f33");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1080, 1350);

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "bold 56px Inter, 'PingFang SC', 'Hiragino Sans', 'Apple SD Gothic Neo', sans-serif";
  ctx.fillText(t("coach:report-growth-title", undefined, "KaTrain Growth Report"), 80, 140);

  const subline = summary
    ? t(
        "coach:report-growth-sub",
        {
          games: summary.total_games,
          loss: (summary.recent_mean_loss ?? profile?.mean_loss ?? 0).toFixed(1),
        },
        "{games} games tracked · Recent avg. loss {loss} pts"
      )
    : t("coach:report-empty", undefined, "Not enough data to generate a report yet.");
  ctx.fillStyle = "#94a3b8";
  ctx.font = "30px Inter, 'PingFang SC', 'Hiragino Sans', 'Apple SD Gothic Neo', sans-serif";
  const cursor = wrapText(ctx, subline, 80, 220, 920, 44);

  const cards: [string, string][] = [
    [t("coach:profile-kpi-games", undefined, "Total Games"), String(summary?.total_games ?? profile?.games ?? 0)],
    [
      t("coach:profile-kpi-recent-loss", undefined, "Recent Avg. Loss"),
      `${(summary?.recent_mean_loss ?? profile?.mean_loss ?? 0).toFixed(1)}`,
    ],
    [
      t("coach:profile-kpi-reviews", undefined, "Review Habit"),
      String(summary?.reviewed_games ?? 0),
    ],
  ];
  const cardTop = Math.max(cursor + 30, 320);
  cards.forEach(([label, value], idx) => {
    const x = 80 + idx * 310;
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(x, cardTop, 280, 170, 24);
    ctx.fill();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "26px Inter, 'PingFang SC', 'Hiragino Sans', 'Apple SD Gothic Neo', sans-serif";
    ctx.fillText(label, x + 28, cardTop + 60);
    ctx.fillStyle = "#38bdf8";
    ctx.font = "bold 52px Inter, 'PingFang SC', 'Hiragino Sans', 'Apple SD Gothic Neo', sans-serif";
    ctx.fillText(value, x + 28, cardTop + 132);
  });

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "bold 38px Inter, 'PingFang SC', 'Hiragino Sans', 'Apple SD Gothic Neo', sans-serif";
  ctx.fillText(t("coach:profile-weakness-title", undefined, "Long-Term Weaknesses & Coaching Focus"), 80, cardTop + 270);

  ctx.font = "28px Inter, 'PingFang SC', 'Hiragino Sans', 'Apple SD Gothic Neo', sans-serif";
  let y = cardTop + 335;
  (profile?.suggestions || []).slice(0, 3).forEach((tag, idx) => {
    ctx.fillStyle = "#cbd5e1";
    y = wrapText(ctx, `${idx + 1}. [${tag.tag} ×${tag.count}] ${tag.text}`, 80, y, 920, 40) + 16;
  });

  ctx.fillStyle = "#64748b";
  ctx.font = "26px Inter, 'PingFang SC', 'Hiragino Sans GB', sans-serif";
  ctx.fillText(new Date().toLocaleDateString(), 80, 1270);

  return canvas.toDataURL("image/png");
}
