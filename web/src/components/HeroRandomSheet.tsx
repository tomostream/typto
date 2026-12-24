import { useEffect, useMemo, useRef, useState } from "react";
import { GRID_DIM, GRID_SIZE } from "../lib/sheet";

const GLYPHS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?:;-+*#/@&=";
const TICK_MS = 85;
const BATCH_MIN = 6;
const BATCH_MAX = 12;
const FRESH_MS = 320;

function randomGlyph(previous?: string): string {
  let ch = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
  // Guarantee a visible change when a cell is re-typed.
  while (previous !== undefined && ch === previous) {
    ch = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
  }
  return ch;
}

function buildFullGrid(): string[] {
  return Array.from({ length: GRID_SIZE }, () => randomGlyph());
}

/**
 * Home hero sheet: every one of the 625 cells is filled with a random glyph on first
 * render, and small random batches keep being re-typed across the whole grid.
 * Home page only; does not touch the shared SheetSvg used by the Issues page.
 */
export function HeroRandomSheet() {
  const [grid, setGrid] = useState<string[]>(buildFullGrid);
  const [fresh, setFresh] = useState<Set<number>>(() => new Set());
  const freshTimers = useRef<number[]>([]);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const id = window.setInterval(() => {
      if (document.hidden) return;
      const count = BATCH_MIN + Math.floor(Math.random() * (BATCH_MAX - BATCH_MIN + 1));
      const picked = new Set<number>();
      while (picked.size < count) picked.add(Math.floor(Math.random() * GRID_SIZE));

      setGrid((prev) => {
        const next = prev.slice();
        picked.forEach((idx) => {
          next[idx] = randomGlyph(prev[idx]);
        });
        return next;
      });
      setFresh((prev) => {
        const next = new Set(prev);
        picked.forEach((idx) => next.add(idx));
        return next;
      });
      const t = window.setTimeout(() => {
        setFresh((prev) => {
          const next = new Set(prev);
          picked.forEach((idx) => next.delete(idx));
          return next;
        });
      }, FRESH_MS);
      freshTimers.current.push(t);
      if (freshTimers.current.length > 40) freshTimers.current.splice(0, 20);
    }, TICK_MS);

    return () => {
      window.clearInterval(id);
      freshTimers.current.forEach((t) => window.clearTimeout(t));
      freshTimers.current = [];
    };
  }, []);

  const cellPx = 40;
  const lines = useMemo(() => Array.from({ length: GRID_DIM - 1 }, (_, i) => (i + 1) * cellPx), []);

  return (
    <svg
      viewBox="0 0 1000 1000"
      xmlns="http://www.w3.org/2000/svg"
      className="block aspect-square w-full bg-paper"
      role="img"
      aria-label="Typto 25x25 monochrome Sheet filled with random glyphs"
    >
      <rect width="1000" height="1000" fill="#FFFFFF" />

      {Array.from(fresh).map((idx) => {
        const row = Math.floor(idx / GRID_DIM);
        const col = idx % GRID_DIM;
        return (
          <rect
            key={`fresh-${idx}`}
            x={col * cellPx}
            y={row * cellPx}
            width={cellPx}
            height={cellPx}
            fill="#E5E5E5"
          />
        );
      })}

      <g stroke="#E5E5E5" strokeWidth="1">
        {lines.map((pos) => (
          <g key={pos}>
            <line x1={pos} y1={0} x2={pos} y2={1000} />
            <line x1={0} y1={pos} x2={1000} y2={pos} />
          </g>
        ))}
      </g>

      <rect x="1" y="1" width="998" height="998" fill="none" stroke="#0A0A0A" strokeWidth="2" />

      <g
        fontFamily="'IBM Plex Mono', monospace"
        fontSize="24"
        fontWeight="600"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#0A0A0A"
      >
        {grid.map((glyph, idx) => {
          const row = Math.floor(idx / GRID_DIM);
          const col = idx % GRID_DIM;
          return (
            <text key={idx} x={col * cellPx + cellPx / 2} y={row * cellPx + cellPx / 2}>
              {glyph}
            </text>
          );
        })}
      </g>
    </svg>
  );
}
