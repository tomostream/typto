import { GRID_DIM } from "../lib/sheet";

interface SheetSvgProps {
  cells: Record<number, string>;
  highlightedCells?: Set<number>;
  className?: string;
}

export function SheetSvg({ cells, highlightedCells, className = "" }: SheetSvgProps) {
  const cellPx = 40;
  const lines = Array.from({ length: GRID_DIM - 1 }, (_, i) => (i + 1) * cellPx);

  return (
    <svg
      viewBox="0 0 1000 1000"
      xmlns="http://www.w3.org/2000/svg"
      className={`block aspect-square w-full bg-paper ${className}`}
      role="img"
      aria-label="Typto 25x25 monochrome Sheet"
    >
      <rect width="1000" height="1000" fill="#FFFFFF" />

      {highlightedCells &&
        Array.from(highlightedCells).map((idx) => {
          const row = Math.floor(idx / GRID_DIM);
          const col = idx % GRID_DIM;
          return (
            <rect
              key={`hl-${idx}`}
              x={col * cellPx}
              y={row * cellPx}
              width={cellPx}
              height={cellPx}
              fill="#0A0A0A"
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
      >
        {Object.entries(cells).map(([idxStr, glyph]) => {
          const idx = Number(idxStr);
          const row = Math.floor(idx / GRID_DIM);
          const col = idx % GRID_DIM;
          const isHighlighted = highlightedCells?.has(idx);
          return (
            <text
              key={idx}
              x={col * cellPx + cellPx / 2}
              y={row * cellPx + cellPx / 2}
              fill={isHighlighted ? "#FFFFFF" : "#0A0A0A"}
            >
              {glyph}
            </text>
          );
        })}
      </g>
    </svg>
  );
}
