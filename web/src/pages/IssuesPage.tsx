import { trackEvent } from "../lib/analytics";
import { useEffect, useMemo, useState } from "react";
import { formatEther, hexToBytes, parseEther } from "viem";
import { useAccount, usePublicClient, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import {
  BASESCAN_URL,
  CHAIN_ID,
  CHAIN_NAME,
  CONTRACTS,
  CONTRACTS_DEPLOYED,
  DAY_DURATION_MS,
  ISSUE_PRICE_ETH,
  ISSUE_PRICE_USD_APPROX,
  SHEET_START_MS,
} from "../config";
import { TYPTO_ISSUES_ABI } from "../lib/abis";
import { BUILDER_DATA_SUFFIX } from "../lib/builderCode";
import { getSupabase } from "../lib/supabase";
import { formatTypistLabel, getActiveDayId, indexToCoord, type IssueRecord } from "../lib/sheet";
import { SheetSvg } from "../components/SheetSvg";
import { EmptyIssueFrames } from "../components/EmptyIssueFrames";
import { formatUtcStamp, useSheetAttribution } from "../lib/attribution";
import { TxReviewModal } from "../components/TxReviewModal";
import { useToast } from "../context/ToastContext";
import { useTyptoStore } from "../context/TyptoStore";

type LoadState = "loading" | "ready" | "error";

const EMPTY_CELLS: Record<number, string> = {};

function formatIssueDateUtc(dayId: number): string {
  const d = new Date(SHEET_START_MS + dayId * DAY_DURATION_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} 12:00 UTC`;
}

export function IssuesPage() {
  const { address, isConnected, chainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const publicClient = usePublicClient({ chainId: CHAIN_ID });
  const { pushToast, dismissToast } = useToast();
  const { profiles, addActivity, requestBasenames } = useTyptoStore();


  const [issues, setIssues] = useState<IssueRecord[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedDayId, setSelectedDayId] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [highlightedTypist, setHighlightedTypist] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [hoverIssueCell, setHoverIssueCell] = useState<number | null>(null);

  const wrongNetwork = isConnected && chainId !== undefined && chainId !== CHAIN_ID;

  // Issue ownership badge: only for a connected wallet viewing a real locked Issue.
  const { data: ownedIssueBalance } = useReadContract({
    address: CONTRACTS.issues || undefined,
    abi: TYPTO_ISSUES_ABI,
    functionName: "balanceOf",
    args: address && selectedDayId !== null ? [address, BigInt(selectedDayId)] : address && issues[0] ? [address, BigInt(issues[0].dayId)] : undefined,
    chainId: CHAIN_ID,
    query: {
      enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.issues && address && (selectedDayId !== null || issues.length > 0)),
    },
  });
  const ownedIssueCount = isConnected ? Number(ownedIssueBalance ?? 0n) : 0;

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoadState("loading");
      try {
        const activeDay = getActiveDayId();
        // Locked Issues are days strictly before the active Sheet day.
        const lockedDays: number[] = [];
        for (let d = activeDay - 1; d >= 1; d--) lockedDays.push(d);

        if (lockedDays.length === 0) {
          if (!cancelled) {
            setIssues([]);
            setLoadState("ready");
          }
          return;
        }

        const cellsByDay = new Map<number, Record<number, string>>();
        const glyphsByDay = new Map<number, number>();
        const mintedByDay = new Map<number, number>();
        const poolByDay = new Map<number, string>();
        const openByDay = new Map<number, boolean>();
        const authorsByDay = new Map<number, Map<string, number[]>>();

        if (CONTRACTS_DEPLOYED && CONTRACTS.issues && publicClient) {
          for (const dayId of lockedDays) {
            const [sheetHex, minted, pool, open] = await Promise.all([
              publicClient.readContract({
                address: CONTRACTS.issues,
                abi: TYPTO_ISSUES_ABI,
                functionName: "getSheet",
                args: [BigInt(dayId)],
              }),
              publicClient.readContract({
                address: CONTRACTS.issues,
                abi: TYPTO_ISSUES_ABI,
                functionName: "issueMinted",
                args: [BigInt(dayId)],
              }),
              publicClient.readContract({
                address: CONTRACTS.issues,
                abi: TYPTO_ISSUES_ABI,
                functionName: "typistPool",
                args: [BigInt(dayId)],
              }),
              publicClient.readContract({
                address: CONTRACTS.issues,
                abi: TYPTO_ISSUES_ABI,
                functionName: "isIssueMintOpen",
                args: [BigInt(dayId)],
              }),
            ]);
            const bytes = hexToBytes(sheetHex);
            const cells: Record<number, string> = {};
            let count = 0;
            for (let i = 0; i < bytes.length; i++) {
              const code = bytes[i];
              if (code >= 0x21 && code <= 0x7e) {
                cells[i] = String.fromCharCode(code);
                count++;
              }
            }
            cellsByDay.set(dayId, cells);
            glyphsByDay.set(dayId, count);
            mintedByDay.set(dayId, Number(minted));
            poolByDay.set(dayId, Number(formatEther(pool)).toFixed(4));
            openByDay.set(dayId, Boolean(open));
          }
        }

        const sb = getSupabase();
        if (sb) {
          const { data, error } = await sb
            .from("sheet_cells")
            .select("day_id, cell_index, glyph, author_address")
            .in("day_id", lockedDays);
          if (error) throw error;
          for (const row of data ?? []) {
            const dayId = Number(row.day_id);
            const idx = Number(row.cell_index);
            if (!cellsByDay.has(dayId)) cellsByDay.set(dayId, {});
            cellsByDay.get(dayId)![idx] = String(row.glyph);
            const authors = authorsByDay.get(dayId) ?? new Map<string, number[]>();
            const key = String(row.author_address);
            authors.set(key, [...(authors.get(key) ?? []), idx]);
            authorsByDay.set(dayId, authors);
          }
          const { data: idxRows } = await sb
            .from("issues_index")
            .select("day_id, total_minted, typist_pool_wei")
            .in("day_id", lockedDays);
          for (const row of idxRows ?? []) {
            const dayId = Number(row.day_id);
            if (!mintedByDay.has(dayId)) mintedByDay.set(dayId, Number(row.total_minted ?? 0));
            if (!poolByDay.has(dayId)) {
              poolByDay.set(dayId, Number(formatEther(BigInt(row.typist_pool_wei ?? 0))).toFixed(4));
            }
          }
        }

        const records: IssueRecord[] = lockedDays.map((dayId) => {
          const cells = cellsByDay.get(dayId) ?? {};
          const authors = authorsByDay.get(dayId);
          const typists = authors
            ? Array.from(authors.entries())
                .map(([addr, cellList]) => ({
                  address: addr,
                  glyphs: cellList.length,
                  cells: cellList,
                }))
                .sort((a, b) => b.glyphs - a.glyphs)
            : [];
          return {
            dayId,
            dateUtc: formatIssueDateUtc(dayId),
            cells,
            totalGlyphs: glyphsByDay.get(dayId) ?? Object.keys(cells).length,
            totalMinted: mintedByDay.get(dayId) ?? 0,
            poolEth: poolByDay.get(dayId) ?? "0.0000",
            isMintOpen: openByDay.get(dayId) ?? false,
            typists,
          };
        });

        if (!cancelled) {
          setIssues(records);
          setLoadState("ready");
        }
      } catch {
        if (!cancelled) setLoadState("error");
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [publicClient, reloadKey]);

  const featured = useMemo(() => {
    if (issues.length === 0) return null;
    if (selectedDayId !== null) {
      return issues.find((i) => i.dayId === selectedDayId) ?? issues[0];
    }
    return issues[0];
  }, [issues, selectedDayId]);

  useEffect(() => {
    requestBasenames(issues.flatMap((i) => i.typists.map((t) => t.address)));
  }, [issues, requestBasenames]);

  const highlightCells = useMemo(() => {
    if (!highlightedTypist || !featured) return undefined;
    const match = featured.typists.find(
      (t) => t.address.toLowerCase() === highlightedTypist.toLowerCase()
    );
    return match ? new Set(match.cells) : undefined;
  }, [featured, highlightedTypist]);

  const totalPriceEth = (Number(ISSUE_PRICE_ETH) * quantity).toFixed(4);
  const issueFilled = useMemo(
    () => (featured ? Object.keys(featured.cells).map(Number).sort((a, b) => a - b) : []),
    [featured]
  );
  const issueAttribution = useSheetAttribution(featured?.dayId ?? 0, issueFilled);

  function handleCollectClick() {
    trackEvent("issue_mint_click", { connected: isConnected });
    if (!featured) return;
    if (!isConnected) {
      openConnectModal?.();
      return;
    }
    if (!featured.isMintOpen) {
      pushToast({
        title: `Issue #${featured.dayId} mint is closed`,
        detail: "Each Issue is open for 24 hours after its Sheet locks.",
        tone: "info",
      });
      return;
    }
    setReviewOpen(true);
  }

  async function handleConfirmCollect() {
    if (!isConnected || !address || !featured) return;
    setSubmitting(true);
    const pendingId = pushToast({
      title: "Collecting Issue",
      detail: "Confirm the transaction in your wallet.",
      tone: "pending",
    });

    try {
      if (CONTRACTS_DEPLOYED && CONTRACTS.issues) {
        const txHash = await writeContractAsync({
          address: CONTRACTS.issues,
          abi: TYPTO_ISSUES_ABI,
          functionName: "mintIssue",
          args: [BigInt(featured.dayId), BigInt(quantity)],
          value: parseEther(totalPriceEth),
          dataSuffix: BUILDER_DATA_SUFFIX,
        });
        dismissToast(pendingId);
        pushToast({
          title: "Issue collected",
          detail: `Minted ${quantity} edition(s) of Issue #${featured.dayId}.`,
          tone: "success",
          txHash,
        });
        addActivity({
          kind: "Issue",
          summary: `Collected ${quantity}x Issue #${featured.dayId} (${totalPriceEth} ETH)`,
          txHash,
        });
        setReviewOpen(false);
        setReloadKey((k) => k + 1);
      } else {
        dismissToast(pendingId);
        pushToast({
          title: "Issue mint not open",
          detail: "Issue minting is not available yet.",
          tone: "info",
        });
        setReviewOpen(false);
      }
    } catch (err) {
      dismissToast(pendingId);
      pushToast({
        title: "Collect failed",
        detail: err instanceof Error ? err.message.slice(0, 120) : "Transaction rejected.",
        tone: "error",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const previewCells = featured ? featured.cells : EMPTY_CELLS;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col px-4 py-5 sm:px-6 lg:h-[calc(100dvh-57px)] lg:overflow-hidden lg:py-4">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-4">
        {/* Left: 1:1 Issue canvas scaled to viewport height */}
        <div className="flex min-h-0 items-center justify-center lg:col-span-6">
          <div className="flex w-full max-w-[560px] flex-col border border-ink bg-paper p-2.5 lg:w-auto">
            <div className="relative mx-auto aspect-square w-full lg:h-[min(calc(100dvh-190px),560px)] lg:w-auto">
              {loadState === "loading" ? (
                <div className="typto-shimmer absolute inset-0" />
              ) : (
                <SheetSvg
                  cells={previewCells}
                  highlightedCells={highlightCells}
                  className="h-full w-full"
                />
              )}
              {loadState !== "loading" && featured && (
                <div className="absolute inset-0 grid grid-cols-[repeat(25,minmax(0,1fr))] grid-rows-[repeat(25,minmax(0,1fr))]">
                  {Array.from({ length: 625 }, (_, idx) => {
                    const glyph = featured.cells[idx];
                    const attr = glyph ? issueAttribution[idx] : undefined;
                    const row = Math.floor(idx / 25);
                    const col = idx % 25;
                    const active = hoverIssueCell === idx && Boolean(glyph);
                    return (
                      <div
                        key={idx}
                        className="relative"
                        onMouseEnter={() => setHoverIssueCell(idx)}
                        onMouseLeave={() => setHoverIssueCell((c) => (c === idx ? null : c))}
                        onClick={() => setHoverIssueCell((c) => (c === idx ? null : idx))}
                      >
                        {active && (
                          <div
                            role="tooltip"
                            className={`pointer-events-none absolute z-30 w-max max-w-[220px] border border-ink bg-ink px-2 py-1.5 text-left font-mono text-[10px] leading-snug text-paper ${
                              row < 3 ? "top-full mt-1" : "bottom-full mb-1"
                            } ${col < 4 ? "left-0" : col > 20 ? "right-0" : "left-1/2 -translate-x-1/2"}`}
                          >
                            <div className="font-semibold">
                              {indexToCoord(idx)} : {glyph}
                            </div>
                            <div>
                              Placed by:{" "}
                              {attr
                                ? formatTypistLabel(attr.author, profiles[attr.author.toLowerCase()])
                                : "not recorded"}
                            </div>
                            {attr && formatUtcStamp(attr.at) && <div>{formatUtcStamp(attr.at)}</div>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-hairline pt-2 font-mono text-[11px] text-muted">
              <span>{featured ? `ISSUE #${featured.dayId}` : "ISSUE #1"}</span>
              <span>
                {featured
                  ? highlightedTypist
                    ? "Highlighting selected Typist"
                    : `${featured.totalGlyphs} / 625 GLYPHS`
                  : "1:1 GRID"}
              </span>
            </div>
          </div>
        </div>

        {/* Right: metadata, CTA, Typists, archive */}
        <div className="flex min-h-0 flex-col border border-ink bg-paper lg:col-span-6">
          {loadState === "error" ? (
            <div className="flex flex-1 flex-col items-start justify-center p-6">
              <p className="text-sm text-ink">Could not load Issues.</p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="mt-3 border border-ink px-3 py-1.5 font-mono text-xs text-ink hover:bg-ink hover:text-paper"
              >
                Retry
              </button>
            </div>
          ) : loadState === "loading" ? (
            <div className="flex-1 space-y-3 p-5">
              <div className="typto-shimmer h-8 w-1/2" />
              <div className="typto-shimmer h-16 w-full" />
              <div className="typto-shimmer h-10 w-full" />
              <div className="typto-shimmer h-28 w-full" />
            </div>
          ) : (
            <>
              <div className="p-5 lg:p-4">
                <div className="flex items-baseline justify-between border-b border-hairline pb-3">
                  <div>
                    <h1 className="text-2xl font-semibold tracking-tight text-ink">
                      {featured ? `Issue #${featured.dayId}` : "Issue #1"}
                    </h1>
                    {featured && ownedIssueCount > 0 && (
                      <span className="mt-1 inline-block border border-ink px-2 py-0.5 font-mono text-[11px] text-ink">
                        You own {ownedIssueCount}
                      </span>
                    )}
                    <p className="mt-0.5 font-mono text-xs text-muted">
                      24h Unlimited Open Edition / 90% to Typists
                    </p>
                  </div>
                  <span className="border border-ink px-2.5 py-1 font-mono text-xs font-semibold text-ink">
                    {ISSUE_PRICE_ETH} ETH ({ISSUE_PRICE_USD_APPROX})
                  </span>
                </div>

                {featured ? (
                  <>
                    <dl className="mt-3 grid grid-cols-3 gap-3 border-b border-hairline pb-3">
                      <div>
                        <dt className="font-mono text-[11px] text-muted">Minted</dt>
                        <dd className="mt-0.5 font-mono text-sm font-semibold text-ink">
                          {featured.totalMinted}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[11px] text-muted">Typist Pool</dt>
                        <dd className="mt-0.5 font-mono text-sm font-semibold text-ink">
                          {featured.poolEth} ETH
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[11px] text-muted">Locked</dt>
                        <dd className="mt-0.5 font-mono text-sm font-semibold text-ink">
                          {featured.dateUtc}
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <div className="flex items-center border border-ink">
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                          className="px-3 py-2 font-mono text-sm text-ink hover:bg-stone"
                          aria-label="Decrease quantity"
                        >
                          -
                        </button>
                        <span className="min-w-[2.5rem] text-center font-mono text-sm font-semibold text-ink">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => Math.min(100, q + 1))}
                          className="px-3 py-2 font-mono text-sm text-ink hover:bg-stone"
                          aria-label="Increase quantity"
                        >
                          +
                        </button>
                      </div>

                      {wrongNetwork ? (
                        <button
                          type="button"
                          onClick={() => switchChain({ chainId: CHAIN_ID })}
                          disabled={switching}
                          className="flex-1 border border-ink bg-stone px-4 py-2.5 font-mono text-xs font-semibold text-ink hover:bg-ink hover:text-paper"
                        >
                          {switching ? "Switching..." : `Switch to ${CHAIN_NAME}`}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleCollectClick}
                          disabled={isConnected && !featured.isMintOpen}
                          className="flex-1 border border-ink bg-ink px-4 py-2.5 text-sm font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {!isConnected
                            ? "Connect wallet to collect"
                            : featured.isMintOpen
                            ? `Collect Issue (${totalPriceEth} ETH)`
                            : "Mint window closed"}
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="mt-3 border border-hairline bg-stone px-4 py-3">
                    <p className="text-sm text-ink">
                      Issue #1 opens after Sheet #1 closes on 2026-12-25 12:00 UTC.
                    </p>
                  </div>
                )}
              </div>

              {/* Typists */}
              <div className="flex min-h-0 flex-1 flex-col border-t border-hairline px-5 py-3 lg:px-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
                    Typists{featured ? ` (${featured.typists.length})` : ""}
                  </h2>
                  {highlightedTypist && (
                    <button
                      type="button"
                      onClick={() => setHighlightedTypist(null)}
                      className="font-mono text-[11px] text-muted underline hover:text-ink"
                    >
                      Clear highlight
                    </button>
                  )}
                </div>

                {!featured || featured.typists.length === 0 ? (
                  <p className="mt-2 text-xs text-muted">
                    {featured
                      ? "No Typists recorded for this Issue."
                      : "Contributors appear here after Sheet #1 locks."}
                  </p>
                ) : (
                  <div className="mt-2 min-h-0 flex-1 divide-y divide-hairline overflow-y-auto border border-hairline lg:max-h-none">
                    {featured.typists.map((t) => {
                      const stored = profiles[t.address.toLowerCase()];
                      const label = formatTypistLabel(t.address, {
                        username: stored?.username ?? t.username,
                        basename: stored?.basename ?? t.basename,
                      });
                      const isActive =
                        highlightedTypist?.toLowerCase() === t.address.toLowerCase();
                      return (
                        <div
                          key={t.address}
                          className={`flex items-center justify-between px-3 py-2 text-xs transition-colors duration-150 ${
                            isActive ? "bg-ink text-paper" : "bg-paper text-ink hover:bg-stone"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setHighlightedTypist((curr) =>
                                curr?.toLowerCase() === t.address.toLowerCase() ? null : t.address
                              )
                            }
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                          >
                            <span className="truncate font-mono font-medium">{label}</span>
                            <span
                              className={`shrink-0 font-mono text-[11px] ${
                                isActive ? "text-paper/80" : "text-muted"
                              }`}
                            >
                              {t.glyphs} {t.glyphs === 1 ? "glyph" : "glyphs"}
                            </span>
                          </button>
                          <a
                            href={`${BASESCAN_URL}/address/${t.address}`}
                            target="_blank"
                            rel="noreferrer"
                            className={`ml-3 shrink-0 font-mono text-[10px] underline underline-offset-2 ${
                              isActive ? "text-paper" : "text-muted hover:text-ink"
                            }`}
                          >
                            Basescan
                          </a>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Compact archive selector */}
              <div className="border-t border-hairline px-5 py-3 lg:px-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
                    Archive
                  </h2>
                  <span className="font-mono text-[11px] text-muted">
                    {issues.length} {issues.length === 1 ? "Issue" : "Issues"}
                  </span>
                </div>
                {issues.length === 0 ? (
                  <div className="mt-2">
                    <EmptyIssueFrames compact />
                  </div>
                ) : (
                  <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                    {issues.map((issue) => {
                      const active = featured?.dayId === issue.dayId;
                      return (
                        <button
                          key={issue.dayId}
                          type="button"
                          onClick={() => {
                            setSelectedDayId(issue.dayId);
                            setHighlightedTypist(null);
                          }}
                          className={`shrink-0 border px-3 py-1.5 font-mono text-xs transition-colors duration-150 ${
                            active
                              ? "border-ink bg-ink text-paper"
                              : "border-hairline text-ink hover:border-ink"
                          }`}
                        >
                          #${issue.dayId}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {featured && (
        <TxReviewModal
          open={reviewOpen}
          title="Confirm Issue Mint"
          confirmLabel="Confirm in wallet"
          submitting={submitting}
          onClose={() => setReviewOpen(false)}
          onConfirm={() => void handleConfirmCollect()}
          rows={[
            { label: "Issue", value: `#${featured.dayId}` },
            { label: "Quantity", value: String(quantity) },
            { label: "Total", value: `${totalPriceEth} ETH` },
            { label: "Revenue Split", value: "90% Typists / 10% Protocol" },
          ]}
        />
      )}
    </div>
  );
}
