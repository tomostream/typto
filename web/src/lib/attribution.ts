import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAccount, usePublicClient } from "wagmi";
import { CHAIN_ID, CONTRACTS, CONTRACTS_DEPLOYED } from "../config";
import { getSupabase, SUPABASE_CONFIGURED } from "./supabase";
import { formatTypistLabel, type TypistProfile } from "./sheet";

export interface CellAttribution {
  author: string;
  at?: string | null;
}

export type AttributionMap = Record<number, CellAttribution>;

const AUTHOR_ABI = [
  {
    type: "function",
    name: "sheetCellAuthor",
    stateMutability: "view",
    inputs: [
      { name: "dayId", type: "uint256" },
      { name: "cellIndex", type: "uint16" },
    ],
    outputs: [{ type: "address" }],
  },
] as const;

const ZERO = "0x0000000000000000000000000000000000000000";

/** Loads who stamped each cell of a Sheet day: Supabase index first, then on-chain authors. */
export function useSheetAttribution(dayId: number, filledCells: number[], refreshKey = 0) {
  const [map, setMap] = useState<AttributionMap>({});
  const client = usePublicClient({ chainId: CHAIN_ID });
  const filledKey = filledCells.join(",");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (dayId <= 0) {
        setMap({});
        return;
      }
      const next: AttributionMap = {};
      const sb = getSupabase();
      if (sb) {
        const { data } = await sb
          .from("sheet_cells")
          .select("cell_index, author_address, created_at")
          .eq("day_id", dayId);
        for (const row of data ?? []) {
          next[Number(row.cell_index)] = { author: String(row.author_address), at: row.created_at ?? null };
        }
      }
      const missing = filledCells.filter((i) => !next[i]);
      if (CONTRACTS_DEPLOYED && CONTRACTS.issues && client && missing.length > 0) {
        try {
          const results = await client.multicall({
            contracts: missing.map((i) => ({
              address: CONTRACTS.issues as `0x${string}`,
              abi: AUTHOR_ABI,
              functionName: "sheetCellAuthor" as const,
              args: [BigInt(dayId), i] as const,
            })),
            allowFailure: true,
          });
          results.forEach((r, k) => {
            if (r.status === "success" && r.result && String(r.result).toLowerCase() !== ZERO) {
              next[missing[k]] = { author: String(r.result), at: null };
            }
          });
        } catch {
          // attribution stays partial if RPC multicall is unavailable
        }
      }
      if (!cancelled) setMap(next);
    }
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayId, filledKey, refreshKey, client]);

  return map;
}

export function formatUtcStamp(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

export interface PeerPresence {
  key: string;
  wallet: string | null;
  displayName: string;
  focusedCell: { row: number; col: number } | null;
}

/**
 * Supabase Realtime Presence for /sheet. Returns null online count when Supabase
 * is not configured, so the UI never shows fake presence.
 */
export function useSheetPresence(
  focusedCell: { row: number; col: number } | null,
  profiles: Record<string, TypistProfile>
) {
  const { address } = useAccount();
  const [peers, setPeers] = useState<PeerPresence[]>([]);
  const [online, setOnline] = useState<number | null>(null);
  const channelRef = useRef<ReturnType<NonNullable<ReturnType<typeof getSupabase>>["channel"]> | null>(null);
  const localKey = useMemo(() => {
    const k = "typto_presence_key";
    try {
      let v = sessionStorage.getItem(k);
      if (!v) {
        v = `v-${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem(k, v);
      }
      return v;
    } catch {
      return `v-${Math.random().toString(36).slice(2, 10)}`;
    }
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    if (!SUPABASE_CONFIGURED || !sb) {
      setOnline(null);
      setPeers([]);
      return;
    }
    const key = address ? address.toLowerCase() : localKey;
    const channel = sb.channel("typto:sheet-presence", { config: { presence: { key } } });
    channelRef.current = channel;

    channel.on("presence", { event: "sync" }, () => {
      const state = channel.presenceState() as Record<string, Array<Record<string, unknown>>>;
      const list: PeerPresence[] = [];
      for (const [k, metas] of Object.entries(state)) {
        const m = metas[metas.length - 1] ?? {};
        list.push({
          key: k,
          wallet: (m.wallet as string | null) ?? null,
          displayName: (m.displayName as string) ?? "Visitor",
          focusedCell: (m.focusedCell as { row: number; col: number } | null) ?? null,
        });
      }
      setPeers(list);
      setOnline(list.length);
    });

    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        const prof = address ? profiles[address.toLowerCase()] : undefined;
        await channel.track({
          wallet: address ?? null,
          displayName: address ? formatTypistLabel(address, prof) : "Visitor",
          focusedCell,
        });
      }
    });

    return () => {
      channelRef.current = null;
      void sb.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, localKey]);

  const focusKey = focusedCell ? `${focusedCell.row},${focusedCell.col}` : "";
  useEffect(() => {
    const ch = channelRef.current;
    if (!ch) return;
    const prof = address ? profiles[address.toLowerCase()] : undefined;
    void ch.track({
      wallet: address ?? null,
      displayName: address ? formatTypistLabel(address, prof) : "Visitor",
      focusedCell,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, address]);

  const myKey = address ? address.toLowerCase() : localKey;
  const peerFocus = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const p of peers) {
      if (p.key === myKey || !p.focusedCell) continue;
      const idx = p.focusedCell.row * 25 + p.focusedCell.col;
      m.set(idx, [...(m.get(idx) ?? []), p.displayName]);
    }
    return m;
  }, [peers, myKey]);

  const trackFocus = useCallback((_cell: { row: number; col: number } | null) => {}, []);

  return { online, peerFocus, trackFocus };
}
