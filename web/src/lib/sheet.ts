import { DAY_DURATION_MS, SHEET_START_MS } from "../config";

export const GRID_DIM = 25;
export const GRID_SIZE = 625;
export const COL_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXY";

export interface TypistProfile {
  wallet_address: string;
  username: string | null;
  basename: string | null;
  updated_at?: string;
}

export interface TypistContribution {
  address: string;
  glyphs: number;
  cells: number[];
  username?: string | null;
  basename?: string | null;
}

export interface IssueRecord {
  dayId: number;
  dateUtc: string;
  cells: Record<number, string>;
  totalGlyphs: number;
  totalMinted: number;
  poolEth: string;
  isMintOpen: boolean;
  typists: TypistContribution[];
}

export function indexToCoord(index: number): string {
  const row = Math.floor(index / GRID_DIM);
  const col = index % GRID_DIM;
  return `${COL_LETTERS[col]}${row + 1}`;
}

export function coordToIndex(coord: string): number | null {
  const match = coord.trim().toUpperCase().match(/^([A-Y])(1\d|2[0-5]|[1-9])$/);
  if (!match) return null;
  const col = COL_LETTERS.indexOf(match[1]);
  const row = Number(match[2]) - 1;
  if (col < 0 || row < 0 || row >= GRID_DIM) return null;
  return row * GRID_DIM + col;
}

export function isAllowedGlyph(char: string): boolean {
  if (char.length !== 1) return false;
  const code = char.charCodeAt(0);
  return code >= 0x21 && code <= 0x7e;
}

export function shortenAddress(address: string): string {
  if (!address || address.length < 10) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function formatTypistLabel(
  address: string,
  profile?: { username?: string | null; basename?: string | null }
): string {
  if (profile?.username && profile.username.trim().length > 0) {
    return profile.username.trim();
  }
  if (profile?.basename && profile.basename.trim().length > 0) {
    return profile.basename.trim();
  }
  return shortenAddress(address);
}

export function getActiveDayId(nowMs = Date.now()): number {
  if (nowMs < SHEET_START_MS) return 0;
  return Math.floor((nowMs - SHEET_START_MS) / DAY_DURATION_MS) + 1;
}

export function getSheetCountdown(nowMs = Date.now()): {
  isPreLaunch: boolean;
  label: string;
  remainingMs: number;
  formatted: string;
} {
  if (nowMs < SHEET_START_MS) {
    const remainingMs = Math.max(0, SHEET_START_MS - nowMs);
    return {
      isPreLaunch: true,
      label: "Sheet #1 opens 2026-12-24 12:00 UTC",
      remainingMs,
      formatted: formatDuration(remainingMs),
    };
  }
  const elapsed = nowMs - SHEET_START_MS;
  const remainder = elapsed % DAY_DURATION_MS;
  const remainingMs = DAY_DURATION_MS - remainder;
  return {
    isPreLaunch: false,
    label: "Daily reset at 12:00 UTC",
    remainingMs,
    formatted: formatDuration(remainingMs),
  };
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (days > 0) {
    return `${days}d ${hh}:${mm}:${ss}`;
  }
  return `${hh}:${mm}:${ss}`;
}

export function extractCoordsFromText(text: string): string[] {
  const matches = text.match(/\b([A-Ya-y](?:1\d|2[0-5]|[1-9]))\b/g);
  return matches ? Array.from(new Set(matches.map((m) => m.toUpperCase()))) : [];
}

/**
 * Builds a clean editorial monochrome specimen Sheet for initial visual composition
 * before Day 1 on-chain glyphs are stamped.
 */
export function buildSpecimenGrid(lines: { row: number; col: number; text: string }[]): Record<number, string> {
  const cells: Record<number, string> = {};
  for (const line of lines) {
    for (let i = 0; i < line.text.length; i++) {
      const ch = line.text[i];
      if (!isAllowedGlyph(ch)) continue;
      const col = line.col + i;
      if (col >= 0 && col < GRID_DIM && line.row >= 0 && line.row < GRID_DIM) {
        cells[line.row * GRID_DIM + col] = ch;
      }
    }
  }
  return cells;
}

export const HERO_PREVIEW_CELLS = buildSpecimenGrid([
  { row: 2, col: 2, text: "+---------------------+" },
  { row: 4, col: 4, text: "TYPTO" },
  { row: 4, col: 11, text: "SHEET" },
  { row: 4, col: 17, text: "#001" },
  { row: 6, col: 4, text: "25X25" },
  { row: 6, col: 10, text: "ON" },
  { row: 6, col: 13, text: "BASE" },
  { row: 9, col: 4, text: "FIVE" },
  { row: 9, col: 9, text: "GLYPHS" },
  { row: 9, col: 16, text: "EACH" },
  { row: 11, col: 4, text: "NO" },
  { row: 11, col: 7, text: "OVERWRITES." },
  { row: 14, col: 4, text: "12:00" },
  { row: 14, col: 10, text: "UTC" },
  { row: 14, col: 14, text: "RESET" },
  { row: 17, col: 4, text: "90%" },
  { row: 17, col: 8, text: "TO" },
  { row: 17, col: 11, text: "TYPISTS" },
  { row: 21, col: 2, text: "+---------------------+" },
]);


// Basic text-only guard for Margin: blocks explicit URLs, www. hosts, and bare domains.
const LINK_PATTERN =
  /(?:[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.(?:com|net|org|io|fun|xyz|app|dev|co|me|gg|ai|info|biz|link|site|online|live|eth|finance|exchange|market)\b)/i;

export function containsLink(text: string): boolean {
  const normalized = text.replace(/[\u200b-\u200d\ufeff]/g, "");
  return LINK_PATTERN.test(normalized);
}
