import { Link } from "react-router-dom";
import { useAccount, useReadContract } from "wagmi";
import { BASESCAN_URL } from "../config";
import { TOKEN_CONFIG, TOKEN_LIVE, TOKEN_TICKER } from "../config/token";
import { ERC20_ABI, formatAmount } from "../lib/tokenSwap";
import { formatUtc, useTokenTrades } from "../lib/tokenTrades";

/** Compact $Typto token summary for /profile: balance + the wallet's own recent swaps. */
export function ProfileTokenPanel() {
  const { address } = useAccount();
  const live = TOKEN_LIVE && TOKEN_CONFIG.address !== null;

  const { data: balRaw } = useReadContract({
    address: TOKEN_CONFIG.address ?? undefined,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: TOKEN_CONFIG.chainId,
    query: { enabled: Boolean(live && address), refetchInterval: 20_000 },
  });

  const { trades } = useTokenTrades({ trader: address ?? null, limit: 10, enabled: Boolean(address) });

  const balanceLabel =
    live && balRaw !== undefined ? `${formatAmount(balRaw as bigint, TOKEN_CONFIG.decimals)} ${TOKEN_TICKER}` : "--";

  return (
    <section className="mt-6 border border-ink px-4 py-3 lg:mt-4 lg:py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">Token</h2>
          <span className="font-mono text-xs text-muted">{TOKEN_TICKER} balance</span>
          <span className="font-mono text-lg font-semibold text-ink">{balanceLabel}</span>
          {!live && <span className="font-mono text-[11px] text-muted">Token pending</span>}
        </div>
        {trades.length === 0 && (
          <p className="font-mono text-xs text-muted lg:ml-auto">No token trades yet.</p>
        )}
        <Link
          to="/token"
          className="border border-ink px-3 py-1.5 font-mono text-xs text-ink hover:bg-ink hover:text-paper"
        >
          Trade on {TOKEN_TICKER}
        </Link>
      </div>

      {trades.length > 0 && (
        <div className="mt-2 border-t border-hairline pt-2">
          <ul className="max-h-20 divide-y divide-hairline overflow-y-auto">
            {trades.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 font-mono text-xs">
                <div className="flex items-center gap-3">
                  <span
                    className={`border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      t.side === "buy" ? "border-ink bg-ink text-paper" : "border-ink text-ink"
                    }`}
                  >
                    {t.side}
                  </span>
                  <span className="text-ink">
                    {Number(t.eth_amount).toFixed(6).replace(/\.?0+$/, "")} ETH /{" "}
                    {Number(t.token_amount).toLocaleString("en-US", { maximumFractionDigits: 4 })} {TOKEN_TICKER}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-muted">
                  <span>{formatUtc(t.created_at)}</span>
                  <a
                    href={`${BASESCAN_URL}/tx/${t.tx_hash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline hover:text-ink"
                  >
                    Basescan
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
