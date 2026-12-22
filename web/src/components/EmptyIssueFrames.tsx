const GRID_LINES = Array.from({ length: 24 }, (_, i) => (i + 1) * 4);

function EmptyFrame({ label, note }: { label: string; note: string }) {
  return (
    <div className="border border-ink bg-paper p-1.5">
      <svg viewBox="0 0 100 100" className="block aspect-square w-full" role="img" aria-label={`${label} empty grid`}>
        <rect width="100" height="100" fill="#FAFAFA" />
        <g stroke="#E5E5E5" strokeWidth="0.3" strokeDasharray="1 1">
          {GRID_LINES.map((p) => (
            <g key={p}>
              <line x1={p} y1="0" x2={p} y2="100" />
              <line x1="0" y1={p} x2="100" y2={p} />
            </g>
          ))}
        </g>
        <rect x="0.5" y="0.5" width="99" height="99" fill="none" stroke="#0A0A0A" strokeWidth="0.8" strokeDasharray="2 1.5" />
      </svg>
      <div className="mt-1.5 flex items-center justify-between gap-1 border-t border-hairline pt-1 font-mono text-[10px]">
        <span className="font-semibold text-ink">{label}</span>
        <span className="truncate text-muted">{note}</span>
      </div>
    </div>
  );
}

/** Four honest empty 1:1 Issue placeholders shown before any real Issue exists. */
export function EmptyIssueFrames({ compact = false }: { compact?: boolean }) {
  const notes = ["Opens Dec 25", "Upcoming", "Upcoming", "Upcoming"];
  return (
    <div className={`grid gap-2 ${compact ? "grid-cols-4" : "grid-cols-2 sm:grid-cols-4"}`}>
      {[1, 2, 3, 4].map((n, idx) => (
        <EmptyFrame key={n} label={`Issue #${n}`} note={notes[idx]} />
      ))}
    </div>
  );
}
