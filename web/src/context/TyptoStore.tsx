import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { MARGIN_MAX_MESSAGES } from "../config";
import { getSupabase } from "../lib/supabase";
import type { TypistProfile } from "../lib/sheet";
import { resolveBasename, resolveBasenames } from "../lib/basename";

export interface MarginMessage {
  id: string;
  author_address: string;
  display_name: string | null;
  body: string;
  created_at: string;
}

export interface ActivityRecord {
  id: string;
  kind: "Stamp" | "Keycap" | "Issue" | "Claim";
  summary: string;
  txHash?: string;
  timestampIso: string;
}

interface TyptoPreferences {
  showCoordinates: boolean;
  compactMargin: boolean;
}

interface TyptoStoreValue {
  marginMessages: MarginMessage[];
  marginLoading: boolean;
  marginError: string | null;
  reloadMargin: () => Promise<void>;
  sendMarginMessage: (authorAddress: string, body: string) => Promise<void>;
  profiles: Record<string, TypistProfile>;
  /** Queue wallets for on-chain Basename lookup (Sheet authors, Issues typists, traders). */
  requestBasenames: (addresses: string[]) => void;
  saveUsername: (walletAddress: string, username: string) => Promise<{ ok: boolean; error?: string }>;
  activities: ActivityRecord[];
  addActivity: (item: Omit<ActivityRecord, "id" | "timestampIso">) => void;
  preferences: TyptoPreferences;
  updatePreferences: (patch: Partial<TyptoPreferences>) => void;
}

const PREFS_KEY = "typto_prefs_v1";
const ACTIVITY_KEY = "typto_activity_v1";
const PROFILES_KEY = "typto_profiles_v1";

const TyptoStoreContext = createContext<TyptoStoreValue | null>(null);

export function TyptoStoreProvider({ children }: { children: React.ReactNode }) {
  const [marginMessages, setMarginMessages] = useState<MarginMessage[]>([]);
  const [marginLoading, setMarginLoading] = useState(false);
  const [marginError, setMarginError] = useState<string | null>(null);

  const { address: connectedAddress } = useAccount();
  // Primary Basenames resolved on-chain (Base L2 reverse record, forward-verified).
  const [basenames, setBasenames] = useState<Record<string, string | null>>({});
  const [requestedAddresses, setRequestedAddresses] = useState<string[]>([]);
  const requestBasenames = useCallback((addresses: string[]) => {
    const clean = addresses
      .map((a) => (a || "").toLowerCase())
      .filter((a) => /^0x[0-9a-f]{40}$/.test(a));
    if (clean.length === 0) return;
    setRequestedAddresses((prev) => {
      const set = new Set(prev);
      let changed = false;
      for (const a of clean) {
        if (!set.has(a)) {
          set.add(a);
          changed = true;
        }
      }
      return changed ? Array.from(set) : prev;
    });
  }, []);

  const [profiles, setProfiles] = useState<Record<string, TypistProfile>>(() => {
    try {
      const raw = localStorage.getItem(PROFILES_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore storage errors
    }
    return {};
  });

  const [activities, setActivities] = useState<ActivityRecord[]>(() => {
    try {
      const raw = localStorage.getItem(ACTIVITY_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return [];
  });

  const [preferences, setPreferences] = useState<TyptoPreferences>(() => {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return { showCoordinates: true, compactMargin: false };
  });

  const reloadMargin = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    setMarginLoading(true);
    setMarginError(null);
    try {
      const { data, error } = await sb
        .from("margin_messages")
        .select("id, author_address, display_name, body, created_at")
        .order("id", { ascending: false })
        .limit(MARGIN_MAX_MESSAGES);
      if (error) throw error;
      if (data) {
        const chronological = [...data]
          .reverse()
          .map((row) => ({ ...row, id: String(row.id) }));
        setMarginMessages(chronological);
      }
    } catch (err) {
      setMarginError(err instanceof Error ? err.message : "Unable to load Margin messages");
    } finally {
      setMarginLoading(false);
    }
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;

    void reloadMargin();

    // Fetch typist profiles
    void sb
      .from("typist_profiles")
      .select("wallet_address, username, basename, updated_at")
      .then(({ data }) => {
        if (!data) return;
        setProfiles((prev) => {
          const next = { ...prev };
          for (const row of data) {
            next[row.wallet_address.toLowerCase()] = row;
          }
          return next;
        });
      });

    // Subscribe to continuous Margin chat (never wiped by day; FIFO 200 cap)
    const channel = sb
      .channel("margin-global")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "margin_messages" },
        (payload) => {
          const row = payload.new as {
            id: number;
            author_address: string;
            display_name: string | null;
            body: string;
            created_at: string;
          };
          setMarginMessages((prev) => {
            if (prev.some((m) => m.id === String(row.id))) return prev;
            const next = [
              ...prev,
              {
                id: String(row.id),
                author_address: row.author_address,
                display_name: row.display_name,
                body: row.body,
                created_at: row.created_at,
              },
            ];
            return next.length > MARGIN_MAX_MESSAGES
              ? next.slice(next.length - MARGIN_MAX_MESSAGES)
              : next;
          });
        }
      )
      .subscribe();

    return () => {
      void sb.removeChannel(channel);
    };
  }, [reloadMargin]);

  // Resolve Basenames for the connected wallet and every Margin author.
  useEffect(() => {
    const candidates = [
      ...(connectedAddress ? [connectedAddress] : []),
      ...marginMessages.map((m) => m.author_address),
      ...requestedAddresses,
    ]
      .map((a) => a.toLowerCase())
      .filter((a) => /^0x[0-9a-f]{40}$/.test(a) && !(a in basenames));
    const todo = Array.from(new Set(candidates));
    if (todo.length === 0) return;
    let cancelled = false;
    void resolveBasenames(todo).then((found) => {
      if (cancelled) return;
      setBasenames((prev) => ({ ...prev, ...found }));
    });
    return () => {
      cancelled = true;
    };
  }, [connectedAddress, marginMessages, requestedAddresses, basenames]);

  // Stored profiles merged with on-chain Basenames, so every label in the app
  // (Margin, Sheet attribution, Issues typists, Profile, token trades) can show them.
  const mergedProfiles = useMemo(() => {
    const next: Record<string, TypistProfile> = {};
    for (const [key, value] of Object.entries(profiles)) {
      next[key] = { ...value };
    }
    for (const [key, name] of Object.entries(basenames)) {
      if (!name) continue;
      const existing = next[key];
      next[key] = existing
        ? { ...existing, basename: name }
        : { wallet_address: key, username: null, basename: name };
    }
    return next;
  }, [profiles, basenames]);

  const sendMarginMessage = useCallback(
    async (authorAddress: string, body: string) => {
      const trimmed = body.trim().slice(0, 280);
      if (!trimmed) return;
      const key = authorAddress.toLowerCase();
      const profile = profiles[key];
      let basename = profile?.basename || basenames[key] || null;
      if (!basename && !profile?.username && /^0x[0-9a-f]{40}$/.test(key)) {
        basename = await resolveBasename(authorAddress);
        if (basename) {
          const resolved = basename;
          setBasenames((prev) => ({ ...prev, [key]: resolved }));
        }
      }
      const displayName = profile?.username || basename || null;

      const sb = getSupabase();
      if (sb) {
        const { error } = await sb.from("margin_messages").insert({
          author_address: authorAddress,
          display_name: displayName,
          body: trimmed,
        });
        if (error) throw new Error(error.message);
      } else {
        const localMsg: MarginMessage = {
          id: `local-${Date.now()}`,
          author_address: authorAddress,
          display_name: displayName,
          body: trimmed,
          created_at: new Date().toISOString(),
        };
        setMarginMessages((prev) => {
          const next = [...prev, localMsg];
          return next.length > MARGIN_MAX_MESSAGES
            ? next.slice(next.length - MARGIN_MAX_MESSAGES)
            : next;
        });
      }
    },
    [profiles, basenames]
  );

  const saveUsername = useCallback(
    async (walletAddress: string, username: string): Promise<{ ok: boolean; error?: string }> => {
      const cleaned = username.trim().toLowerCase();
      if (cleaned.length > 0 && !/^[a-z0-9._-]{2,24}$/.test(cleaned)) {
        return {
          ok: false,
          error: "Use 2 to 24 lowercase letters, digits, dots, underscores, or hyphens.",
        };
      }
      const key = walletAddress.toLowerCase();
      const updated: TypistProfile = {
        wallet_address: walletAddress,
        username: cleaned || null,
        basename: profiles[key]?.basename ?? null,
        updated_at: new Date().toISOString(),
      };

      const sb = getSupabase();
      if (sb) {
        const { error } = await sb.from("typist_profiles").upsert(
          {
            wallet_address: key,
            username: updated.username,
            basename: updated.basename,
            updated_at: updated.updated_at,
          },
          { onConflict: "wallet_address" }
        );
        if (error) {
          return { ok: false, error: error.message };
        }
      }

      setProfiles((prev) => {
        const next = { ...prev, [key]: updated };
        try {
          localStorage.setItem(PROFILES_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      return { ok: true };
    },
    [profiles]
  );

  const addActivity = useCallback((item: Omit<ActivityRecord, "id" | "timestampIso">) => {
    setActivities((prev) => {
      const next = [
        {
          ...item,
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestampIso: new Date().toISOString(),
        },
        ...prev,
      ].slice(0, 30);
      try {
        localStorage.setItem(ACTIVITY_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const updatePreferences = useCallback((patch: Partial<TyptoPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  return (
    <TyptoStoreContext.Provider
      value={{
        marginMessages,
        marginLoading,
        marginError,
        reloadMargin,
        sendMarginMessage,
        profiles: mergedProfiles,
        requestBasenames,
        saveUsername,
        activities,
        addActivity,
        preferences,
        updatePreferences,
      }}
    >
      {children}
    </TyptoStoreContext.Provider>
  );
}

export function useTyptoStore() {
  const ctx = useContext(TyptoStoreContext);
  if (!ctx) throw new Error("useTyptoStore must be used within TyptoStoreProvider");
  return ctx;
}
