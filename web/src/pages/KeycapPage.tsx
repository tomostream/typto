import { trackEvent } from "../lib/analytics";
import { useMemo, useState } from "react";
import { parseEther } from "viem";
import { useAccount, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import {
  CHAIN_ID,
  CHAIN_NAME,
  CONTRACTS,
  CONTRACTS_DEPLOYED,
  GENESIS_KEYCAP_MAX,
  KEYCAP_PRICE_ETH,
  KEYCAP_PRICE_USD_APPROX,
  MAX_GLYPHS_PER_DAY,
  MAX_KEYCAP_STACK,
  MINT_START_MS,
} from "../config";
import { TYPTO_KEYCAP_ABI } from "../lib/abis";
import { BUILDER_DATA_SUFFIX } from "../lib/builderCode";
import { useToast } from "../context/ToastContext";
import { useTyptoStore } from "../context/TyptoStore";
import { TxReviewModal } from "../components/TxReviewModal";

export function KeycapPage() {
  const { address, isConnected, chainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { pushToast, dismissToast } = useToast();
  const { addActivity } = useTyptoStore();

  const [reviewOpen, setReviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const wrongNetwork = isConnected && chainId !== undefined && chainId !== CHAIN_ID;
  const isBeforeMintStart = Date.now() < MINT_START_MS;

  const { data: availableSlotsData, isLoading: loadingSlots, refetch: refetchSlots } = useReadContract({
    address: CONTRACTS.keycap || undefined,
    abi: TYPTO_KEYCAP_ABI,
    functionName: "availableSlots",
    query: { enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.keycap) },
  });

  const { data: totalSupplyData } = useReadContract({
    address: CONTRACTS.keycap || undefined,
    abi: TYPTO_KEYCAP_ABI,
    functionName: "totalSupply",
    query: { enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.keycap) },
  });

  const { data: genesisMintedData } = useReadContract({
    address: CONTRACTS.keycap || undefined,
    abi: TYPTO_KEYCAP_ABI,
    functionName: "genesisMinted",
    query: { enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.keycap) },
  });

  const availableSlots = useMemo(() => {
    if (CONTRACTS_DEPLOYED && availableSlotsData !== undefined) {
      return Number(availableSlotsData);
    }
    return isBeforeMintStart ? 0 : 1;
  }, [availableSlotsData, isBeforeMintStart]);

  const totalSupply = totalSupplyData !== undefined ? Number(totalSupplyData) : 0;
  const genesisMinted = genesisMintedData !== undefined ? Number(genesisMintedData) : 0;

  function handleMintClick() {
    trackEvent("keycap_mint_click", { connected: isConnected });
    if (!isConnected) {
      openConnectModal?.();
      return;
    }
    if (isBeforeMintStart) {
      pushToast({
        title: "Keycap Mint opens 2026-12-24 09:00 UTC",
        detail: "The hourly drip pool begins accruing at 09:00 UTC.",
        tone: "info",
      });
      return;
    }
    setReviewOpen(true);
  }

  async function handleConfirmMint() {
    if (!isConnected || !address) return;
    setSubmitting(true);
    const pendingId = pushToast({
      title: "Minting Keycap",
      detail: "Confirm the transaction in your wallet.",
      tone: "pending",
    });

    try {
      if (CONTRACTS_DEPLOYED && CONTRACTS.keycap) {
        const txHash = await writeContractAsync({
          address: CONTRACTS.keycap,
          abi: TYPTO_KEYCAP_ABI,
          functionName: "mint",
          args: [0n, 0n, "0x"],
          value: parseEther(KEYCAP_PRICE_ETH),
          dataSuffix: BUILDER_DATA_SUFFIX,
        });
        dismissToast(pendingId);
        pushToast({
          title: "Keycap minted",
          detail: "You can now stamp 5 glyphs per day on the active Sheet.",
          tone: "success",
          txHash,
        });
        addActivity({
          kind: "Keycap",
          summary: `Minted 1 Keycap for ${KEYCAP_PRICE_ETH} ETH`,
          txHash,
        });
        setReviewOpen(false);
        void refetchSlots();
      } else {
        dismissToast(pendingId);
        pushToast({
          title: "Contracts pending deployment",
          detail: "Keycap minting goes live on Base at 2026-12-24 09:00 UTC.",
          tone: "info",
        });
        setReviewOpen(false);
      }
    } catch (err) {
      dismissToast(pendingId);
      pushToast({
        title: "Mint failed",
        detail: err instanceof Error ? err.message.slice(0, 120) : "Transaction rejected.",
        tone: "error",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl items-stretch px-4 py-5 sm:px-6 lg:h-[calc(100dvh-57px)] lg:items-center lg:overflow-hidden lg:py-4">
      {/* Desktop viewport-fit 2-column layout */}
      <div className="grid w-full grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch lg:gap-4">
        {/* Left: 10-Slot Hourly Drip Meter & Supply Rules */}
        <section className="flex flex-col justify-between border border-ink bg-paper p-6 lg:p-5 lg:col-span-7">
          <div>
            <div className="flex items-baseline justify-between border-b border-hairline pb-4">
              <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
                Keycap Access Pass
              </h1>
              <span className="font-mono text-xs text-muted">ERC-721 / BASE</span>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-muted">
              Every Keycap grants {MAX_GLYPHS_PER_DAY} permanent glyphs per day on the 25x25 Sheet.
              Supply drips at 1 Keycap per hour starting 2026-12-24 09:00 UTC and pauses once{" "}
              {MAX_KEYCAP_STACK} slots are stacked.
            </p>

            {/* 10-Slot Drip Visualizer */}
            <div className="mt-6">
              <div className="flex items-center justify-between font-mono text-xs">
                <span className="font-semibold text-ink">Hourly Drip Pool</span>
                <span className="text-muted">
                  {loadingSlots ? "Loading..." : `${availableSlots} / ${MAX_KEYCAP_STACK} slots open`}
                </span>
              </div>

              <div className="mt-2.5 grid grid-cols-10 gap-1.5">
                {Array.from({ length: MAX_KEYCAP_STACK }, (_, idx) => {
                  const open = idx < availableSlots;
                  return (
                    <div
                      key={idx}
                      className={`flex h-12 items-center justify-center border font-mono text-xs font-semibold transition-colors duration-150 ${
                        open
                          ? "border-ink bg-ink text-paper"
                          : "border-hairline bg-paper text-muted"
                      }`}
                    >
                      {idx + 1}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-hairline pt-5 sm:grid-cols-4">
            <div>
              <dt className="font-mono text-[11px] text-muted">Genesis</dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-ink">
                {genesisMinted} / {GENESIS_KEYCAP_MAX} free
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] text-muted">Drip Rate</dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-ink">1 / hour</dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] text-muted">Royalty</dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-ink">5% ERC-2981</dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] text-muted">Total Supply</dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-ink">{totalSupply}</dd>
            </div>
          </dl>
        </section>

        {/* Right: Price, Anti-Sniper Guard & Mint Action */}
        <section className="flex flex-col justify-between border border-ink bg-paper p-6 lg:p-5 lg:col-span-5">
          <div>
            <div className="flex items-baseline justify-between border-b border-hairline pb-4">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
                Mint Keycap
              </h2>
              <span className="font-mono text-xs text-muted">MAX 1 / TX</span>
            </div>

            <div className="mt-5 flex items-baseline justify-between">
              <div>
                <div className="font-mono text-3xl font-semibold text-ink">
                  {KEYCAP_PRICE_ETH} ETH
                </div>
                <div className="mt-1 font-mono text-xs text-muted">
                  Approx. {KEYCAP_PRICE_USD_APPROX} on Base
                </div>
              </div>
              <div className="border border-ink px-3 py-1.5 font-mono text-xs font-semibold text-ink">
                5 GLYPHS / DAY
              </div>
            </div>

            <ul className="mt-6 space-y-2.5 border-y border-hairline py-4 text-xs leading-relaxed text-muted">
              <li>Opens 2026-12-24 09:00 UTC (3 hours before Sheet #1 starts).</li>
              <li>Anti-sniper protection: max 1 Keycap per transaction, wallet cooldown, and signed web mint gate.</li>
              <li>Tradable on Base NFT marketplaces with 5% creator royalty.</li>
            </ul>
          </div>

          <div className="mt-6 space-y-3">
            {wrongNetwork && (
              <button
                type="button"
                onClick={() => switchChain({ chainId: CHAIN_ID })}
                disabled={switching}
                className="w-full border border-ink bg-stone py-3 font-mono text-xs font-semibold text-ink hover:bg-ink hover:text-paper"
              >
                {switching ? "Switching..." : `Switch to ${CHAIN_NAME}`}
              </button>
            )}

            <button
              type="button"
              onClick={handleMintClick}
              disabled={wrongNetwork || (isConnected && isBeforeMintStart) || (isConnected && !isBeforeMintStart && availableSlots === 0)}
              className="w-full border border-ink bg-ink py-3.5 text-sm font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              {!isConnected
                ? "Connect wallet to mint"
                : isBeforeMintStart
                ? "Opens Dec 24, 09:00 UTC"
                : availableSlots === 0
                ? "Pool empty (next slot drips hourly)"
                : `Mint Keycap (${KEYCAP_PRICE_ETH} ETH)`}
            </button>
          </div>
        </section>
      </div>

      <TxReviewModal
        open={reviewOpen}
        title="Confirm Keycap Mint"
        confirmLabel="Confirm in wallet"
        submitting={submitting}
        onClose={() => setReviewOpen(false)}
        onConfirm={() => void handleConfirmMint()}
        rows={[
          { label: "Asset", value: "Typto Keycap (ERC-721)" },
          { label: "Quantity", value: "1 (max 1 per tx)" },
          { label: "Price", value: `${KEYCAP_PRICE_ETH} ETH (~${KEYCAP_PRICE_USD_APPROX})` },
          { label: "Daily Quota", value: "5 permanent glyphs / day" },
        ]}
      />
    </div>
  );
}
