import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "./supabase";
import { TOKEN_CONFIG } from "../config/token";

export interface TokenTrade {
  id: string;
  tx_hash: string;
  token_address: string;
  side: "buy" | "sell";
  eth_amount: string;
  token_amount: string;
  trader: string;
  created_at: string;
}

const SELECT = "id, tx_hash, token_address, side, eth_amount, token_amount, trader, created_at";

const BASE_RPC_URL = "https://base-rpc.publicnode.com";
/** keccak256("Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)") */
const V4_SWAP_TOPIC = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
const REFRESH_MS = 30_000;

interface RpcLog {
  data: string;
  topics: string[];
  blockNumber: string;
  blockTimestamp?: string;
  transactionHash: string;
  logIndex: string;
  removed?: boolean;
}

type RpcResult<T> = { id: number; result?: T; error?: { message?: string } };

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(BASE_RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`RPC ${method} failed (${res.status})`);
  const json = (await res.json()) as RpcResult<T>;
  if (json.error || json.result === undefined) throw new Error(json.error?.message ?? `RPC ${method} failed`);
  return json.result;
}

/** One batched JSON-RPC POST. Returns results keyed by request index (null on per-item error). */
async function rpcBatch<T>(calls: { method: string; params: unknown[] }[]): Promise<(T | null)[]> {
  if (calls.length === 0) return [];
  const res = await fetch(BASE_RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(calls.map((c, i) => ({ jsonrpc: "2.0", id: i, method: c.method, params: c.params }))),
  });
  if (!res.ok) throw new Error(`RPC batch failed (${res.status})`);
  const json = (await res.json()) as RpcResult<T>[] | RpcResult<T>;
  const out: (T | null)[] = calls.map(() => null);
  if (Array.isArray(json)) {
    for (const item of json) {
      if (typeof item.id === "number" && item.id >= 0 && item.id < out.length && !item.error) {
        out[item.id] = item.result ?? null;
      }
    }
  }
  return out;
}

/** Decodes a 32-byte ABI word as a signed two's complement integer. */
function signedWord(word: string): bigint {
  const v = BigInt("0x" + word);
  return v >= 1n << 255n ? v - (1n << 256n) : v;
}

/** Absolute value of a raw 18-decimal amount as a plain decimal string. */
function absUnits(v: bigint, decimals = 18): string {
  const a = v < 0n ? -v : v;
  const base = 10n ** BigInt(decimals);
  const whole = (a / base).toString();
  const frac = (a % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

function topicAddress(topic: string | undefined): string {
  return topic ? "0x" + topic.slice(-40).toLowerCase() : "";
}

async function getSwapLogs(): Promise<RpcLog[]> {
  const poolId = TOKEN_CONFIG.pairAddress;
  if (!poolId) return [];
  const latest = Number(BigInt(await rpc<string>("eth_blockNumber", [])));
  const filter = (window: number) => ({
    address: TOKEN_CONFIG.poolManager,
    fromBlock: "0x" + Math.max(0, latest - window).toString(16),
    toBlock: "0x" + latest.toString(16),
    topics: [V4_SWAP_TOPIC, poolId.toLowerCase()],
  });
  try {
    return await rpc<RpcLog[]>("eth_getLogs", [filter(10_000)]);
  } catch {
    return await rpc<RpcLog[]>("eth_getLogs", [filter(2_000)]);
  }
}

/**
 * Reads real Uniswap V4 Swap events for the $TYPTO / ETH pool on Base and maps them to trade rows.
 * amount0 < 0 = ETH in, TYPTO out (buy); amount0 > 0 = TYPTO in, ETH out (sell).
 * The log "sender" is the router, so the trader wallet is resolved from tx.from.
 * Returns [] on any RPC failure (never throws).
 */
export async function fetchOnchainTokenTrades(limit = 50): Promise<TokenTrade[]> {
  try {
    const logs = (await getSwapLogs()).filter((l) => !l.removed && l.data.length >= 2 + 128);

    // Newest first, dedupe by tx hash + log index.
    const seen = new Set<string>();
    const ordered = [...logs]
      .sort((a, b) => {
        const db = Number(BigInt(b.blockNumber)) - Number(BigInt(a.blockNumber));
        return db !== 0 ? db : Number(BigInt(b.logIndex)) - Number(BigInt(a.logIndex));
      })
      .filter((l) => {
        const k = `${l.transactionHash.toLowerCase()}-${Number(BigInt(l.logIndex))}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });

    // Timestamps: use log.blockTimestamp when present, otherwise batch-fetch missing blocks.
    const tsByBlock = new Map<string, number>();
    const missingBlocks: string[] = [];
    for (const l of ordered) {
      if (l.blockTimestamp) tsByBlock.set(l.blockNumber, Number(BigInt(l.blockTimestamp)));
      else if (!missingBlocks.includes(l.blockNumber)) missingBlocks.push(l.blockNumber);
    }
    if (missingBlocks.length > 0) {
      try {
        const blocks = await rpcBatch<{ timestamp: string }>(
          missingBlocks.map((b) => ({ method: "eth_getBlockByNumber", params: [b, false] }))
        );
        blocks.forEach((blk, i) => {
          if (blk?.timestamp) tsByBlock.set(missingBlocks[i], Number(BigInt(blk.timestamp)));
        });
      } catch {
        // leave timestamps unknown
      }
    }

    // Real trader wallet = tx.from (topics[2] is the router). Resolve every unique tx in one batch.
    const hashes: string[] = [];
    for (const l of ordered) {
      const h = l.transactionHash.toLowerCase();
      if (!hashes.includes(h)) hashes.push(h);
    }
    const fromByHash = new Map<string, string>();
    try {
      const txs = await rpcBatch<{ from?: string }>(
        hashes.map((h) => ({ method: "eth_getTransactionByHash", params: [h] }))
      );
      txs.forEach((tx, i) => {
        if (tx?.from) fromByHash.set(hashes[i], tx.from.toLowerCase());
      });
    } catch {
      // fall back to the log sender below
    }

    const token = (TOKEN_CONFIG.address ?? "").toLowerCase();
    return ordered.slice(0, Math.max(limit, 0)).map((l) => {
      const d = l.data.slice(2);
      const amount0 = signedWord(d.slice(0, 64));
      const amount1 = signedWord(d.slice(64, 128));
      const tx = l.transactionHash.toLowerCase();
      const ts = tsByBlock.get(l.blockNumber);
      return {
        id: `onchain-${tx}-${Number(BigInt(l.logIndex))}`,
        tx_hash: tx,
        token_address: token,
        side: amount0 < 0n ? "buy" : "sell",
        eth_amount: absUnits(amount0),
        token_amount: absUnits(amount1),
        trader: fromByHash.get(tx) ?? topicAddress(l.topics[2]),
        created_at: ts ? new Date(ts * 1000).toISOString() : new Date(0).toISOString(),
      } satisfies TokenTrade;
    });
  } catch {
    return [];
  }
}

/** Merges recorded (Supabase) and on-chain trades, deduped by tx hash, newest first, capped at limit. */
export function mergeTokenTrades(recorded: TokenTrade[], onchain: TokenTrade[], limit: number): TokenTrade[] {
  const out: TokenTrade[] = [];
  const seen = new Set<string>();
  for (const t of recorded) {
    const k = t.tx_hash.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  for (const t of onchain) {
    const k = t.tx_hash.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  out.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return out.slice(0, limit);
}

/**
 * Loads recent token trades (optionally for one trader), merged with live on-chain Uniswap V4 swaps.
 * Keeps recorded trades fresh via Supabase realtime and refreshes on-chain swaps every 30s.
 */
export function useTokenTrades(opts: { trader?: string | null; limit?: number; enabled?: boolean } = {}) {
  const { trader = null, limit = 50, enabled = true } = opts;
  const [recorded, setRecorded] = useState<TokenTrade[]>([]);
  const [onchain, setOnchain] = useState<TokenTrade[]>([]);
  const [dbLoading, setDbLoading] = useState(enabled);
  const [chainLoading, setChainLoading] = useState(enabled);
  const [tick, setTick] = useState(0);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  // Recorded trades from Supabase.
  useEffect(() => {
    if (!enabled) return;
    const sb = getSupabase();
    if (!sb) {
      setDbLoading(false);
      return;
    }
    let cancelled = false;
    setDbLoading(true);
    let q = sb.from("token_trades").select(SELECT).order("created_at", { ascending: false }).limit(limit);
    if (trader) q = q.eq("trader", trader.toLowerCase());
    void q.then(({ data, error }) => {
      if (cancelled) return;
      if (!error && data) setRecorded(data as TokenTrade[]);
      setDbLoading(false);
    });

    const channel = sb
      .channel(`token-trades-${trader ?? "all"}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "token_trades" }, (payload) => {
        const row = payload.new as TokenTrade;
        if (trader && row.trader?.toLowerCase() !== trader.toLowerCase()) return;
        setRecorded((prev) => {
          if (prev.some((t) => t.tx_hash.toLowerCase() === row.tx_hash.toLowerCase())) return prev;
          return [row, ...prev].slice(0, limit);
        });
      })
      .subscribe();

    return () => {
      cancelled = true;
      void sb.removeChannel(channel);
    };
  }, [trader, limit, enabled, tick]);

  // Live on-chain Uniswap V4 swaps, refreshed every 30s while mounted.
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = async () => {
      // When filtering by trader, scan the whole window before filtering.
      const rows = await fetchOnchainTokenTrades(trader ? 1000 : limit);
      if (cancelled) return;
      const filtered = trader ? rows.filter((t) => t.trader.toLowerCase() === trader.toLowerCase()) : rows;
      setOnchain(filtered);
      setChainLoading(false);
    };
    void load();
    const id = setInterval(() => void load(), REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [trader, limit, enabled, tick]);

  const trades = mergeTokenTrades(recorded, onchain, limit);
  const loading = trades.length === 0 && (dbLoading || chainLoading);
  return { trades, loading, reload };
}

/** Best-effort insert of a confirmed swap. Never throws (swap already succeeded on-chain). */
export async function recordTokenTrade(row: Omit<TokenTrade, "id" | "created_at">): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  try {
    const { error } = await sb.from("token_trades").insert({
      ...row,
      tx_hash: row.tx_hash.toLowerCase(),
      token_address: row.token_address.toLowerCase(),
      trader: row.trader.toLowerCase(),
    });
    return !error;
  } catch {
    return false;
  }
}

/** Formats an ISO timestamp as "YYYY-MM-DD HH:MM UTC". */
export function formatUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(
    d.getUTCMinutes()
  )} UTC`;
}
