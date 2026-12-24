import { trackEvent } from "../lib/analytics";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { formatEther, formatUnits, parseEther } from "viem";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import {
  CHAIN_ID,
  CHAIN_NAME,
  CONTRACTS,
  CONTRACTS_DEPLOYED,
  DEAD_BURN_ADDRESS,
  KEYCAP_PRICE_ETH,
  KEYCAP_ROUTER_ADDRESS,
  MAX_GLYPHS_PER_DAY,
  MAX_KEYCAP_STACK,
  MINT_START_MS,
} from "../config";
import { TOKEN_CONFIG } from "../config/token";
import { TYPTO_KEYCAP_ABI, TYPTO_KEYCAP_ROUTER_ABI } from "../lib/abis";
import { ERC20_ABI } from "../lib/tokenSwap";
import { BUILDER_DATA_SUFFIX } from "../lib/builderCode";
import { useToast } from "../context/ToastContext";
import { useTyptoStore } from "../context/TyptoStore";
import { TxReviewModal } from "../components/TxReviewModal";

function formatWholeTokens(raw: bigint, decimals = TOKEN_CONFIG.decimals): string {
  const num = Number(formatUnits(raw, decimals));
  if (!Number.isFinite(num)) return "0";
  return Math.floor(num).toLocaleString("en-US");
}

function formatCompactTokens(raw: bigint, decimals = TOKEN_CONFIG.decimals): string {
  const num = Number(formatUnits(raw, decimals));
  if (!Number.isFinite(num) || num <= 0) return "0";
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 10_000) return `${(num / 1_000).toFixed(1)}K`;
  return Math.floor(num).toLocaleString("en-US");
}

function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0m";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.ceil((seconds % 3600) / 60);
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}

export function KeycapPage() {
  const { address, isConnected, chainId } = useAccount();
  const publicClient = usePublicClient({ chainId: CHAIN_ID });
  const { openConnectModal } = useConnectModal();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { pushToast, dismissToast } = useToast();
  const { addActivity } = useTyptoStore();

  const [reviewOpen, setReviewOpen] = useState(false);
  const [approving, setApproving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const wrongNetwork = isConnected && chainId !== undefined && chainId !== CHAIN_ID;
  const isBeforeMintStart = Date.now() < MINT_START_MS;
  const typtoAddress = TOKEN_CONFIG.address ?? undefined;

  // V1 Keycap reads
  const { data: availableSlotsData, isLoading: loadingSlots, refetch: refetchSlots } =
    useReadContract({
      address: CONTRACTS.keycap || undefined,
      abi: TYPTO_KEYCAP_ABI,
      functionName: "availableSlots",
      query: { enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.keycap) },
    });

  const { data: nextSlotSecData } = useReadContract({
    address: CONTRACTS.keycap || undefined,
    abi: TYPTO_KEYCAP_ABI,
    functionName: "secondsUntilNextSlot",
    query: { enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.keycap) },
  });

  const { data: totalSupplyData, refetch: refetchSupply } = useReadContract({
    address: CONTRACTS.keycap || undefined,
    abi: TYPTO_KEYCAP_ABI,
    functionName: "totalSupply",
    query: { enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.keycap) },
  });

  const { data: dripMintedData, refetch: refetchDrip } = useReadContract({
    address: CONTRACTS.keycap || undefined,
    abi: TYPTO_KEYCAP_ABI,
    functionName: "dripMinted",
    query: { enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.keycap) },
  });

  // Router reads
  const { data: burnAmountData, isLoading: loadingBurn } = useReadContract({
    address: KEYCAP_ROUTER_ADDRESS,
    abi: TYPTO_KEYCAP_ROUTER_ABI,
    functionName: "burnAmount",
  });

  const { data: mintPriceData } = useReadContract({
    address: KEYCAP_ROUTER_ADDRESS,
    abi: TYPTO_KEYCAP_ROUTER_ABI,
    functionName: "MINT_PRICE",
  });

  const { data: userCooldownData } = useReadContract({
    address: KEYCAP_ROUTER_ADDRESS,
    abi: TYPTO_KEYCAP_ROUTER_ABI,
    functionName: "userCooldown",
  });

  const { data: pausedData } = useReadContract({
    address: KEYCAP_ROUTER_ADDRESS,
    abi: TYPTO_KEYCAP_ROUTER_ABI,
    functionName: "paused",
  });

  const { data: lastMintAtData, refetch: refetchLastMint } = useReadContract({
    address: KEYCAP_ROUTER_ADDRESS,
    abi: TYPTO_KEYCAP_ROUTER_ABI,
    functionName: "lastMintAt",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(isConnected && address) },
  });

  // $TYPTO ERC-20 reads
  const { data: typtoBalanceData, refetch: refetchBalance } = useReadContract({
    address: typtoAddress,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(isConnected && address && typtoAddress) },
  });

  const { data: typtoAllowanceData, refetch: refetchAllowance } = useReadContract({
    address: typtoAddress,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: address ? [address, KEYCAP_ROUTER_ADDRESS] : undefined,
    query: { enabled: Boolean(isConnected && address && typtoAddress) },
  });

  const { data: deadBurnedData, refetch: refetchBurned } = useReadContract({
    address: typtoAddress,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [DEAD_BURN_ADDRESS],
    query: { enabled: Boolean(typtoAddress) },
  });

  const availableSlots = useMemo(() => {
    if (CONTRACTS_DEPLOYED && availableSlotsData !== undefined) {
      return Number(availableSlotsData);
    }
    return isBeforeMintStart ? 0 : 1;
  }, [availableSlotsData, isBeforeMintStart]);

  const nextSlotSec = nextSlotSecData !== undefined ? Number(nextSlotSecData) : 0;
  const totalSupply = totalSupplyData !== undefined ? Number(totalSupplyData) : 0;
  const dripMinted = dripMintedData !== undefined ? Number(dripMintedData) : 0;

  const mintPriceWei = mintPriceData ?? parseEther(KEYCAP_PRICE_ETH);
  const mintPriceDisplay = formatEther(mintPriceWei);
  const burnAmountWei = burnAmountData ?? 0n;
  const burnAmountDisplay = burnAmountData !== undefined ? formatWholeTokens(burnAmountWei) : "...";
  const totalBurnedDisplay =
    deadBurnedData !== undefined ? `${formatCompactTokens(deadBurnedData)} TYPTO` : "0 TYPTO";

  const routerPaused = Boolean(pausedData);
  const userCooldownSec = userCooldownData !== undefined ? Number(userCooldownData) : 43200;
  const cooldownHours = Math.max(1, Math.round(userCooldownSec / 3600));
  const lastMintAtSec = lastMintAtData !== undefined ? Number(lastMintAtData) : 0;
  const cooldownRemainingSec =
    isConnected && lastMintAtSec > 0 && userCooldownSec > 0
      ? Math.max(0, lastMintAtSec + userCooldownSec - nowSec)
      : 0;

  const userBalanceWei = typtoBalanceData ?? 0n;
  const userAllowanceWei = typtoAllowanceData ?? 0n;
  const hasBalanceLoaded = typtoBalanceData !== undefined && burnAmountData !== undefined;
  const hasAllowanceLoaded = typtoAllowanceData !== undefined && burnAmountData !== undefined;

  const shortfallWei =
    hasBalanceLoaded && userBalanceWei < burnAmountWei ? burnAmountWei - userBalanceWei : 0n;
  const needsMoreTypto = hasBalanceLoaded && shortfallWei > 0n;
  const needsApproval =
    hasAllowanceLoaded && !needsMoreTypto && burnAmountWei > 0n && userAllowanceWei < burnAmountWei;

  async function handleApproveTypto() {
    if (!isConnected || !address || !typtoAddress || burnAmountWei === 0n) return;
    trackEvent("keycap_approve_typto_click", { connected: true });
    setApproving(true);
    const pendingId = pushToast({
      title: "Approving TYPTO",
      detail: `Approve ${burnAmountDisplay} TYPTO for Keycap Router in your wallet.`,
      tone: "pending",
    });

    try {
      const txHash = await writeContractAsync({
        address: typtoAddress,
        abi: ERC20_ABI,
        functionName: "approve",
        args: [KEYCAP_ROUTER_ADDRESS, burnAmountWei],
        dataSuffix: BUILDER_DATA_SUFFIX,
      });
      if (publicClient) {
        await publicClient.waitForTransactionReceipt({ hash: txHash });
      }
      await refetchAllowance();
      dismissToast(pendingId);
      pushToast({
        title: "TYPTO approved",
        detail: "You can now mint your Keycap.",
        tone: "success",
        txHash,
      });
    } catch (err) {
      dismissToast(pendingId);
      pushToast({
        title: "Approval failed",
        detail: err instanceof Error ? err.message.slice(0, 120) : "Transaction rejected.",
        tone: "error",
      });
    } finally {
      setApproving(false);
    }
  }

  function handlePrimaryClick() {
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
    if (needsApproval) {
      void handleApproveTypto();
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
      if (CONTRACTS_DEPLOYED && KEYCAP_ROUTER_ADDRESS) {
        const txHash = await writeContractAsync({
          address: KEYCAP_ROUTER_ADDRESS,
          abi: TYPTO_KEYCAP_ROUTER_ABI,
          functionName: "mintWithTyptoBurn",
          args: [],
          value: mintPriceWei,
          dataSuffix: BUILDER_DATA_SUFFIX,
        });
        if (publicClient) {
          await publicClient.waitForTransactionReceipt({ hash: txHash });
        }
        dismissToast(pendingId);
        pushToast({
          title: "Keycap minted",
          detail: `Burned ${burnAmountDisplay} TYPTO. You can now stamp ${MAX_GLYPHS_PER_DAY} glyphs per day.`,
          tone: "success",
          txHash,
        });
        addActivity({
          kind: "Keycap",
          summary: `Minted 1 Keycap (${mintPriceDisplay} ETH + ${burnAmountDisplay} TYPTO burn)`,
          txHash,
        });
        setReviewOpen(false);
        void Promise.all([
          refetchSlots(),
          refetchSupply(),
          refetchDrip(),
          refetchBalance(),
          refetchAllowance(),
          refetchLastMint(),
          refetchBurned(),
        ]);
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

  const primaryDisabled =
    wrongNetwork ||
    approving ||
    submitting ||
    (isConnected &&
      (routerPaused ||
        isBeforeMintStart ||
        availableSlots === 0 ||
        cooldownRemainingSec > 0 ||
        needsMoreTypto ||
        loadingBurn));

  const primaryLabel = !isConnected
    ? "Connect wallet to mint"
    : routerPaused
    ? "Mint paused"
    : isBeforeMintStart
    ? "Opens Dec 24, 09:00 UTC"
    : availableSlots === 0
    ? "Pool empty (next slot drips hourly)"
    : cooldownRemainingSec > 0
    ? `Cooldown (${formatDuration(cooldownRemainingSec)} left)`
    : needsMoreTypto
    ? `Need ${formatWholeTokens(shortfallWei)} TYPTO`
    : approving
    ? "Approving TYPTO..."
    : needsApproval
    ? `Approve ${burnAmountDisplay} TYPTO`
    : submitting
    ? "Minting Keycap..."
    : "Mint Keycap";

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
              <span className="font-mono text-xs text-muted">BASE</span>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-muted">
              Each Keycap gives you {MAX_GLYPHS_PER_DAY} permanent letters a day on the Sheet. New
              slots open at 1 per hour, up to {MAX_KEYCAP_STACK} stacked.
            </p>

            {/* 10-Slot Drip Visualizer */}
            <div className="mt-6">
              <div className="flex items-center justify-between font-mono text-xs">
                <span className="font-semibold text-ink">Hourly Drip Pool</span>
                <span className="text-muted">
                  {loadingSlots
                    ? "Loading..."
                    : availableSlots < MAX_KEYCAP_STACK && nextSlotSec > 0
                    ? `${availableSlots} / ${MAX_KEYCAP_STACK} open · next in ${formatDuration(nextSlotSec)}`
                    : `${availableSlots} / ${MAX_KEYCAP_STACK} slots open`}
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

          <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-hairline pt-5">
            <div>
              <dt className="font-mono text-[11px] text-muted">Drip Minted</dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-ink">{dripMinted}</dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] text-muted">Current Supply</dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-ink">{totalSupply}</dd>
            </div>
            <div>
              <dt className="font-mono text-[11px] text-muted">TYPTO Burned</dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-ink">{totalBurnedDisplay}</dd>
            </div>
          </dl>
        </section>

        {/* Right: Price, Direct $TYPTO Burn & 2-Step Mint Action */}
        <section className="flex flex-col justify-between border border-ink bg-paper p-6 lg:p-5 lg:col-span-5">
          <div>
            <div className="flex items-baseline justify-between border-b border-hairline pb-4">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
                Mint Keycap
              </h2>
              <span className="font-mono text-xs text-muted">MAX 1 / TX</span>
            </div>

            <div className="mt-5">
              <div className="font-mono text-3xl font-semibold text-ink">
                {mintPriceDisplay} ETH
              </div>
              <div className="mt-1.5 font-mono text-sm font-semibold text-ink">
                + {loadingBurn ? "Loading..." : `${burnAmountDisplay} TYPTO burned`}
              </div>
              <p className="mt-1 text-xs text-muted">
                Direct burn to 0x...dEaD. Zero swap.
              </p>
            </div>

            <div className="mt-5 border-y border-hairline py-3.5 text-xs leading-relaxed text-muted">
              {!isConnected ? (
                <div className="flex items-center justify-between gap-2">
                  <span>Tradable on Base. 5% royalty. {cooldownHours}h wallet cooldown.</span>
                  <Link
                    to="/token"
                    className="shrink-0 font-mono font-semibold text-ink underline underline-offset-2"
                  >
                    Buy $TYPTO
                  </Link>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 font-mono">
                    <span>Your TYPTO</span>
                    <span className="font-semibold text-ink">
                      {typtoBalanceData !== undefined
                        ? `${formatWholeTokens(userBalanceWei)} TYPTO`
                        : "..."}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      {routerPaused
                        ? "Router is currently paused."
                        : cooldownRemainingSec > 0
                        ? `Cooldown active: ${formatDuration(cooldownRemainingSec)} remaining.`
                        : needsMoreTypto
                        ? `Need ${formatWholeTokens(shortfallWei)} more TYPTO to mint.`
                        : needsApproval
                        ? `Step 1 of 2: Approve ${burnAmountDisplay} TYPTO.`
                        : `Step 2 of 2: Ready to mint (${cooldownHours}h cooldown).`}
                    </span>
                    {needsMoreTypto && (
                      <Link
                        to="/token"
                        className="shrink-0 font-mono font-semibold text-ink underline underline-offset-2"
                      >
                        Buy $TYPTO
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="mt-5 space-y-2.5">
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
              onClick={handlePrimaryClick}
              disabled={primaryDisabled}
              className="w-full border border-ink bg-ink py-3.5 text-sm font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              {primaryLabel}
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
          { label: "Asset", value: "Typto Keycap" },
          { label: "ETH", value: `${mintPriceDisplay} ETH` },
          { label: "TYPTO Burn", value: `${burnAmountDisplay} TYPTO to 0x...dEaD` },
          { label: "Daily Quota", value: "5 permanent letters / day" },
        ]}
      />
    </div>
  );
}
