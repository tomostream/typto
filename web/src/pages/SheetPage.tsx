import { trackEvent } from "../lib/analytics";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAccount, useReadContract, useReadContracts, useSwitchChain, useWriteContract } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import {
  CHAIN_ID,
  CHAIN_NAME,
  CONTRACTS,
  CONTRACTS_DEPLOYED,
  MAX_GLYPHS_PER_DAY,
} from "../config";
import { TYPTO_ISSUES_ABI, TYPTO_KEYCAP_ABI } from "../lib/abis";
import { BUILDER_DATA_SUFFIX } from "../lib/builderCode";
import {
  COL_LETTERS,
  GRID_DIM,
  coordToIndex,
  extractCoordsFromText,
  formatTypistLabel,
  getActiveDayId,
  getSheetCountdown,
  indexToCoord,
  containsLink,
  isAllowedGlyph,
} from "../lib/sheet";
import { useToast } from "../context/ToastContext";
import { useTyptoStore } from "../context/TyptoStore";
import { TxReviewModal } from "../components/TxReviewModal";
import { formatUtcStamp, useSheetAttribution, useSheetPresence } from "../lib/attribution";

const GUEST_ID_KEY = "typto_guest_id";
const GUEST_ID_PATTERN = /^guest-[a-z0-9]{4}$/;

// Persistent per-browser guest name for visitors posting in Margin without a wallet.
function getOrCreateGuestId(): string {
  try {
    const stored = window.localStorage.getItem(GUEST_ID_KEY);
    if (stored && GUEST_ID_PATTERN.test(stored)) return stored;
  } catch {
    // localStorage unavailable; fall through to a fresh id
  }
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(4);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 4; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let suffix = "";
  for (let i = 0; i < 4; i++) suffix += alphabet[bytes[i] % alphabet.length];
  const id = `guest-${suffix}`;
  try {
    window.localStorage.setItem(GUEST_ID_KEY, id);
  } catch {
    // ignore
  }
  return id;
}

export function SheetPage() {
  const { address, isConnected, chainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const { pushToast, dismissToast } = useToast();
  const {
    marginMessages,
    marginLoading,
    marginError,
    reloadMargin,
    sendMarginMessage,
    profiles,
    requestBasenames,
    addActivity,
    preferences,
  } = useTyptoStore();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [committedCells, setCommittedCells] = useState<Record<number, string>>({});
  const [stagedCells, setStagedCells] = useState<Record<number, string>>({});
  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [highlightedCell, setHighlightedCell] = useState<number | null>(null);
  const [hoveredCell, setHoveredCell] = useState<number | null>(null);
  const [sheetRefresh, setSheetRefresh] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [chatInput, setChatInput] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [marginNotice, setMarginNotice] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  // Hidden capture input that opens the mobile virtual keyboard for the selected cell
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const mobileComposingRef = useRef(false);
  const [guestId] = useState<string>(() => getOrCreateGuestId());

  // Tick UTC countdown every second (only rendered on this Sheet page)
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const countdown = useMemo(() => getSheetCountdown(nowMs), [nowMs]);
  const activeDayId = useMemo(() => getActiveDayId(nowMs), [nowMs]);
  const wrongNetwork = isConnected && chainId !== undefined && chainId !== CHAIN_ID;
  const filledCellList = useMemo(
    () => Object.keys(committedCells).map(Number).sort((a, b) => a - b),
    [committedCells]
  );
  const attribution = useSheetAttribution(activeDayId, filledCellList, sheetRefresh);
  const focusIdx = hoveredCell ?? selectedCell;
  useEffect(() => {
    requestBasenames(Object.values(attribution).map((a) => a.author));
  }, [attribution, requestBasenames]);

  const presence = useSheetPresence(
    focusIdx !== null ? { row: Math.floor(focusIdx / GRID_DIM), col: focusIdx % GRID_DIM } : null,
    profiles
  );

  // Read owned Keycaps when contracts are deployed
  const { data: ownedKeycapIds } = useReadContract({
    address: CONTRACTS.keycap || undefined,
    abi: TYPTO_KEYCAP_ABI,
    functionName: "tokensOfOwner",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(CONTRACTS_DEPLOYED && address) },
  });

  const primaryKeycapId = ownedKeycapIds && ownedKeycapIds.length > 0 ? ownedKeycapIds[0] : undefined;

  const ownedKeycapList = useMemo(
    () => (ownedKeycapIds ? Array.from(ownedKeycapIds) : []),
    [ownedKeycapIds]
  );

  // Glyphs already stamped today, summed across every Keycap this wallet owns.
  const { data: usedByKeycapResults } = useReadContracts({
    contracts: ownedKeycapList.map((id) => ({
      address: CONTRACTS.issues || undefined,
      abi: TYPTO_ISSUES_ABI,
      functionName: "glyphsUsedByKeycap" as const,
      args: [BigInt(activeDayId), id] as const,
      chainId: CHAIN_ID,
    })),
    query: {
      enabled: Boolean(
        CONTRACTS_DEPLOYED && CONTRACTS.issues && ownedKeycapList.length > 0 && activeDayId > 0
      ),
    },
  });

  const { data: onChainSheetHex, refetch: refetchSheet } = useReadContract({
    address: CONTRACTS.issues || undefined,
    abi: TYPTO_ISSUES_ABI,
    functionName: "getSheet",
    args: activeDayId > 0 ? [BigInt(activeDayId)] : undefined,
    query: { enabled: Boolean(CONTRACTS_DEPLOYED && activeDayId > 0) },
  });

  // Decode on-chain 625-byte sheet state into committedCells
  useEffect(() => {
    if (!onChainSheetHex || typeof onChainSheetHex !== "string") return;
    const hex = onChainSheetHex.startsWith("0x") ? onChainSheetHex.slice(2) : onChainSheetHex;
    const parsed: Record<number, string> = {};
    for (let i = 0; i < 625; i++) {
      const byteHex = hex.slice(i * 2, i * 2 + 2);
      if (!byteHex) break;
      const code = parseInt(byteHex, 16);
      if (code >= 0x21 && code <= 0x7e) {
        parsed[i] = String.fromCharCode(code);
      }
    }
    setCommittedCells(parsed);
  }, [onChainSheetHex]);

  const ownedKeycapCount = isConnected && CONTRACTS_DEPLOYED ? ownedKeycapList.length : 0;
  const hasRealKeycaps = Boolean(isConnected && ownedKeycapCount >= 1);
  const dailyQuotaTotal = hasRealKeycaps ? ownedKeycapCount * MAX_GLYPHS_PER_DAY : 0;
  const usedToday = (usedByKeycapResults ?? []).reduce(
    (sum, r) => sum + (r.status === "success" ? Number(r.result ?? 0) : 0),
    0
  );
  const stagedEntries = Object.entries(stagedCells).map(([k, v]) => ({
    index: Number(k),
    glyph: v,
  }));
  const remainingQuota = Math.max(0, dailyQuotaTotal - usedToday - stagedEntries.length);
  const hasZeroKeycaps = Boolean(
    isConnected && CONTRACTS_DEPLOYED && ownedKeycapIds !== undefined && ownedKeycapIds.length === 0
  );

  // Keyboard input for selected cell
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (selectedCell === null) return;
      if (!hasRealKeycaps) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

      if (e.key === "Escape") {
        setSelectedCell(null);
        return;
      }
      if (e.key === "Backspace" || e.key === "Delete") {
        setStagedCells((prev) => {
          if (!(selectedCell in prev)) return prev;
          const next = { ...prev };
          delete next[selectedCell];
          return next;
        });
        return;
      }
      if (e.key.length === 1 && isAllowedGlyph(e.key)) {
        if (countdown.isPreLaunch) return;
        if (committedCells[selectedCell]) return;
        setStagedCells((prev) => {
          const alreadyStaged = selectedCell in prev;
          if (!alreadyStaged && Object.keys(prev).length + usedToday >= dailyQuotaTotal) {
            return prev;
          }
          return { ...prev, [selectedCell]: e.key };
        });
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedCell, hasRealKeycaps, countdown.isPreLaunch, committedCells, usedToday, dailyQuotaTotal]);

  // Stage a glyph typed on a mobile virtual keyboard, mirroring desktop typing above
  function stageGlyphFromMobileInput(idx: number, raw: string) {
    if (countdown.isPreLaunch) return;
    if (committedCells[idx]) return;
    let glyph = "";
    for (let i = raw.length - 1; i >= 0; i--) {
      if (isAllowedGlyph(raw[i])) {
        glyph = raw[i];
        break;
      }
    }
    if (!glyph) return;
    setStagedCells((prev) => {
      const alreadyStaged = idx in prev;
      if (!alreadyStaged && Object.keys(prev).length + usedToday >= dailyQuotaTotal) {
        return prev;
      }
      return { ...prev, [idx]: glyph };
    });
  }

  function canTypeInCell(idx: number) {
    return Boolean(hasRealKeycaps && !wrongNetwork && !countdown.isPreLaunch && !committedCells[idx]);
  }

  function handleCoordinateJump(coord: string) {
    const idx = coordToIndex(coord);
    if (idx === null) return;
    setHighlightedCell(idx);
    setSelectedCell(idx);
    window.setTimeout(() => {
      setHighlightedCell((curr) => (curr === idx ? null : curr));
    }, 2400);
  }

  function handleOpenStampReview() {
    trackEvent("stamp_submit", { glyphs: stagedEntries.length });
    if (countdown.isPreLaunch) {
      pushToast({
        title: "Sheet not open yet",
        detail: "Stamping unlocks at 2026-12-24 12:00 UTC.",
        tone: "info",
      });
      return;
    }
    if (!isConnected) {
      openConnectModal?.();
      return;
    }
    if (!hasRealKeycaps) {
      pushToast({
        title: "Keycap required",
        detail: "Mint a Keycap before stamping glyphs on the Sheet.",
        tone: "error",
      });
      return;
    }
    if (stagedEntries.length === 0) return;
    setReviewOpen(true);
  }

  async function handleConfirmStamp() {
    if (!isConnected || !address) return;
    setSubmitting(true);
    const pendingId = pushToast({
      title: "Stamping glyphs",
      detail: "Confirm the transaction in your wallet.",
      tone: "pending",
    });

    try {
      if (CONTRACTS_DEPLOYED && CONTRACTS.issues && primaryKeycapId !== undefined) {
        const cellIndices = stagedEntries.map((item) => item.index);
        const chars = stagedEntries.map((item) => item.glyph.charCodeAt(0));
        const txHash = await writeContractAsync({
          address: CONTRACTS.issues,
          abi: TYPTO_ISSUES_ABI,
          functionName: "stamp",
          args: [BigInt(activeDayId), primaryKeycapId, cellIndices, chars],
          dataSuffix: BUILDER_DATA_SUFFIX,
        });
        dismissToast(pendingId);
        pushToast({
          title: "Stamp committed",
          detail: `Stamped ${stagedEntries.length} permanent glyph(s) on Sheet #${activeDayId}.`,
          tone: "success",
          txHash,
        });
        addActivity({
          kind: "Stamp",
          summary: `Stamped ${stagedEntries.length} glyph(s) on Sheet #${activeDayId}`,
          txHash,
        });
        setStagedCells({});
        setReviewOpen(false);
        void refetchSheet();
        setSheetRefresh((k) => k + 1);
      } else {
        dismissToast(pendingId);
        pushToast({
          title: "Contracts pending deployment",
          detail: "Smart contracts are being finalized for Base mainnet launch.",
          tone: "info",
        });
        setReviewOpen(false);
      }
    } catch (err) {
      dismissToast(pendingId);
      pushToast({
        title: "Stamp failed",
        detail: err instanceof Error ? err.message.slice(0, 120) : "Transaction rejected.",
        tone: "error",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendMargin(e: React.FormEvent) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    if (containsLink(chatInput)) {
      setMarginNotice("Links are not allowed in Margin.");
      return;
    }
    setMarginNotice(null);
    // Margin is open to everyone: connected wallets (with or without a Keycap)
    // post under their wallet, disconnected visitors post as their guest id.
    const author = isConnected && address ? address : guestId;
    setSendingChat(true);
    try {
      await sendMarginMessage(author, chatInput);
      setChatInput("");
      window.setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 60);
    } catch (err) {
      pushToast({
        title: "Message not sent",
        detail: err instanceof Error ? err.message : "Unable to post to Margin.",
        tone: "error",
      });
    } finally {
      setSendingChat(false);
    }
  }

  function renderMessageWithCoords(body: string) {
    const parts = body.split(/(\b[A-Ya-y](?:1\d|2[0-5]|[1-9])\b)/g);
    const validSet = new Set(extractCoordsFromText(body));
    return parts.map((part, idx) => {
      const upper = part.toUpperCase();
      if (validSet.has(upper)) {
        return (
          <button
            key={idx}
            type="button"
            onClick={() => handleCoordinateJump(upper)}
            className="mx-0.5 inline border border-ink px-1 font-mono text-[11px] font-semibold text-ink hover:bg-ink hover:text-paper"
          >
            {upper}
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  }

  const totalFilled = Object.keys(committedCells).length;

  // Role-gated action bar: below the grid on mobile, pinned at the bottom of the right panel on desktop
  const actionBar = (
            !isConnected ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border border-hairline bg-paper px-4 py-3">
                <span className="font-mono text-xs text-muted">
                  The Sheet is read-only for visitors.
                  {selectedCell !== null ? ` Selected cell ${indexToCoord(selectedCell)}.` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => openConnectModal?.()}
                  className="border border-ink bg-ink px-4 py-1.5 font-mono text-xs font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink"
                >
                  Connect wallet to participate
                </button>
              </div>
            ) : !hasRealKeycaps ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border border-ink bg-paper px-4 py-3">
                <span className="font-mono text-xs text-ink">Keycap required to type on the Sheet</span>
                <Link
                  to="/keycap"
                  className="border border-ink bg-ink px-4 py-1.5 font-mono text-xs font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink"
                >
                  Get a Keycap
                </Link>
              </div>
            ) : wrongNetwork ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border border-ink bg-paper px-4 py-3">
                <span className="font-mono text-xs text-ink">Switch to {CHAIN_NAME} to stamp glyphs.</span>
                <button
                  type="button"
                  onClick={() => switchChain({ chainId: CHAIN_ID })}
                  disabled={switching}
                  className="border border-ink bg-ink px-4 py-1.5 font-mono text-xs font-medium text-paper"
                >
                  {switching ? "Switching..." : `Switch to ${CHAIN_NAME}`}
                </button>
              </div>
            ) : countdown.isPreLaunch ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border border-hairline bg-paper px-4 py-3">
                <span className="font-mono text-xs text-muted">
                  {selectedCell !== null ? `Cell ${indexToCoord(selectedCell)}` : "Stamping is locked until launch."}
                </span>
                <span className="border border-ink px-4 py-1.5 font-mono text-xs font-medium text-ink">
                  Sheet #1 opens Dec 24, 12:00 UTC
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 border border-hairline bg-paper px-4 py-3">
                <div className="font-mono text-xs text-muted">
                  {selectedCell !== null ? (
                    <span>
                      Cell <strong className="text-ink">{indexToCoord(selectedCell)}</strong>
                      {committedCells[selectedCell]
                        ? " (permanent)"
                        : " (type any letter, digit, or punctuation)"}
                    </span>
                  ) : (
                    <span>Click any cell on the 25x25 Sheet to type.</span>
                  )}
                </div>
    
                <div className="flex items-center gap-2">
                  {stagedEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setStagedCells({})}
                      className="border border-hairline px-3 py-1.5 font-mono text-xs text-muted hover:border-ink hover:text-ink"
                    >
                      Clear ({stagedEntries.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleOpenStampReview}
                    disabled={stagedEntries.length === 0}
                    className="border border-ink bg-ink px-4 py-1.5 font-mono text-xs font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Stamp ({stagedEntries.length})
                  </button>
                </div>
              </div>
            )
  );

  const readoutIdx = hoveredCell ?? selectedCell;
  const readoutCommitted = readoutIdx !== null ? committedCells[readoutIdx] : undefined;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:flex lg:h-[calc(100dvh-57px)] lg:min-h-0 lg:flex-col lg:overflow-hidden lg:py-3">
      {/* Invisible input focused on cell tap so mobile browsers open their virtual keyboard */}
      <input
        ref={mobileInputRef}
        type="text"
        inputMode="text"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="done"
        tabIndex={-1}
        aria-label="Type a letter for the selected cell"
        defaultValue=""
        className="pointer-events-none fixed left-0 top-0 -z-10 h-px w-px text-[16px] opacity-0"
        onChange={(e) => {
          const el = e.currentTarget;
          if (mobileComposingRef.current || (e.nativeEvent as InputEvent).isComposing) return;
          const raw = el.value;
          el.value = "";
          if (selectedCell === null || !hasRealKeycaps) return;
          stageGlyphFromMobileInput(selectedCell, raw);
        }}
        onCompositionStart={() => {
          mobileComposingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          mobileComposingRef.current = false;
          const el = e.currentTarget;
          const raw = el.value;
          el.value = "";
          if (selectedCell === null || !hasRealKeycaps) return;
          stageGlyphFromMobileInput(selectedCell, raw);
        }}
        onKeyDown={(e) => {
          if (selectedCell === null || !hasRealKeycaps) return;
          if (e.key === "Escape") {
            setSelectedCell(null);
            e.currentTarget.blur();
            return;
          }
          if (e.key === "Backspace" || e.key === "Delete") {
            const idx = selectedCell;
            setStagedCells((prev) => {
              if (!(idx in prev)) return prev;
              const next = { ...prev };
              delete next[idx];
              return next;
            });
          }
        }}
      />
      {/* Top Bar with UTC Countdown (ONLY on Sheet page) */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-ink pb-4 lg:shrink-0 lg:flex-nowrap lg:gap-4 lg:pb-2">
        <div className="lg:flex lg:items-baseline lg:gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-ink lg:text-lg">
            {countdown.isPreLaunch ? "Sheet #1" : `Sheet #${activeDayId}`}
          </h1>
          <p className="mt-0.5 font-mono text-xs text-muted lg:mt-0">
            {totalFilled} / 625 cells stamped
            {presence.online !== null && (
              <span className="ml-3 border border-ink px-1.5 py-0.5 text-ink">{presence.online} online</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="border border-ink bg-stone px-3.5 py-2 text-right lg:flex lg:items-baseline lg:gap-2 lg:px-2.5 lg:py-1">
            <div className="font-mono text-[11px] text-muted">{countdown.label}</div>
            <div className="font-mono text-sm font-semibold text-ink lg:text-xs">
              {countdown.isPreLaunch ? `Starts in ${countdown.formatted}` : `Resets in ${countdown.formatted}`}
            </div>
          </div>

{hasRealKeycaps && (
            <div className="border border-hairline px-3.5 py-2 text-right lg:flex lg:items-baseline lg:gap-2 lg:px-2.5 lg:py-1">
              <div className="font-mono text-[11px] text-muted">Daily quota</div>
              {!isConnected ? (
                <div className="font-mono text-sm font-semibold text-muted">Connect wallet</div>
              ) : hasRealKeycaps ? (
                <div className="font-mono text-sm font-semibold text-ink">
                  {remainingQuota} / {dailyQuotaTotal} left
                </div>
              ) : (
                <div className="font-mono text-sm font-semibold text-ink">
                  0 / 0{" "}
                  <Link to="/keycap" className="font-normal text-muted underline underline-offset-2 hover:text-ink">
                    (No Keycap)
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Compact cell attribution readout (desktop) */}
        <div className="hidden min-w-0 flex-1 justify-end lg:flex">
          {readoutIdx !== null && readoutCommitted ? (
            <span className="truncate border border-hairline px-2.5 py-1 font-mono text-[11px] text-muted">
              <span className="font-semibold text-ink">
                {indexToCoord(readoutIdx)} : {readoutCommitted}
              </span>
              {"  "}Placed by:{" "}
              {attribution[readoutIdx]
                ? formatTypistLabel(
                    attribution[readoutIdx].author,
                    profiles[attribution[readoutIdx].author.toLowerCase()]
                  )
                : "not recorded"}
              {attribution[readoutIdx] && formatUtcStamp(attribution[readoutIdx].at)
                ? `  ${formatUtcStamp(attribution[readoutIdx].at)}`
                : ""}
            </span>
          ) : readoutIdx !== null ? (
            <span className="truncate border border-hairline px-2.5 py-1 font-mono text-[11px] text-muted">
              Cell <span className="font-semibold text-ink">{indexToCoord(readoutIdx)}</span> (empty)
            </span>
          ) : (
            <span className="truncate font-mono text-[11px] text-muted">
              Hover a stamped cell to see who placed it
            </span>
          )}
        </div>
      </div>

      {/* Protocol & Wallet Gates */}
      <div className="mt-4 space-y-2 empty:hidden lg:mt-2 lg:shrink-0">
        {countdown.isPreLaunch && (
          <div className="flex flex-wrap items-center justify-between gap-2 border border-ink bg-stone px-4 py-2.5 text-xs text-ink">
            <span>
              Pre-launch lock: stamping opens 2026-12-24 12:00 UTC. You can inspect coordinates and
              coordinate in Margin now.
            </span>
            <Link to="/keycap" className="font-mono font-semibold underline underline-offset-2">
              Keycap Mint opens 09:00 UTC
            </Link>
          </div>
        )}

        {wrongNetwork && (
          <div className="flex flex-wrap items-center justify-between gap-2 border border-ink bg-paper px-4 py-2.5 text-xs text-ink">
            <span>Connected to an unsupported network. Switch to {CHAIN_NAME} to stamp glyphs.</span>
            <button
              type="button"
              onClick={() => switchChain({ chainId: CHAIN_ID })}
              disabled={switching}
              className="border border-ink bg-ink px-3 py-1 font-mono text-xs text-paper hover:bg-paper hover:text-ink"
            >
              {switching ? "Switching..." : `Switch to ${CHAIN_NAME}`}
            </button>
          </div>
        )}

        {hasZeroKeycaps && (
          <div className="flex flex-wrap items-center justify-between gap-2 border border-ink bg-paper px-4 py-2.5 text-xs text-ink">
            <span>This wallet holds 0 Keycaps. A Keycap is required to stamp 5 glyphs per day.</span>
            <Link
              to="/keycap"
              className="border border-ink bg-ink px-3 py-1 font-mono text-xs text-paper hover:bg-paper hover:text-ink"
            >
              Mint Keycap
            </Link>
          </div>
        )}
      </div>

      {/* Main Split: Sticky 25x25 Grid + Continuous Margin Sidebar */}
      <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:mt-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-stretch lg:gap-4 lg:overflow-hidden">
        {/* Left: Interactive 25x25 Grid */}
        <div className="flex min-w-0 flex-col lg:h-full lg:min-h-0">
          <div className="overflow-x-auto border border-ink bg-paper p-3 lg:flex lg:min-h-0 lg:flex-1 lg:items-center lg:justify-center lg:overflow-visible lg:p-2 lg:[container-type:size]">
            <div className="min-w-[540px] lg:h-[min(100cqw,100cqh)] lg:w-[min(100cqw,100cqh)] lg:min-w-0">
              {/* Column Headers A-Y */}
              {preferences.showCoordinates && (
                <div className="mb-1 grid grid-cols-[24px_repeat(25,minmax(0,1fr))] gap-0 lg:mb-0 lg:h-[4%] lg:grid-cols-[4%_repeat(25,minmax(0,1fr))]">
                  <div />
                  {COL_LETTERS.split("").map((col) => (
                    <div
                      key={col}
                      className="text-center font-mono text-[10px] text-muted select-none"
                    >
                      {col}
                    </div>
                  ))}
                </div>
              )}

              {/* 25 Rows */}
              <div className={`space-y-0 lg:flex lg:flex-col ${preferences.showCoordinates ? "lg:h-[96%]" : "lg:h-full"}`}>
                {Array.from({ length: GRID_DIM }, (_, row) => (
                  <div
                    key={row}
                    className={`grid lg:min-h-0 lg:flex-1 ${
                      preferences.showCoordinates
                        ? "grid-cols-[24px_repeat(25,minmax(0,1fr))] lg:grid-cols-[4%_repeat(25,minmax(0,1fr))]"
                        : "grid-cols-[repeat(25,minmax(0,1fr))]"
                    }`}
                  >
                    {preferences.showCoordinates && (
                      <div className="flex items-center justify-end pr-1.5 font-mono text-[10px] text-muted select-none">
                        {row + 1}
                      </div>
                    )}

                    {Array.from({ length: GRID_DIM }, (_, col) => {
                      const idx = row * GRID_DIM + col;
                      const committed = committedCells[idx];
                      const staged = stagedCells[idx];
                      const isSelected = selectedCell === idx;
                      const isHighlighted = highlightedCell === idx;

                      const peerNames = presence.peerFocus.get(idx);
                      const attr = committed ? attribution[idx] : undefined;
                      const showTip = hoveredCell === idx && Boolean(committed);
                      const tipBelow = row < 3;

                      return (
                        <div key={idx} className="relative">
                        {peerNames && (
                          <span className="pointer-events-none absolute -top-3 left-0 z-20 max-w-[90px] truncate border border-ink bg-paper px-1 font-mono text-[8px] leading-tight text-ink">
                            {peerNames[0]}
                            {peerNames.length > 1 ? ` +${peerNames.length - 1}` : ""}
                          </span>
                        )}
                        {showTip && (
                          <div
                            role="tooltip"
                            className={`pointer-events-none absolute left-1/2 z-30 w-max max-w-[220px] -translate-x-1/2 border border-ink bg-ink px-2 py-1.5 text-left font-mono text-[10px] leading-snug text-paper ${
                              tipBelow ? "top-full mt-1" : "bottom-full mb-1"
                            }`}
                          >
                            <div className="font-semibold">
                              {indexToCoord(idx)} : {committed}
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
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setSelectedCell(idx);
                            setHoveredCell(idx);
                            // Must run synchronously inside the tap gesture so iOS/Android open the keyboard
                            const input = mobileInputRef.current;
                            if (input && canTypeInCell(idx)) {
                              input.value = "";
                              input.focus({ preventScroll: true });
                            } else if (input && document.activeElement === input) {
                              input.blur();
                            }
                          }}
                          onMouseEnter={() => setHoveredCell(idx)}
                          onMouseLeave={() => setHoveredCell((c) => (c === idx ? null : c))}
                          onFocus={() => setHoveredCell(idx)}
                          aria-label={`${indexToCoord(idx)}${committed ? ` ${committed}` : ""}`}
                          className={`flex aspect-square w-full lg:aspect-auto lg:h-full items-center justify-center border font-mono text-xs font-semibold transition-colors duration-100 ${
                            peerNames ? "border-dashed border-ink " : "border-hairline "
                          }${
                            isHighlighted
                              ? "bg-ink text-paper"
                              : staged
                              ? "bg-ink text-paper"
                              : isSelected
                              ? "border-ink bg-stone text-ink ring-1 ring-inset ring-ink"
                              : committed
                              ? "bg-paper text-ink"
                              : "bg-paper text-ink hover:bg-stone"
                          }`}
                        >
                          {committed || staged || ""}
                        </button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

        </div>

          <div className="mt-3 lg:hidden">{actionBar}</div>

          {selectedCell !== null && committedCells[selectedCell] && (
            <div className="mt-2 border border-hairline lg:hidden px-4 py-2 font-mono text-[11px] text-muted">
              <span className="font-semibold text-ink">
                {indexToCoord(selectedCell)} : {committedCells[selectedCell]}
              </span>
              {"  "}Placed by:{" "}
              {attribution[selectedCell]
                ? formatTypistLabel(
                    attribution[selectedCell].author,
                    profiles[attribution[selectedCell].author.toLowerCase()]
                  )
                : "not recorded"}
              {attribution[selectedCell] && formatUtcStamp(attribution[selectedCell].at)
                ? `  ${formatUtcStamp(attribution[selectedCell].at)}`
                : ""}
            </div>
          )}

        {/* Right: Sticky Continuous Margin Chat (200-message FIFO rolling room) */}
        <aside className="flex h-[560px] flex-col border border-ink bg-paper lg:h-full lg:min-h-0">
          <div className="flex items-center border-b border-ink px-4 py-3">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
              Margin
            </h2>
          </div>

          {/* Pinned notice: stays fixed above the scrollable message list */}
          <div className="flex shrink-0 items-center gap-2 border-b border-hairline bg-stone px-4 py-1.5">
            <span className="shrink-0 border border-ink px-1.5 py-px font-mono text-[9px] font-semibold uppercase tracking-wider text-ink">
              Pinned
            </span>
            <div className="flex min-w-0 flex-col font-mono text-[11px] leading-snug text-ink">
              <span>Text only. No links or spam. Respect each other.</span>
              <span>
                Need help?{" "}
                <a
                  href="https://x.com/tomo_stream"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold underline underline-offset-2 hover:text-muted"
                >
                  @tomo_stream
                </a>
              </span>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {marginLoading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="typto-shimmer h-12 w-full" />
                ))}
              </div>
            ) : marginError ? (
              <div className="border border-ink p-3 text-xs text-ink">
                <p>{marginError}</p>
                <button
                  type="button"
                  onClick={() => void reloadMargin()}
                  className="mt-2 border border-ink px-2.5 py-1 font-mono text-[11px] hover:bg-ink hover:text-paper"
                >
                  Retry
                </button>
              </div>
            ) : marginMessages.length === 0 ? (
              <p className="text-xs text-muted">
                No messages yet.
              </p>
            ) : (
              <ul className={preferences.compactMargin ? "space-y-2" : "space-y-3.5"}>
                {marginMessages.map((msg) => {
                  const prof = profiles[msg.author_address.toLowerCase()];
                  const isGuestAuthor = GUEST_ID_PATTERN.test(msg.author_address);
                  const label = isGuestAuthor
                    ? msg.author_address
                    : prof?.username?.trim() ||
                      prof?.basename?.trim() ||
                      msg.display_name ||
                      formatTypistLabel(msg.author_address, prof);
                  return (
                    <li key={msg.id} className="border-b border-hairline pb-2.5 last:border-b-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-ink">
                          {label}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-ink">
                        {renderMessageWithCoords(msg.body)}
                      </p>
                    </li>
                  );
                })}
                <div ref={chatEndRef} />
              </ul>
            )}
          </div>

          <form onSubmit={handleSendMargin} className="border-t border-ink p-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => {
                  setChatInput(e.target.value);
                  if (marginNotice) setMarginNotice(null);
                }}
                maxLength={280}
                placeholder={
                  isConnected && address
                    ? "Coordinate (e.g. M12)..."
                    : `Message Margin as ${guestId}...`
                }
                className="min-w-0 flex-1 border border-hairline bg-paper px-3 py-2 text-xs text-ink placeholder:text-muted focus:border-ink focus:outline-none"
              />
              <button
                type="submit"
                disabled={sendingChat}
                className="border border-ink bg-ink px-3.5 py-2 font-mono text-xs text-paper transition-colors duration-150 hover:bg-paper hover:text-ink disabled:opacity-50"
              >
                Send
              </button>
            </div>
            {marginNotice && (
              <p role="alert" className="mt-2 font-mono text-[11px] text-ink">
                {marginNotice}
              </p>
            )}
          </form>
          {/* Role gate / Stamp bar pinned at the bottom of the right panel (desktop) */}
          <div className="hidden shrink-0 border-t border-ink p-2 lg:block [&>div]:border-0 [&>div]:p-1">{actionBar}</div>
        </aside>
      </div>

      <TxReviewModal
        open={reviewOpen}
        title="Confirm Stamp"
        confirmLabel="Confirm in wallet"
        submitting={submitting}
        onClose={() => setReviewOpen(false)}
        onConfirm={() => void handleConfirmStamp()}
        rows={[
          { label: "Sheet", value: `#${activeDayId || 1}` },
          {
            label: "Glyphs",
            value: stagedEntries.map((s) => `${indexToCoord(s.index)}:${s.glyph}`).join(", "),
          },
          { label: "Permanence", value: "Immutable (no overwrites)" },
          { label: "Protocol fee", value: "0 ETH (gas only)" },
        ]}
      />
    </div>
  );
}
