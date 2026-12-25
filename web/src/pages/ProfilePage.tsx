import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { formatEther } from "viem";
import {
  useAccount,
  useDisconnect,
  useReadContract,
  useReadContracts,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import {
  BASESCAN_URL,
  CHAIN_ID,
  CHAIN_NAME,
  CONTRACTS,
  CONTRACTS_DEPLOYED,
} from "../config";
import { TYPTO_ISSUES_ABI, TYPTO_KEYCAP_ABI } from "../lib/abis";
import { BUILDER_DATA_SUFFIX } from "../lib/builderCode";
import { useToast } from "../context/ToastContext";
import { getActiveDayId } from "../lib/sheet";
import { useTyptoStore } from "../context/TyptoStore";
import { TxReviewModal } from "../components/TxReviewModal";
import { ProfileTokenPanel } from "../components/ProfileTokenPanel";

export function ProfilePage() {
  const { address, isConnected, chainId } = useAccount();
  const { disconnect } = useDisconnect();
  const { openConnectModal } = useConnectModal();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { pushToast, dismissToast } = useToast();
  const {
    profiles,
    saveUsername,
    activities,
    addActivity,
    preferences,
    updatePreferences,
  } = useTyptoStore();

  const [usernameInput, setUsernameInput] = useState("");
  const [savingUsername, setSavingUsername] = useState(false);
  const [claimReviewOpen, setClaimReviewOpen] = useState(false);
  const [claiming, setClaiming] = useState(false);

  const wrongNetwork = isConnected && chainId !== undefined && chainId !== CHAIN_ID;
  const currentProfile = address ? profiles[address.toLowerCase()] : undefined;

  useEffect(() => {
    setUsernameInput(currentProfile?.username ?? "");
  }, [currentProfile?.username, address]);

  const {
    data: ownedKeycaps,
    isLoading: loadingKeycaps,
    isError: keycapsError,
    refetch: refetchKeycaps,
  } = useReadContract({
    address: CONTRACTS.keycap || undefined,
    abi: TYPTO_KEYCAP_ABI,
    functionName: "tokensOfOwner",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(CONTRACTS_DEPLOYED && address) },
  });

  const { data: onChainDayId } = useReadContract({
    address: CONTRACTS.issues || undefined,
    abi: TYPTO_ISSUES_ABI,
    functionName: "currentDayId",
    query: { enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.issues) },
  });

  const allClaimDays = useMemo(() => {
    const maxDay = Math.max(Number(onChainDayId ?? 0n), getActiveDayId(), 1);
    const days: number[] = [];
    for (let d = 1; d <= maxDay; d++) days.push(d);
    return days;
  }, [onChainDayId]);

  const { data: claimableResults, refetch: refetchClaimable } = useReadContracts({
    contracts: allClaimDays.map((dayId) => ({
      address: CONTRACTS.issues || undefined,
      abi: TYPTO_ISSUES_ABI,
      functionName: "claimableEarnings" as const,
      args: [BigInt(dayId), address ?? "0x0000000000000000000000000000000000000000"] as const,
      chainId: CHAIN_ID,
    })),
    query: {
      enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.issues && address && allClaimDays.length > 0),
    },
  });

  const lockedIssueDays = useMemo(() => {
    const active = getActiveDayId();
    const days: number[] = [];
    for (let d = active - 1; d >= 1; d--) days.push(d);
    return days;
  }, []);

  const { data: issueBalanceResults } = useReadContracts({
    contracts: lockedIssueDays.map((dayId) => ({
      address: CONTRACTS.issues || undefined,
      abi: TYPTO_ISSUES_ABI,
      functionName: "balanceOf" as const,
      args: [address ?? "0x0000000000000000000000000000000000000000", BigInt(dayId)] as const,
      chainId: CHAIN_ID,
    })),
    query: {
      enabled: Boolean(CONTRACTS_DEPLOYED && CONTRACTS.issues && address && lockedIssueDays.length > 0),
    },
  });

  const ownedIssues = lockedIssueDays
    .map((dayId, idx) => {
      const r = issueBalanceResults?.[idx];
      return { dayId, balance: r && r.status === "success" ? Number(r.result ?? 0n) : 0 };
    })
    .filter((x) => x.balance > 0);

  const claimableDayIds = allClaimDays
    .map((dayId, idx) => {
      const r = claimableResults?.[idx];
      const val = r && r.status === "success" ? (r.result as bigint) : 0n;
      return { dayId: BigInt(dayId), val };
    })
    .filter((x) => x.val > 0n);
  const claimableWei = claimableDayIds.reduce((acc, x) => acc + x.val, 0n);
  const claimableEth = Number(formatEther(claimableWei)).toFixed(4);
  const hasClaimable = claimableWei > 0n;

  async function handleCopyAddress() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      pushToast({
        title: "Address copied",
        detail: address,
        tone: "info",
      });
    } catch {
      pushToast({
        title: "Copy failed",
        detail: "Select and copy the address manually.",
        tone: "error",
      });
    }
  }

  async function handleSaveUsername(e: React.FormEvent) {
    e.preventDefault();
    if (!address) return;
    setSavingUsername(true);
    const result = await saveUsername(address, usernameInput);
    setSavingUsername(false);
    if (result.ok) {
      pushToast({
        title: "Display username saved",
        detail: usernameInput.trim()
          ? `Shown as ${usernameInput.trim().toLowerCase()} on Issues and Margin.`
          : "Cleared custom username. Wallet address will be shown.",
        tone: "success",
      });
    } else {
      pushToast({
        title: "Username not saved",
        detail: result.error || "Please try another username.",
        tone: "error",
      });
    }
  }

  async function handleConfirmClaim() {
    if (!address || !CONTRACTS_DEPLOYED || !CONTRACTS.issues) return;
    setClaiming(true);
    const pendingId = pushToast({
      title: "Claiming Typist earnings",
      detail: "Confirm the transaction in your wallet.",
      tone: "pending",
    });

    try {
      const txHash = await writeContractAsync({
        address: CONTRACTS.issues,
        abi: TYPTO_ISSUES_ABI,
        functionName: "claimEarnings",
        args: [claimableDayIds.map((x) => x.dayId)],
        dataSuffix: BUILDER_DATA_SUFFIX,
      });
      dismissToast(pendingId);
      pushToast({
        title: "Earnings claimed",
        detail: `Claimed ${claimableEth} ETH from the Typist earnings pool.`,
        tone: "success",
        txHash,
      });
      addActivity({
        kind: "Claim",
        summary: `Claimed ${claimableEth} ETH Typist earnings`,
        txHash,
      });
      setClaimReviewOpen(false);
      void refetchClaimable();
    } catch (err) {
      dismissToast(pendingId);
      pushToast({
        title: "Claim failed",
        detail: err instanceof Error ? err.message.slice(0, 120) : "Transaction rejected.",
        tone: "error",
      });
    } finally {
      setClaiming(false);
    }
  }

  function handleDisconnect() {
    disconnect();
    pushToast({
      title: "Wallet disconnected",
      detail: "Your session has been cleared.",
      tone: "info",
    });
  }

  // State 1: Disconnected
  if (!isConnected || !address) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <div className="flex flex-col items-center border border-ink bg-paper p-10 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Connect wallet to view your profile
          </h1>
          <button
            type="button"
            onClick={() => openConnectModal?.()}
            className="mt-6 border border-ink bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink"
          >
            Connect wallet
          </button>
        </div>
      </div>
    );
  }

  const keycapList = ownedKeycaps ? Array.from(ownedKeycaps).map((id) => Number(id)) : [];
  const stampedCount = activities.filter((a) => a.kind === "Stamp").length;
  const issuesJoined = new Set(
    activities.filter((a) => a.kind === "Stamp").map((a) => a.summary)
  ).size;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      {/* Header & Address */}
      <section className="border-b border-ink pb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-ink">Typist Profile</h1>
            <p className="mt-2 break-all font-mono text-xs text-ink">{address}</p>
            {currentProfile?.basename && (
              <p className="mt-1 font-mono text-xs text-ink">
                <span className="text-muted">Basename: </span>
                {currentProfile.basename}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyAddress()}
              className="border border-ink px-3 py-1.5 font-mono text-xs text-ink hover:bg-ink hover:text-paper"
            >
              Copy
            </button>
            <a
              href={`${BASESCAN_URL}/address/${address}`}
              target="_blank"
              rel="noreferrer"
              className="border border-ink px-3 py-1.5 font-mono text-xs text-ink hover:bg-ink hover:text-paper"
            >
              View on Basescan
            </a>
            <button
              type="button"
              onClick={handleDisconnect}
              className="border border-hairline px-3 py-1.5 font-mono text-xs text-muted hover:border-ink hover:text-ink"
            >
              Disconnect
            </button>
          </div>
        </div>

        {wrongNetwork && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border border-ink bg-stone px-4 py-2.5 text-xs text-ink">
            <span>Switch to {CHAIN_NAME} to claim earnings or read live balances.</span>
            <button
              type="button"
              onClick={() => switchChain({ chainId: CHAIN_ID })}
              disabled={switching}
              className="border border-ink bg-ink px-3 py-1 font-mono text-xs text-paper"
            >
              {switching ? "Switching..." : `Switch to ${CHAIN_NAME}`}
            </button>
          </div>
        )}
      </section>

      {/* Summary Stats & Claimable Earnings */}
      <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-4 lg:mt-4">
        <div className="border border-ink p-4">
          <div className="font-mono text-xs text-muted">Owned Keycaps</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-ink">
            {loadingKeycaps ? "..." : keycapList.length}
          </div>
          <div className="mt-1 font-mono text-[11px] text-muted">
            {CONTRACTS_DEPLOYED && keycapList.length >= 1 ? (
              <>Daily quota {keycapList.length * 5} glyphs</>
            ) : (
              <>
                Daily quota 0 / 0{" "}
                <Link to="/keycap" className="underline underline-offset-2 hover:text-ink">
                  (No Keycap)
                </Link>
              </>
            )}
          </div>
        </div>
        <div className="border border-ink p-4">
          <div className="font-mono text-xs text-muted">Glyphs Stamped</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-ink">{stampedCount}</div>
        </div>
        <div className="border border-ink p-4">
          <div className="font-mono text-xs text-muted">Issues Joined</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-ink">{issuesJoined}</div>
        </div>
        <div className="flex flex-col justify-between border border-ink bg-stone p-4">
          <div>
            <div className="font-mono text-xs text-muted">Claimable (90% Pool)</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-ink">
              {claimableEth} ETH
            </div>
          </div>
          {hasClaimable &&
            (wrongNetwork ? (
              <button
                type="button"
                onClick={() => switchChain({ chainId: CHAIN_ID })}
                disabled={switching}
                className="mt-3 w-full border border-ink bg-ink py-2 font-mono text-xs text-paper"
              >
                {switching ? "Switching..." : `Switch to ${CHAIN_NAME}`}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setClaimReviewOpen(true)}
                className="mt-3 w-full border border-ink bg-ink py-2 font-mono text-xs text-paper transition-colors duration-150 hover:bg-paper hover:text-ink"
              >
                Claim Earnings
              </button>
            ))}
        </div>
      </section>

      {/* Owned Keycaps & Display Username */}
      <section className="mt-8 grid grid-cols-1 gap-6 lg:mt-4 lg:grid-cols-12">
        <div className="border border-ink p-5 lg:col-span-6">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
            Owned Keycaps
          </h2>

          {loadingKeycaps ? (
            <div className="mt-4 space-y-2">
              <div className="typto-shimmer h-10 w-full" />
              <div className="typto-shimmer h-10 w-full" />
            </div>
          ) : keycapsError ? (
            <div className="mt-4 border border-ink p-3 text-xs text-ink">
              <p>Could not load Keycaps from Base RPC.</p>
              <button
                type="button"
                onClick={() => void refetchKeycaps()}
                className="mt-2 border border-ink px-3 py-1 font-mono text-xs hover:bg-ink hover:text-paper"
              >
                Retry
              </button>
            </div>
          ) : keycapList.length === 0 ? (
            <div className="mt-4 text-xs text-muted">
              <p>0 Keycaps</p>
              <Link
                to="/keycap"
                className="mt-2 inline-block border border-ink px-3 py-1.5 font-mono text-xs text-ink hover:bg-ink hover:text-paper"
              >
                Mint Keycap
              </Link>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-hairline border-t border-hairline">
              {keycapList.map((id) => (
                <li key={id} className="flex items-center justify-between py-2.5 font-mono text-xs">
                  <span className="font-semibold text-ink">Keycap #{id}</span>
                  <span className="text-muted">5 glyphs / day</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Display Username & Preferences */}
        <div className="border border-ink p-5 lg:col-span-6">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
            Typist Identity & Preferences
          </h2>

{keycapList.length >= 1 ? (
          <form onSubmit={handleSaveUsername} className="mt-4">
            <label htmlFor="typist-username" className="block text-xs text-muted">
              Display username (shown on Issues contributor lists and Margin chat)
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="typist-username"
                type="text"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="e.g. typist01 or name.base.eth"
                maxLength={24}
                className="min-w-0 flex-1 border border-hairline bg-paper px-3 py-2 font-mono text-xs text-ink focus:border-ink focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingUsername}
                className="border border-ink bg-ink px-4 py-2 font-mono text-xs text-paper hover:bg-paper hover:text-ink disabled:opacity-50"
              >
                {savingUsername ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
          ) : (
            <p className="mt-4 text-xs text-muted">
              Hold a Keycap to set a Typist display username.
            </p>
          )}

          <div className="mt-5 space-y-2.5 border-t border-hairline pt-4 text-xs">
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-ink">Show A1-Y25 grid coordinates on Sheet</span>
              <input
                type="checkbox"
                checked={preferences.showCoordinates}
                onChange={(e) => updatePreferences({ showCoordinates: e.target.checked })}
                className="h-4 w-4 accent-ink"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-ink">Compact Margin chat spacing</span>
              <input
                type="checkbox"
                checked={preferences.compactMargin}
                onChange={(e) => updatePreferences({ compactMargin: e.target.checked })}
                className="h-4 w-4 accent-ink"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Owned Issues */}
      <section className="mt-8 border border-ink p-5 lg:mt-4 lg:p-4">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
          Collected Issues
        </h2>
        {ownedIssues.length === 0 ? (
          <p className="mt-3 text-xs text-muted">
            No Issues collected yet.{" "}
            <Link to="/issues" className="text-ink underline underline-offset-2">
              Browse Issues
            </Link>
          </p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {ownedIssues.map((o) => (
              <li key={o.dayId} className="border border-ink px-3 py-1.5 font-mono text-xs text-ink">
                Issue #{o.dayId} x{o.balance}
              </li>
            ))}
          </ul>
        )}
      </section>

      <ProfileTokenPanel />

      {/* Recent Activity */}
      <section className="mt-8 border border-ink p-5 lg:mt-4 lg:p-4">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
          Recent Activity
        </h2>

        {activities.length === 0 ? (
          <p className="mt-3 text-xs text-muted">
            No transactions recorded yet. Stamp glyphs on{" "}
            <Link to="/sheet" className="text-ink underline underline-offset-2">
              Today's Sheet
            </Link>{" "}
            to begin.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-hairline border-t border-hairline">
            {activities.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="border border-ink px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase">
                    {item.kind}
                  </span>
                  <span className="text-ink">{item.summary}</span>
                </div>
                {item.txHash && (
                  <a
                    href={`${BASESCAN_URL}/tx/${item.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[11px] text-muted underline hover:text-ink"
                  >
                    Basescan
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <TxReviewModal
        open={claimReviewOpen}
        title="Claim Typist Earnings"
        confirmLabel="Confirm in wallet"
        submitting={claiming}
        onClose={() => setClaimReviewOpen(false)}
        onConfirm={() => void handleConfirmClaim()}
        rows={[
          { label: "Payout", value: `${claimableEth} ETH` },
          { label: "Source", value: "Isolated 90% Typist pool" },
          { label: "Recipient", value: address },
        ]}
      />
    </div>
  );
}
