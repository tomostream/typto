import { BASESCAN_URL, CONTRACTS, LINKS } from "../config";

const GLOSSARY = [
  { term: "Keycap", def: "ERC-721 access pass granting 5 permanent glyphs per day on the active Sheet." },
  { term: "Typist", def: "Any Keycap holder who stamps one or more glyphs on a daily Sheet." },
  { term: "Sheet", def: "The shared 25x25 monochrome grid (625 cells, coordinates A1 to Y25) open for 24 hours." },
  { term: "Glyph", def: "A single permanent printable ASCII letter (A-Z, a-z), digit (0-9), or punctuation mark." },
  { term: "Stamp", def: "The on-chain action that commits your staged glyphs permanently with no overwrites." },
  { term: "Issue", def: "Yesterday's locked Sheet rendered on-chain as a 1:1 monochrome SVG and minted as a 24h Open Edition." },
  { term: "Margin", def: "The continuous global sidebar chat where Typists coordinate rows, words, and coordinates." },
];

const AUDIT_CHECKLIST = [
  "Verify all three contract addresses on Basescan before signing any mint or stamp transaction.",
  "Confirm TyptoIssues.sol isolates the 90% Typist ETH pool in typistPool[dayId] so withdrawProtocolFees() can only access the 10% protocolAccrued balance.",
  "Confirm TyptoKeycap.sol enforces GENESIS_MAX = 20, MAX_STACK = 10, and 1 Keycap per transaction.",
  "Confirm TyptoRenderer.sol is pure read-only on-chain SVG generation with zero external metadata dependencies.",
];

export function DocsPage() {
  const contractList = [
    {
      name: "TyptoKeycap.sol",
      role: "ERC-721 + ERC-2981 (5% royalty), 20 free Genesis Keycaps, 1/hour drip capped at 10 slots, 0.0006 ETH mint.",
      address: CONTRACTS.keycap,
    },
    {
      name: "TyptoIssues.sol",
      role: "ERC-1155 + ERC-2981 (5% royalty) Open Edition (0.0003 ETH), 25x25 Sheet commitments, 5 glyphs/day, no-overwrite, isolated 90/10 ETH split.",
      address: CONTRACTS.issues,
    },
    {
      name: "TyptoRenderer.sol",
      role: "Read-only on-chain 1:1 monochrome SVG renderer (1000x1000 viewBox) and base64 metadata encoder.",
      address: CONTRACTS.renderer,
    },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Documentation</h1>

      {/* Preface */}
      <section id="preface" className="mt-6 border border-ink bg-stone p-6">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
          Preface
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-ink">
          Typto is adapted from a legendary product on Base. Sincere shoutout to all the artists
          and co-founders of{" "}
          <a
            href={LINKS.basePaint}
            target="_blank"
            rel="noreferrer"
            className="font-medium underline underline-offset-2"
          >
            BasePaint.xyz
          </a>
          , whose daily collaborative rhythm showed how fun on-chain culture can be.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-ink">
          Typto is built independently by{" "}
          <a
            href={LINKS.authorX}
            target="_blank"
            rel="noreferrer"
            className="font-medium underline underline-offset-2"
          >
            @tomo_stream
          </a>
          . It is not affiliated with BasePaint in any way, and exists purely out of respect for
          their craft and with the hope of bringing fresh daily energy, coordination, and
          collectible momentum back to NFTs on Base.
        </p>
      </section>

      {/* Overview */}
      <section id="overview" className="mt-10 border-t border-hairline pt-8">
        <h2 className="text-xl font-semibold tracking-tight text-ink">Overview</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Every 24 hours at 12:00 UTC, Typto opens a blank 25x25 monochrome Sheet on Base. Keycap
          holders coordinate in Margin and stamp up to 5 permanent glyphs per day. When the 24-hour
          window closes, the Sheet locks permanently into an on-chain 1:1 SVG Issue that anyone can
          collect as an unlimited Open Edition for the next 24 hours.
        </p>
      </section>

      {/* Glossary */}
      <section id="glossary" className="mt-10 border-t border-hairline pt-8">
        <h2 className="text-xl font-semibold tracking-tight text-ink">Glossary</h2>
        <dl className="mt-4 divide-y divide-hairline border-y border-hairline">
          {GLOSSARY.map((item) => (
            <div key={item.term} className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-12">
              <dt className="font-mono text-xs font-semibold text-ink sm:col-span-3">
                {item.term}
              </dt>
              <dd className="text-sm text-muted sm:col-span-9">{item.def}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Grid Rules & Continuous Margin */}
      <section id="grid-rules" className="mt-10 border-t border-hairline pt-8">
        <h2 className="text-xl font-semibold tracking-tight text-ink">Grid Rules & Margin</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
          <li>Grid dimensions: 25 columns (A through Y) by 25 rows (1 through 25), 625 cells total.</li>
          <li>Allowed characters: printable ASCII letters (A-Z, a-z), digits (0-9), and standard punctuation.</li>
          <li>Quota: 1 Keycap grants 5 glyphs per UTC day. Unused daily glyphs do not roll over.</li>
          <li>Permanence: once stamped on-chain, a cell can never be overwritten or erased.</li>
          <li>
            Margin chat retention: Margin is a single continuous global chat room across all days
            and is never wiped on daily reset. It maintains a rolling 200-message FIFO window so the
            200 newest messages stay live while older messages prune automatically.
          </li>
        </ul>
      </section>

      {/* Keycap Economics */}
      <section id="keycap-economics" className="mt-10 border-t border-hairline pt-8">
        <h2 className="text-xl font-semibold tracking-tight text-ink">Keycap Economics</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
          <li>Launch schedule: Keycap Mint opens 2026-12-24 09:00 UTC. Sheet #1 opens 2026-12-24 12:00 UTC.</li>
          <li>Genesis seeding: 20 free Genesis Keycaps minted on Day 1 for early contributors.</li>
          <li>Hourly drip: +1 Keycap opens every hour and stacks up to a maximum of 10 open slots. Once 10 slots are open, accrual pauses until a Keycap is minted.</li>
          <li>Mint price: 0.0006 ETH (~$2) in ETH on Base, max 1 Keycap per transaction, with per-wallet cooldown and anti-sniper signature gate.</li>
          <li>Secondary royalty: 5% via ERC-2981.</li>
        </ul>
      </section>

      {/* Issues & Payouts */}
      <section id="issues-payouts" className="mt-10 border-t border-hairline pt-8">
        <h2 className="text-xl font-semibold tracking-tight text-ink">Issues & Payouts</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
          <li>Open Edition window: 24 hours immediately following each Sheet lock at 12:00 UTC.</li>
          <li>Mint price: 0.0003 ETH (~$1) per edition, unlimited supply during the 24-hour window.</li>
          <li>Revenue split: 90% is isolated strictly for that day's contributing Typists proportional to glyphs stamped; 10% goes to the protocol treasury.</li>
          <li>Pull-based claims: Typists withdraw their ETH share at any time via claimEarnings() from their Profile page. Protocol admins cannot access the Typist pool.</li>
        </ul>
      </section>

      {/* Smart Contracts */}
      <section id="smart-contracts" className="mt-10 border-t border-ink pt-8">
        <h2 className="text-xl font-semibold tracking-tight text-ink">Smart Contracts</h2>
        <p className="mt-2 text-sm text-muted">
          All Typto contracts are verified publicly on Basescan so anyone can audit the rules before
          minting a Keycap or collecting an Issue.
        </p>

        <div className="mt-4 divide-y divide-hairline border border-ink">
          {contractList.map((c) => (
            <div key={c.name} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-mono text-sm font-semibold text-ink">{c.name}</h3>
                {c.address ? (
                  <a
                    href={`${BASESCAN_URL}/address/${c.address}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-xs text-ink underline underline-offset-2"
                  >
                    {c.address}
                  </a>
                ) : (
                  <span className="border border-hairline px-2 py-0.5 font-mono text-[11px] text-muted">
                    Pending Base mainnet deployment
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">{c.role}</p>
            </div>
          ))}
        </div>

        <div className="mt-6 border border-hairline bg-stone p-4">
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
            Pre-Mint Audit Checklist
          </h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-ink">
            {AUDIT_CHECKLIST.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ol>
        </div>
      </section>

      {/* Architecture */}
      <section id="architecture" className="mt-10 border-t border-hairline pt-8">
        <h2 className="text-xl font-semibold tracking-tight text-ink">Architecture</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          On-chain truth lives on Base across three minimal Solidity contracts. Real-time Sheet
          indexing, Typist display profiles, and the continuous 200-message Margin room run on
          Supabase Postgres and Realtime. Issue artwork renders 100% on-chain as 1:1 monochrome SVG
          with zero external server dependency.
        </p>
      </section>
    </div>
  );
}
