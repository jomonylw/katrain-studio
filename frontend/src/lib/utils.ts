import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const COORD_LETTERS = "ABCDEFGHJKLMNOPQRSTUVWXYZ"; // Skip I

export function coordsToGtp(x: number, y: number): string {
  if (x < 0 || y < 0) return "pass";
  const col = COORD_LETTERS[x] ?? "?";
  return `${col}${y + 1}`;
}

export function gtpToCoords(gtp: string): [number, number] | null {
  if (!gtp || gtp.toLowerCase() === "pass") return null;
  const colChar = gtp[0].toUpperCase();
  const x = COORD_LETTERS.indexOf(colChar);
  const y = parseInt(gtp.slice(1), 10) - 1;
  if (x < 0 || Number.isNaN(y)) return null;
  return [x, y];
}

export function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}
