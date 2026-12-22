import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { trackEvent } from "../lib/analytics";

const DIM = 5;
// 5x5 pixel glyphs for "404"
const GLYPHS: Record<string, string[]> = {
  "4": ["10010", "10010", "11111", "00010", "00010"],
  "0": ["01110", "10001", "10001", "10001", "01110"],
};

export function NotFoundPage() {
  const { pathname } = useLocation();
  useEffect(() => {
    trackEvent("not_found", { path: pathname });
  }, [pathname]);

  const cells: boolean[] = [];
  const order = ["4", "0", "4"];
  for (let row = 0; row < DIM; row++) {
    order.forEach((g, gi) => {
      GLYPHS[g][row].split("").forEach((bit) => cells.push(bit === "1"));
      if (gi < order.length - 1) cells.push(false);
    });
  }
  const cols = DIM * 3 + 2;

  return (
    <div className="mx-auto flex w-full max-w-7xl items-center justify-center px-4 py-16 sm:px-6 lg:h-[calc(100dvh-57px)] lg:overflow-hidden lg:py-6">
      <div className="flex w-full max-w-md flex-col items-center text-center">
        <svg
          viewBox={`-1 -1 ${cols * 20 + 2} ${DIM * 20 + 2}`}
          className="h-auto w-[240px] max-w-full sm:w-[300px]"
          role="img"
          aria-label="404 typed on a small key grid"
          shapeRendering="crispEdges"
        >
          {cells.map((on, i) => {
            const c = i % cols;
            const r = Math.floor(i / cols);
            return (
              <rect
                key={i}
                x={c * 20}
                y={r * 20}
                width={20}
                height={20}
                fill={on ? "#0A0A0A" : "#FAFAFA"}
                stroke="#0A0A0A"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>

        <p className="mt-8 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-ink">
          Error 404
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          Page not found.
        </h1>
        <p className="mt-3 text-sm text-muted sm:text-base">This address is not on the sheet.</p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/"
            className="border border-ink bg-ink px-5 py-2.5 font-mono text-xs font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink"
          >
            Back to Home
          </Link>
          <Link
            to="/sheet"
            className="border border-ink bg-paper px-5 py-2.5 font-mono text-xs font-medium text-ink transition-colors duration-150 hover:bg-ink hover:text-paper"
          >
            Open Sheet
          </Link>
        </div>
      </div>
    </div>
  );
}

export default NotFoundPage;
