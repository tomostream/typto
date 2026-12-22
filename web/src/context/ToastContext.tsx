import React, { createContext, useCallback, useContext, useState } from "react";
import { BASESCAN_URL } from "../config";

export type ToastTone = "info" | "pending" | "success" | "error";

export interface ToastItem {
  id: string;
  title: string;
  detail?: string;
  tone: ToastTone;
  txHash?: string;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, "id">, autoDismissMs?: number) => string;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, "id">, autoDismissMs?: number) => {
      const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      const duration = autoDismissMs ?? (toast.tone === "pending" ? 0 : 4500);
      if (duration > 0) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, duration);
      }
      return id;
    },
    []
  );

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`border bg-paper px-4 py-3 text-sm transition-all duration-200 ${
              t.tone === "error"
                ? "border-ink bg-ink text-paper"
                : "border-ink bg-paper text-ink"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider">
                  {t.tone === "pending" && (
                    <span className="inline-block h-2 w-2 animate-pulse bg-ink" />
                  )}
                  <span>{t.title}</span>
                </div>
                {t.detail && (
                  <p
                    className={`mt-1 text-xs leading-relaxed ${
                      t.tone === "error" ? "text-paper/80" : "text-muted"
                    }`}
                  >
                    {t.detail}
                  </p>
                )}
                {t.txHash && (
                  <a
                    href={`${BASESCAN_URL}/tx/${t.txHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className={`mt-1.5 inline-block font-mono text-xs underline underline-offset-2 ${
                      t.tone === "error" ? "text-paper" : "text-ink"
                    }`}
                  >
                    View on Basescan
                  </a>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className={`font-mono text-xs leading-none ${
                  t.tone === "error" ? "text-paper/70 hover:text-paper" : "text-muted hover:text-ink"
                }`}
                aria-label="Close notification"
              >
                [x]
              </button>
            </div>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
