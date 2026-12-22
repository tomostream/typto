import { getSupabase } from "./supabase";

const SESSION_KEY = "typto_session_id";

function randomId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // fall through to manual id
  }
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

let memorySessionId: string | null = null;

// Anonymous, zero-cookie session id kept only for this browser tab session.
export function getSessionId(): string {
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const fresh = randomId();
    window.sessionStorage.setItem(SESSION_KEY, fresh);
    return fresh;
  } catch {
    if (!memorySessionId) memorySessionId = randomId();
    return memorySessionId;
  }
}

interface PageViewRow {
  session_id: string;
  path: string;
  referrer: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  viewport_w: number | null;
  viewport_h: number | null;
  event_type: string;
  meta: Record<string, unknown> | null;
}

function insertRow(row: PageViewRow): void {
  try {
    const sb = getSupabase();
    if (!sb) return;
    void sb
      .from("page_views")
      .insert(row)
      .then(
        () => undefined,
        () => undefined
      );
  } catch {
    // Analytics must never break the UI.
  }
}

function externalReferrer(): string | null {
  try {
    const ref = document.referrer;
    if (!ref) return null;
    const url = new URL(ref);
    if (url.origin === window.location.origin) return null;
    return `${url.origin}${url.pathname}`.slice(0, 500);
  } catch {
    return null;
  }
}

function utmParam(search: string, key: string): string | null {
  try {
    const value = new URLSearchParams(search).get(key);
    return value ? value.slice(0, 200) : null;
  } catch {
    return null;
  }
}

let lastTrackedPath: string | null = null;

export function trackPageView(pathWithSearch: string): void {
  try {
    if (typeof window === "undefined") return;
    if (lastTrackedPath === pathWithSearch) return;
    lastTrackedPath = pathWithSearch;
    const qIndex = pathWithSearch.indexOf("?");
    const search = qIndex >= 0 ? pathWithSearch.slice(qIndex) : window.location.search;
    insertRow({
      session_id: getSessionId(),
      path: (qIndex >= 0 ? pathWithSearch.slice(0, qIndex) : pathWithSearch).slice(0, 500) || "/",
      referrer: externalReferrer(),
      utm_source: utmParam(search, "utm_source"),
      utm_medium: utmParam(search, "utm_medium"),
      utm_campaign: utmParam(search, "utm_campaign"),
      viewport_w: Math.round(window.innerWidth) || null,
      viewport_h: Math.round(window.innerHeight) || null,
      event_type: "pageview",
      meta: null,
    });
  } catch {
    // silent
  }
}

export function trackEvent(eventType: string, meta?: Record<string, unknown>): void {
  try {
    if (typeof window === "undefined") return;
    insertRow({
      session_id: getSessionId(),
      path: window.location.pathname.slice(0, 500) || "/",
      referrer: externalReferrer(),
      utm_source: utmParam(window.location.search, "utm_source"),
      utm_medium: utmParam(window.location.search, "utm_medium"),
      utm_campaign: utmParam(window.location.search, "utm_campaign"),
      viewport_w: Math.round(window.innerWidth) || null,
      viewport_h: Math.round(window.innerHeight) || null,
      event_type: eventType.slice(0, 64),
      meta: meta ?? null,
    });
  } catch {
    // silent
  }
}

let externalInitialized = false;

// Optional third-party analytics, only injected when the env vars are set.
export function initExternalAnalytics(): void {
  try {
    if (externalInitialized || typeof document === "undefined") return;
    externalInitialized = true;

    const cfToken = (import.meta.env.VITE_CF_BEACON_TOKEN as string | undefined)?.trim();
    if (cfToken && !document.querySelector("script[data-typto-cf-beacon]")) {
      const s = document.createElement("script");
      s.defer = true;
      s.src = "https://static.cloudflareinsights.com/beacon.min.js";
      s.setAttribute("data-cf-beacon", JSON.stringify({ token: cfToken }));
      s.setAttribute("data-typto-cf-beacon", "1");
      document.head.appendChild(s);
    }

    const gaId = (import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined)?.trim();
    if (gaId && !document.querySelector("script[data-typto-ga]")) {
      const s = document.createElement("script");
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
      s.setAttribute("data-typto-ga", "1");
      document.head.appendChild(s);
      const w = window as unknown as { dataLayer?: unknown[] };
      w.dataLayer = w.dataLayer || [];
      const gtag = function () {
        // eslint-disable-next-line prefer-rest-params
        w.dataLayer!.push(arguments);
      } as (...args: unknown[]) => void;
      gtag("js", new Date());
      // SPA route changes are tracked manually via trackPageView callers if needed.
      gtag("config", gaId);
    }
  } catch {
    // silent
  }
}
