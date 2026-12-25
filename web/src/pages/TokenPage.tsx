import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  formatEther,
  formatUnits,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import {
  useAccount,
  useBalance,
  usePublicClient,
  useReadContract,
  useSendTransaction,
  useSwitchChain,
} from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { BASESCAN_URL, CHAIN_NAME } from "../config";
import { TOKEN_CONFIG, TOKEN_LIVE, TOKEN_TICKER } from "../config/token";
import {
  ERC20_ABI,
  PERMIT2_ABI,
  applySlippage,
  buildApprovePermit2Calldata,
  buildBuyCalldata,
  buildPermit2ApproveRouterCalldata,
  buildSellCalldata,
  formatAmount,
  quoteExactInputSingle,
} from "../lib/tokenSwap";
import { formatUtc, recordTokenTrade, useTokenTrades } from "../lib/tokenTrades";
import { formatTypistLabel, shortenAddress } from "../lib/sheet";
import { useTyptoStore } from "../context/TyptoStore";
import { useToast } from "../context/ToastContext";

type Side = "buy" | "sell";
type Slippage = 1 | 3 | 5;

interface DexStats {
  price: string;
  mcap: string;
  volume: string;
  change: string;
  changeRaw: number | null;
}

const EMPTY_STATS: DexStats = { price: "--", mcap: "--", volume: "--", change: "--", changeRaw: null };

function compactUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "--";
  const abs = Math.abs(n);
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

function priceUsd(raw: string | undefined): string {
  const n = Number(raw);
  if (!raw || !Number.isFinite(n)) return "--";
  if (n === 0) return "$0";
  if (n >= 1) return `$${n.toFixed(4)}`;
  // subscript-free compact form for tiny prices
  return `$${n.toPrecision(4).replace(/\.?0+$/, "")}`;
}

function sanitizeDecimal(v: string): string {
  const cleaned = v.replace(/[^0-9.]/g, "");
  const parts = cleaned.split(".");
  return parts.length > 2 ? `${parts[0]}.${parts.slice(1).join("")}` : cleaned;
}

function safeParse(v: string, decimals: number): bigint | null {
  if (!v || v === "." ) return null;
  try {
    const n = parseUnits(v as `${number}`, decimals);
    return n > 0n ? n : null;
  } catch {
    return null;
  }
}

export function TokenPage() {
  const { address, isConnected, chainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { sendTransactionAsync } = useSendTransaction();
  const publicClient = usePublicClient({ chainId: TOKEN_CONFIG.chainId });
  const { pushToast, dismissToast } = useToast();
  const { profiles, requestBasenames } = useTyptoStore();

  const tokenAddress = TOKEN_CONFIG.address as Address | null;
  const live = TOKEN_LIVE && tokenAddress !== null;
  const symbolLabel = TOKEN_CONFIG.symbol || "Token";

  const [side, setSide] = useState<Side>("buy");
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState<Slippage>(3);
  const [quote, setQuote] = useState<bigint | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [busy, setBusy] = useState<null | "approve" | "swap">(null);
  const [copied, setCopied] = useState(false);
  const [stats, setStats] = useState<DexStats>(EMPTY_STATS);

  const wrongNetwork = isConnected && chainId !== undefined && chainId !== TOKEN_CONFIG.chainId;

  // Balances
  const { data: ethBal, refetch: refetchEth } = useBalance({
    address,
    chainId: TOKEN_CONFIG.chainId,
    query: { enabled: Boolean(address), refetchInterval: 20_000 },
  });
  const { data: tokenBalRaw, refetch: refetchToken } = useReadContract({
    address: tokenAddress ?? undefined,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: TOKEN_CONFIG.chainId,
    query: { enabled: Boolean(live && address), refetchInterval: 20_000 },
  });
  const tokenBal = (tokenBalRaw as bigint | undefined) ?? 0n;

  const { data: erc20AllowanceRaw, refetch: refetchErc20Allowance } = useReadContract({
    address: tokenAddress ?? undefined,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: address ? [address, TOKEN_CONFIG.permit2] : undefined,
    chainId: TOKEN_CONFIG.chainId,
    query: { enabled: Boolean(live && address && side === "sell") },
  });

  const { data: permit2AllowanceRaw, refetch: refetchPermit2Allowance } = useReadContract({
    address: TOKEN_CONFIG.permit2,
    abi: PERMIT2_ABI,
    functionName: "allowance",
    args: address && tokenAddress ? [address, tokenAddress, TOKEN_CONFIG.universalRouter] : undefined,
    chainId: TOKEN_CONFIG.chainId,
    query: { enabled: Boolean(live && address && tokenAddress && side === "sell") },
  });

  const amountWei = useMemo(
    () => safeParse(amount, side === "buy" ? 18 : TOKEN_CONFIG.decimals),
    [amount, side]
  );

  // Live quote (debounced)
  useEffect(() => {
    setQuote(null);
    if (!live || !publicClient || !amountWei) return;
    let cancelled = false;
    setQuoting(true);
    const t = setTimeout(() => {
      void quoteExactInputSingle(publicClient, side, amountWei).then((q) => {
        if (cancelled) return;
        setQuote(q);
        setQuoting(false);
      });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [live, publicClient, side, amountWei]);

  // DexScreener stats
  useEffect(() => {
    if (!live || !tokenAddress) {
      setStats(EMPTY_STATS);
      return;
    }
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`);
        if (!res.ok) return;
        const json = (await res.json()) as {
          pairs?: Array<{
            chainId?: string;
            pairAddress?: string;
            priceUsd?: string;
            marketCap?: number;
            fdv?: number;
            volume?: { h24?: number };
            priceChange?: { h24?: number };
            liquidity?: { usd?: number };
          }>;
        };
        const pairs = (json.pairs ?? []).filter((p) => p.chainId === "base");
        const pair =
          pairs.find(
            (p) =>
              TOKEN_CONFIG.pairAddress &&
              p.pairAddress?.toLowerCase() === TOKEN_CONFIG.pairAddress.toLowerCase()
          ) ?? pairs.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
        if (!pair || cancelled) return;
        const ch = pair.priceChange?.h24;
        setStats({
          price: priceUsd(pair.priceUsd),
          mcap: compactUsd(pair.marketCap ?? pair.fdv),
          volume: compactUsd(pair.volume?.h24),
          change: typeof ch === "number" ? `${ch > 0 ? "+" : ""}${ch.toFixed(2)}%` : "--",
          changeRaw: typeof ch === "number" ? ch : null,
        });
      } catch {
        // keep last known stats
      }
    }
    void load();
    const id = setInterval(() => void load(), 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [live, tokenAddress]);

  const { trades, loading: tradesLoading, reload: reloadTrades } = useTokenTrades({ limit: 20 });

  useEffect(() => {
    requestBasenames(trades.map((t) => t.trader));
  }, [trades, requestBasenames]);

  const refreshAll = useCallback(() => {
    void refetchEth();
    void refetchToken();
    void refetchErc20Allowance();
    void refetchPermit2Allowance();
    reloadTrades();
  }, [refetchEth, refetchToken, refetchErc20Allowance, refetchPermit2Allowance, reloadTrades]);

  async function copyCa() {
    if (!tokenAddress) return;
    try {
      await navigator.clipboard.writeText(tokenAddress);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      pushToast({ title: "Copy failed", detail: "Select and copy the address manually.", tone: "error" });
    }
  }

  function setQuickBuy(v: string) {
    setAmount(v);
  }

  function setQuickSell(pct: number) {
    if (!live || tokenBal === 0n) return;
    const part = pct >= 100 ? tokenBal : (tokenBal * BigInt(pct)) / 100n;
    setAmount(formatUnits(part, TOKEN_CONFIG.decimals));
  }

  const erc20Allowance = (erc20AllowanceRaw as bigint | undefined) ?? 0n;
  const permit2Tuple = permit2AllowanceRaw as readonly [bigint, number, number] | undefined;
  const permit2Amount = permit2Tuple ? BigInt(permit2Tuple[0]) : 0n;
  const permit2Expiration = permit2Tuple ? Number(permit2Tuple[1]) : 0;
  const nowSec = Math.floor(Date.now() / 1000);
  const needsErc20Approval = side === "sell" && Boolean(amountWei) && erc20Allowance < (amountWei ?? 0n);
  const needsPermit2Approval =
    side === "sell" &&
    Boolean(amountWei) &&
    !needsErc20Approval &&
    (permit2Amount < (amountWei ?? 0n) || permit2Expiration <= nowSec + 60);

  const insufficient =
    Boolean(amountWei) &&
    (side === "buy" ? (ethBal ? amountWei! > ethBal.value : false) : amountWei! > tokenBal);

  async function waitReceipt(hash: Hex) {
    if (!publicClient) throw new Error("No RPC client");
    const receipt = await publicClient.waitForTransactionReceipt({ hash, confirmations: 1 });
    if (receipt.status !== "success") throw new Error("Transaction reverted.");
    return receipt;
  }

  async function handleApproveErc20() {
    if (!address || !tokenAddress || !amountWei) return;
    setBusy("approve");
    const id = pushToast({ title: "Approving token (1/2)", detail: "Confirm in your wallet.", tone: "pending" });
    try {
      const hash = await sendTransactionAsync({
        to: tokenAddress,
        data: buildApprovePermit2Calldata(),
        chainId: TOKEN_CONFIG.chainId,
      });
      await waitReceipt(hash);
      dismissToast(id);
      pushToast({ title: "Token approved (1/2)", detail: "Next, enable selling on the router.", tone: "success", txHash: hash });
      await refetchErc20Allowance();
    } catch (err) {
      dismissToast(id);
      pushToast({
        title: "Approval failed",
        detail: err instanceof Error ? err.message.slice(0, 120) : "Transaction rejected.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function handleApprovePermit2() {
    if (!address || !tokenAddress || !amountWei) return;
    setBusy("approve");
    const id = pushToast({ title: "Enabling sell (2/2)", detail: "Confirm in your wallet.", tone: "pending" });
    try {
      const hash = await sendTransactionAsync({
        to: TOKEN_CONFIG.permit2,
        data: buildPermit2ApproveRouterCalldata(),
        chainId: TOKEN_CONFIG.chainId,
      });
      await waitReceipt(hash);
      dismissToast(id);
      pushToast({ title: "Sell enabled", detail: "You can now sell.", tone: "success", txHash: hash });
      await refetchPermit2Allowance();
    } catch (err) {
      dismissToast(id);
      pushToast({
        title: "Approval failed",
        detail: err instanceof Error ? err.message.slice(0, 120) : "Transaction rejected.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function handleSwap() {
    if (!address || !tokenAddress || !amountWei || !publicClient) return;
    setBusy("swap");
    const id = pushToast({
      title: side === "buy" ? "Buying" : "Selling",
      detail: "Confirm the swap in your wallet.",
      tone: "pending",
    });
    try {
      const freshQuote = (await quoteExactInputSingle(publicClient, side, amountWei)) ?? quote;
      if (freshQuote === null) throw new Error("No quote available for this amount.");
      const minOut = applySlippage(freshQuote, slippage * 100);

      let hash: Hex;
      if (side === "buy") {
        hash = await sendTransactionAsync({
          to: TOKEN_CONFIG.universalRouter,
          data: buildBuyCalldata({ amountIn: amountWei, amountOutMinimum: minOut }),
          value: amountWei,
          chainId: TOKEN_CONFIG.chainId,
        });
      } else {
        hash = await sendTransactionAsync({
          to: TOKEN_CONFIG.universalRouter,
          data: buildSellCalldata({ amountIn: amountWei, amountOutMinimum: minOut }),
          chainId: TOKEN_CONFIG.chainId,
        });
      }
      const receipt = await waitReceipt(hash);

      // Work out the amounts for the trade record.
      let ethAmount: string;
      let tokenAmount: string;
      if (side === "buy") {
        ethAmount = formatEther(amountWei);
        tokenAmount = formatUnits(freshQuote, TOKEN_CONFIG.decimals);
        // Prefer the actual tokens received (Transfer log to the user) when present.
        try {
          const transferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
          const userTopic = `0x${address.slice(2).toLowerCase().padStart(64, "0")}`;
          let received = 0n;
          for (const log of receipt.logs) {
            if (
              log.address.toLowerCase() === tokenAddress.toLowerCase() &&
              log.topics[0] === transferTopic &&
              log.topics[2]?.toLowerCase() === userTopic
            ) {
              received += BigInt(log.data);
            }
          }
          if (received > 0n) tokenAmount = formatUnits(received, TOKEN_CONFIG.decimals);
        } catch {
          // keep quote
        }
      } else {
        tokenAmount = formatUnits(amountWei, TOKEN_CONFIG.decimals);
        ethAmount = formatEther(freshQuote);
      }

      dismissToast(id);
      pushToast({
        title: side === "buy" ? "Buy confirmed" : "Sell confirmed",
        detail:
          side === "buy"
            ? `Swapped ${ethAmount} ETH for ${formatAmount(parseUnits(tokenAmount as `${number}`, TOKEN_CONFIG.decimals), TOKEN_CONFIG.decimals)} ${symbolLabel}.`
            : `Sold ${tokenAmount} ${symbolLabel} for about ${Number(ethAmount).toFixed(6)} ETH.`,
        tone: "success",
        txHash: hash,
      });

      void recordTokenTrade({
        tx_hash: hash,
        token_address: tokenAddress,
        side,
        eth_amount: ethAmount,
        token_amount: tokenAmount,
        trader: address,
      }).then(() => reloadTrades());

      setAmount("");
      refreshAll();
    } catch (err) {
      dismissToast(id);
      pushToast({
        title: "Swap failed",
        detail: err instanceof Error ? err.message.slice(0, 120) : "Transaction rejected.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  const balanceLabel = !address
    ? "--"
    : side === "buy"
      ? `Balance: ${ethBal ? Number(formatEther(ethBal.value)).toFixed(4) : "0.0000"} ETH`
      : live
        ? `Balance: ${formatAmount(tokenBal, TOKEN_CONFIG.decimals)} ${symbolLabel}`
        : "--";

  const estLabel = !live
    ? "--"
    : quoting
      ? "..."
      : quote !== null
        ? side === "buy"
          ? `${formatAmount(quote, TOKEN_CONFIG.decimals)} ${symbolLabel}`
          : `${formatAmount(quote, 18, 6)} ETH`
        : "--";

  const quickBtn =
    "border border-hairline py-1.5 font-mono text-[11px] text-ink transition-colors duration-150 hover:border-ink disabled:cursor-not-allowed disabled:text-muted disabled:hover:border-hairline";

  // Action button
  let action: ReactNode;
  if (!isConnected || !address) {
    action = (
      <button
        type="button"
        onClick={() => openConnectModal?.()}
        className="w-full border border-ink bg-ink py-3 text-sm font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink"
      >
        Connect wallet
      </button>
    );
  } else if (!live) {
    action = (
      <button
        type="button"
        disabled
        className="w-full cursor-not-allowed border border-ink bg-stone py-3 text-sm font-medium text-muted"
      >
        Token pending
      </button>
    );
  } else if (wrongNetwork) {
    action = (
      <button
        type="button"
        onClick={() => switchChain({ chainId: TOKEN_CONFIG.chainId })}
        disabled={switching}
        className="w-full border border-ink bg-ink py-3 text-sm font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink"
      >
        {switching ? "Switching..." : `Switch to ${CHAIN_NAME}`}
      </button>
    );
  } else if (needsErc20Approval) {
    action = (
      <button
        type="button"
        onClick={() => void handleApproveErc20()}
        disabled={busy !== null || insufficient}
        className="w-full border border-ink bg-ink py-3 text-sm font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy === "approve" ? "Approving..." : `Approve ${symbolLabel} (1/2)`}
      </button>
    );
  } else if (needsPermit2Approval) {
    action = (
      <button
        type="button"
        onClick={() => void handleApprovePermit2()}
        disabled={busy !== null || insufficient}
        className="w-full border border-ink bg-ink py-3 text-sm font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy === "approve" ? "Enabling..." : `Enable ${symbolLabel} sell (2/2)`}
      </button>
    );
  } else {
    action = (
      <button
        type="button"
        onClick={() => void handleSwap()}
        disabled={busy !== null || !amountWei || insufficient}
        className="w-full border border-ink bg-ink py-3 text-sm font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy === "swap"
          ? "Swapping..."
          : insufficient
            ? "Insufficient balance"
            : side === "buy"
              ? "Buy"
              : "Sell"}
      </button>
    );
  }

  const chartSrc = TOKEN_CONFIG.pairAddress
    ? `https://dexscreener.com/base/${TOKEN_CONFIG.pairAddress}?embed=1&theme=light&trades=0&info=0`
    : null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col px-4 py-5 sm:px-6 lg:py-6">
      {/* Header */}
      <section className="flex flex-wrap items-center gap-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden border border-ink bg-stone">
          {TOKEN_CONFIG.imageUrl ? (
            <img src={TOKEN_CONFIG.imageUrl} alt={`${TOKEN_CONFIG.name || "Token"} logo`} className="h-full w-full object-cover" />
          ) : (
            <span className="font-mono text-xs text-muted" aria-hidden="true">
              --
            </span>
          )}
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-ink">
              {TOKEN_CONFIG.name || "Token pending"}
            </h1>
            <span className="font-mono text-sm text-muted">
              {TOKEN_CONFIG.symbol ? TOKEN_TICKER : "--"}
            </span>
          </div>
          <div className="mt-2 inline-flex max-w-full flex-wrap items-stretch border border-ink bg-paper font-mono text-xs">
            <span className="min-w-0 break-all px-2.5 py-1 text-ink">CA: {tokenAddress ?? "--"}</span>
            <button
              type="button"
              onClick={() => void copyCa()}
              disabled={!tokenAddress}
              className="border-l border-ink px-2.5 py-1 text-ink hover:bg-ink hover:text-paper disabled:cursor-not-allowed disabled:text-muted disabled:hover:bg-paper"
            >
              {copied ? "Copied" : "Copy"}
            </button>
            {tokenAddress ? (
              <>
                <a
                  href={`${BASESCAN_URL}/token/${tokenAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="border-l border-ink px-2.5 py-1 text-ink hover:bg-ink hover:text-paper"
                >
                  Basescan
                </a>
                <a
                  href={`https://dexscreener.com/base/${TOKEN_CONFIG.pairAddress ?? tokenAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="border-l border-ink px-2.5 py-1 text-ink hover:bg-ink hover:text-paper"
                >
                  DexScreener
                </a>
              </>
            ) : (
              <>
                <span aria-disabled="true" className="cursor-not-allowed border-l border-ink px-2.5 py-1 text-muted">
                  Basescan
                </span>
                <span aria-disabled="true" className="cursor-not-allowed border-l border-ink px-2.5 py-1 text-muted">
                  DexScreener
                </span>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Chart + Swap */}
      <section className="mt-4 grid grid-cols-1 gap-4 lg:mt-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,66fr)_minmax(0,34fr)]">
        <div className="flex min-h-[320px] flex-col border border-ink bg-paper lg:min-h-[460px]">
          <div className="flex items-center justify-between border-b border-hairline px-3 py-2 font-mono text-[11px]">
            <div className="flex items-center gap-1">
              <span className="border border-ink bg-ink px-2 py-0.5 text-paper">Price</span>
              <span className="border border-hairline px-2 py-0.5 text-muted">Mcap</span>
              <span className="mx-1 text-hairline">|</span>
              <span className="border border-ink px-2 py-0.5 text-ink">USD</span>
              <span className="border border-hairline px-2 py-0.5 text-muted">ETH</span>
            </div>
            <div className="hidden items-center gap-2 text-muted sm:flex">
              {["15m", "1h", "4h", "1D"].map((t) => (
                <span key={t} className={t === "15m" ? "text-ink underline underline-offset-4" : ""}>
                  {t}
                </span>
              ))}
            </div>
          </div>
          <div className="relative min-h-[380px] flex-1 lg:min-h-[420px]">
            {chartSrc ? (
              <iframe
                title="Token price chart"
                src={chartSrc}
                className="absolute inset-0 h-full w-full"
                style={{ border: 0 }}
              />
            ) : (
              <div
                className="absolute inset-0 flex items-center justify-center"
                style={{
                  backgroundImage:
                    "linear-gradient(to right, #E5E5E5 1px, transparent 1px), linear-gradient(to bottom, #E5E5E5 1px, transparent 1px)",
                  backgroundSize: "12.5% 20%",
                }}
              >
                <span className="border border-hairline bg-paper px-3 py-1.5 font-mono text-xs text-muted">
                  Chart available once token CA is live.
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col border border-ink bg-paper p-4 lg:p-3">
          <div className="grid grid-cols-2 border border-ink">
            {(["buy", "sell"] as Side[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setSide(s);
                  setAmount("");
                }}
                className={`py-2 text-sm font-medium capitalize transition-colors duration-150 ${
                  side === s ? "bg-ink text-paper" : "bg-paper text-muted hover:text-ink"
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between font-mono text-[11px] lg:mt-2.5">
            <label htmlFor="swap-amount" className="text-ink">
              {side === "buy" ? "Amount (ETH)" : `Amount (${symbolLabel})`}
            </label>
            <span className="text-muted">{balanceLabel}</span>
          </div>
          <input
            id="swap-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(sanitizeDecimal(e.target.value))}
            placeholder="0.0"
            className="mt-1.5 w-full border border-ink bg-paper px-3 py-2.5 font-mono text-lg lg:py-2 text-ink placeholder:text-muted focus:outline-none"
          />

          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {side === "buy"
              ? ["0.01", "0.05", "0.1", "0.5"].map((v) => (
                  <button key={v} type="button" onClick={() => setQuickBuy(v)} className={quickBtn}>
                    {v}
                  </button>
                ))
              : [25, 50, 75, 100].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setQuickSell(p)}
                    disabled={!live || tokenBal === 0n}
                    className={quickBtn}
                  >
                    {p === 100 ? "MAX" : `${p}%`}
                  </button>
                ))}
          </div>

          <div className="mt-4 flex items-center justify-between lg:mt-2.5">
            <span className="font-mono text-[11px] text-ink">Slippage</span>
            <div className="flex border border-ink">
              {([1, 3, 5] as Slippage[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSlippage(s)}
                  className={`px-3 py-1 font-mono text-[11px] ${
                    slippage === s ? "bg-ink text-paper" : "bg-paper text-muted hover:text-ink"
                  }`}
                >
                  {s}%
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-hairline pt-3 font-mono text-[11px] lg:mt-2.5 lg:pt-2">
            <span className="text-muted">Est. output</span>
            <span className="text-ink">{estLabel}</span>
          </div>
          {live && amountWei !== null && quote !== null && (
            <div className="mt-1 flex items-center justify-between font-mono text-[11px]">
              <span className="text-muted">Min. received ({slippage}%)</span>
              <span className="text-ink">
                {side === "buy"
                  ? `${formatAmount(applySlippage(quote, slippage * 100), TOKEN_CONFIG.decimals)} ${symbolLabel}`
                  : `${formatAmount(applySlippage(quote, slippage * 100), 18, 6)} ETH`}
              </span>
            </div>
          )}

          <div className="mt-4 lg:mt-auto lg:pt-2.5">{action}</div>
        </div>
      </section>

      {/* Stats */}
      <section className="mt-4 grid shrink-0 grid-cols-2 border border-ink bg-paper sm:grid-cols-4 lg:mt-3">
        {[
          { label: "Price", value: stats.price },
          { label: "Market cap", value: stats.mcap },
          { label: "Volume 24h", value: stats.volume },
          { label: "24h change", value: stats.change },
        ].map((s, i) => (
          <div
            key={s.label}
            className={`px-4 py-3 ${i > 0 ? "sm:border-l sm:border-hairline" : ""} ${
              i % 2 === 1 ? "border-l border-hairline sm:border-l" : ""
            } ${i >= 2 ? "border-t border-hairline sm:border-t-0" : ""}`}
          >
            <div className="text-xs text-muted">{s.label}</div>
            <div className="mt-1 font-mono text-lg font-semibold text-ink">{s.value}</div>
          </div>
        ))}
      </section>

      {/* Trades */}
      <section className="mt-4 flex flex-col border border-ink bg-paper lg:mt-3">
        <h2 className="border-b border-hairline px-4 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-ink">
          Trades
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead className="sticky top-0 bg-paper text-muted">
              <tr className="border-b border-hairline">
                {["Type", "ETH", "Tokens", "Trader", "Time", "Tx"].map((h) => (
                  <th key={h} className="px-4 py-2 font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trades.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-5 text-center text-muted">
                    {tradesLoading ? "Loading trades..." : "No trades yet."}
                  </td>
                </tr>
              ) : (
                trades.map((t) => (
                  <tr key={t.id} className="border-b border-hairline">
                    <td className="px-4 py-2">
                      <span
                        className={`border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          t.side === "buy" ? "border-ink bg-ink text-paper" : "border-ink text-ink"
                        }`}
                      >
                        {t.side}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-ink">{Number(t.eth_amount).toFixed(6).replace(/\.?0+$/, "")}</td>
                    <td className="px-4 py-2 text-ink">
                      {Number(t.token_amount).toLocaleString("en-US", { maximumFractionDigits: 4 })}
                    </td>
                    <td className="px-4 py-2 text-ink">
                      <a
                        href={`${BASESCAN_URL}/address/${t.trader}`}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:underline"
                      >
                        {formatTypistLabel(t.trader, profiles[t.trader.toLowerCase()])}
                      </a>
                    </td>
                    <td className="px-4 py-2 text-muted">{formatUtc(t.created_at)}</td>
                    <td className="px-4 py-2">
                      <a
                        href={`${BASESCAN_URL}/tx/${t.tx_hash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-muted underline hover:text-ink"
                      >
                        {shortenAddress(t.tx_hash)}
                      </a>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default TokenPage;
