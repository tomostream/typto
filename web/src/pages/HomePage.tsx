import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { EmptyIssueFrames } from "../components/EmptyIssueFrames";
import { TypewriterHeadline, useScrollReveal } from "../components/HomeMotion";
import { SheetSvg } from "../components/SheetSvg";
import { ISSUE_PRICE_ETH, ISSUE_PRICE_USD_APPROX } from "../config";
import { HERO_PREVIEW_CELLS } from "../lib/sheet";





const SVG_FONT = "'IBM Plex Mono', monospace";
const GRID_STEP = 16;

/** Shared identical square frame: 160x160, hairline grid background. */
function ArtFrame({ label, children }: { label: string; children: ReactNode }) {
  const lines = Array.from({ length: 9 }, (_, i) => (i + 1) * GRID_STEP);
  return (
    <svg viewBox="0 0 160 160" className="block aspect-square w-full" role="img" aria-label={label}>
      <rect width="160" height="160" fill="#FAFAFA" />
      <g stroke="#E5E5E5" strokeWidth="1">
        {lines.map((p) => (
          <g key={p}>
            <line x1={p} y1="0" x2={p} y2="160" />
            <line x1="0" y1={p} x2="160" y2={p} />
          </g>
        ))}
      </g>
      {children}
    </svg>
  );
}

function StepArtKeycap() {
  // Logo mark scaled to 80px (80/540), centered left; drip column on the right.
  const s = 80 / 540;
  return (
    <ArtFrame label="Typto Keycap with hourly drip">
      <g transform={`translate(16 32) scale(${s})`}>
        <path fill="#0A0A0A" fillRule="evenodd" d="M0 0H540V540H0Z M56 56V484H484V56Z" />
        <rect x="242" y="134" width="56" height="272" fill="#0A0A0A" />
        <rect x="158" y="134" width="56" height="56" fill="#0A0A0A" />
        <rect x="326" y="134" width="56" height="56" fill="#0A0A0A" />
      </g>
      {[0, 1, 2, 3, 4].map((i) => (
        <rect
          key={i}
          x={112}
          y={32 + i * 16}
          width={32}
          height={16}
          fill={i >= 3 ? "#0A0A0A" : "#FAFAFA"}
          stroke="#0A0A0A"
          strokeWidth="2"
        />
      ))}
      <text x="128" y="128" textAnchor="middle" fontFamily={SVG_FONT} fontSize="11" fontWeight="700" fill="#0A0A0A">+1/hr</text>
    </ArtFrame>
  );
}

function StepArtSheet() {
  const cell = 16;
  const ox = 16;
  const oy = 32;
  const letters: [number, number, string][] = [
    [1, 1, "T"],
    [2, 1, "Y"],
    [3, 1, "P"],
    [4, 1, "T"],
    [5, 1, "O"],
  ];
  return (
    <ArtFrame label="Sheet grid slice with stamped letters">
      <rect x={ox} y={oy} width={8 * cell} height={6 * cell} fill="none" stroke="#0A0A0A" strokeWidth="2" />
      {letters.map(([c, r, ch]) => (
        <text
          key={ch + c}
          x={ox + c * cell + cell / 2}
          y={oy + r * cell + cell / 2 + 0.5}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily={SVG_FONT}
          fontSize="11"
          fontWeight="700"
          fill="#0A0A0A"
        >
          {ch}
        </text>
      ))}
      <rect x={ox + 6 * cell + 3} y={oy + 1 * cell + 3} width={cell - 6} height={cell - 6} fill="#0A0A0A" />
      <rect x={ox + 6 * cell + cell / 2 - 1} y={oy + 1 * cell + 5} width={2} height={cell - 10} fill="#FAFAFA" />
    </ArtFrame>
  );
}

function StepArtIssue() {
  const cell = 16;
  const ox = 32;
  const oy = 24;
  return (
    <ArtFrame label="Framed 1:1 Daily Issue">
      <rect x={ox - 6} y={oy - 6} width={6 * cell + 12} height={6 * cell + 12} fill="#FAFAFA" stroke="#0A0A0A" strokeWidth="2" />
      <rect x={ox} y={oy} width={6 * cell} height={6 * cell} fill="#FAFAFA" stroke="#0A0A0A" strokeWidth="2" />
      {["T", "Y", "P"].map((ch, i) => (
        <text key={ch} x={ox + (i + 1) * cell + cell / 2} y={oy + 2 * cell + cell / 2} textAnchor="middle" dominantBaseline="central" fontFamily={SVG_FONT} fontSize="11" fontWeight="700" fill="#0A0A0A">{ch}</text>
      ))}
      {["T", "O"].map((ch, i) => (
        <text key={ch} x={ox + (i + 2) * cell + cell / 2} y={oy + 3 * cell + cell / 2} textAnchor="middle" dominantBaseline="central" fontFamily={SVG_FONT} fontSize="11" fontWeight="700" fill="#0A0A0A">{ch}</text>
      ))}
      <rect x={ox + cell} y={oy + 6 * cell + 12} width={4 * cell} height={14} fill="#0A0A0A" />
      <text x={ox + 3 * cell} y={oy + 6 * cell + 19.5} textAnchor="middle" dominantBaseline="central" fontFamily={SVG_FONT} fontSize="8" fontWeight="600" fill="#FAFAFA">12:00 UTC</text>
    </ArtFrame>
  );
}

function StepArtSplit() {
  const x = 16;
  const w = 128;
  const y = 64;
  const hgt = 32;
  return (
    <ArtFrame label="90/10 proportion bar">
      <text x={x} y={y - 10} fontFamily={SVG_FONT} fontSize="10" fontWeight="600" fill="#0A0A0A">TYPISTS</text>
      <text x={x + w} y={y - 10} textAnchor="end" fontFamily={SVG_FONT} fontSize="10" fontWeight="600" fill="#0A0A0A">PROTOCOL</text>
      <rect x={x} y={y} width={w * 0.9} height={hgt} fill="#0A0A0A" stroke="#0A0A0A" strokeWidth="2" />
      <rect x={x + w * 0.9} y={y} width={w * 0.1} height={hgt} fill="#FAFAFA" stroke="#0A0A0A" strokeWidth="2" />
      <text x={x + (w * 0.9) / 2} y={y + hgt / 2 + 0.5} textAnchor="middle" dominantBaseline="central" fontFamily={SVG_FONT} fontSize="16" fontWeight="700" fill="#FAFAFA">90%</text>
      <text x={x + w * 0.95} y={y + hgt + 14} textAnchor="middle" fontFamily={SVG_FONT} fontSize="10" fontWeight="600" fill="#0A0A0A">10%</text>
    </ArtFrame>
  );
}

const FLOW_STEPS = [
  { step: "01", title: "Mint Keycap", detail: "Unlock 5 glyphs per day on the shared grid.", Art: StepArtKeycap },
  { step: "02", title: "Typing Together", detail: "Stamp permanent letters on the 25x25 Sheet with up to 125 Typists.", Art: StepArtSheet },
  { step: "03", title: "Open Public Mint", detail: "Every completed Sheet locks at 12:00 UTC into a 24h public Open Edition Issue (~$1 in ETH).", Art: StepArtIssue },
  { step: "04", title: "Split to Contributors", detail: "90% of Issue mint sales go directly to the Typists who typed that Sheet, claimable on Base.", Art: StepArtSplit },
];

export function HomePage() {
  const revealRef = useScrollReveal<HTMLDivElement>();
  return (
    <div ref={revealRef} className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-14">
      {/* Editorial Monochrome Hero */}
      <section className="grid grid-cols-1 items-center gap-10 border-b border-ink pb-12 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <TypewriterHeadline className="text-4xl font-semibold tracking-tight text-ink sm:text-5xl lg:text-[3.5rem] lg:leading-[1.06]" />
          <p className="mt-5 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
            A collaborative platform to liven up NFTs on Base by writing together.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              to="/sheet"
              className="border border-ink bg-ink px-6 py-3 text-sm font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink"
            >
              Open Today's Sheet
            </Link>
            <Link
              to="/keycap"
              className="border border-ink bg-paper px-6 py-3 text-sm font-medium text-ink transition-colors duration-150 hover:bg-ink hover:text-paper"
            >
              Mint Keycap
            </Link>
          </div>

          <dl className="mt-10 grid grid-cols-3 gap-4 border-t border-hairline pt-6">
            <div>
              <dt className="font-mono text-xs text-muted">Grid</dt>
              <dd className="mt-1 font-mono text-lg font-semibold text-ink">25x25</dd>
            </div>
            <div>
              <dt className="font-mono text-xs text-muted">Daily Quota</dt>
              <dd className="mt-1 font-mono text-lg font-semibold text-ink">5 glyphs</dd>
            </div>
            <div>
              <dt className="font-mono text-xs text-muted">Typist Split</dt>
              <dd className="mt-1 font-mono text-lg font-semibold text-ink">90% ETH</dd>
            </div>
          </dl>
        </div>

        <div data-reveal className="lg:col-span-5">
          <div className="border border-ink bg-paper p-3">
            <SheetSvg cells={HERO_PREVIEW_CELLS} />
            <div className="mt-3 flex items-center justify-between border-t border-hairline pt-2.5 font-mono text-xs text-muted">
              <span>SHEET SPECIMEN 1:1</span>
              <span>625 CELLS / MONOCHROME</span>
            </div>
          </div>
        </div>
      </section>

      {/* Yesterday's Issue Strip */}
      <section data-reveal className="border-b border-hairline py-10">
      <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <h2 className="text-2xl font-semibold tracking-tight text-ink">Yesterday's Issue</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
            Once a Sheet locks at 12:00 UTC, it opens for a 24-hour unlimited Open Edition mint at{" "}
            {ISSUE_PRICE_ETH} ETH ({ISSUE_PRICE_USD_APPROX}). Every Issue is rendered directly on-chain
            as a 1:1 square SVG with permanent Typist attribution.
          </p>
        </div>
        <div className="flex lg:col-span-4 lg:justify-end">
          <Link
            to="/issues"
            className="border border-ink bg-paper px-5 py-2.5 text-sm font-medium text-ink transition-colors duration-150 hover:bg-ink hover:text-paper"
          >
            Browse Issues & Archive
          </Link>
        </div>
      </div>
      <div className="mt-8">
        <EmptyIssueFrames />
      </div>
      </section>

      {/* How it works: 4-step illustrated flow */}
      <section data-reveal className="pt-10">
        <h2 className="text-xl font-semibold tracking-tight text-ink">How it works</h2>
        <ol className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FLOW_STEPS.map(({ step, title, detail, Art }, idx) => (
            <li key={step} data-reveal style={{ ["--reveal-delay" as string]: `${idx * 80}ms` }} className="relative">
              
              <div className="flex h-full flex-col border border-ink bg-paper">
                <div className="border-b border-ink p-3">
                  <div className="border border-hairline">
                    <Art />
                  </div>
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-baseline gap-2">
                    <h3 className="text-sm font-semibold text-ink"><span className="font-mono text-xs text-muted">{step} / </span>{title}</h3>
                  </div>
                  <p className="mt-1.5 min-h-[4.3rem] text-sm leading-relaxed text-muted">{detail}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
