import { useAccount, useSwitchChain } from "wagmi";
import { CHAIN_ID, CHAIN_NAME } from "../config";

export interface TxReviewRow {
  label: string;
  value: string;
}

interface TxReviewModalProps {
  open: boolean;
  title: string;
  rows: TxReviewRow[];
  confirmLabel: string;
  submitting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function TxReviewModal({
  open,
  title,
  rows,
  confirmLabel,
  submitting,
  onConfirm,
  onClose,
}: TxReviewModalProps) {
  const { chainId } = useAccount();
  const { switchChain, isPending: switching } = useSwitchChain();

  if (!open) return null;

  const wrongNetwork = chainId !== undefined && chainId !== CHAIN_ID;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
    >
      <div className="w-full max-w-md border border-ink bg-paper p-6">
        <div className="flex items-center justify-between border-b border-hairline pb-3">
          <h2 id="tx-modal-title" className="font-mono text-sm font-semibold uppercase tracking-wider text-ink">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="font-mono text-xs text-muted hover:text-ink disabled:opacity-40"
          >
            [close]
          </button>
        </div>

        <dl className="mt-4 divide-y divide-hairline border-y border-hairline">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between py-2.5 text-sm">
              <dt className="text-muted">{row.label}</dt>
              <dd className="font-mono text-xs font-medium text-ink">{row.value}</dd>
            </div>
          ))}
          <div className="flex items-center justify-between py-2.5 text-sm">
            <dt className="text-muted">Network</dt>
            <dd className="font-mono text-xs font-medium text-ink">{CHAIN_NAME}</dd>
          </div>
        </dl>

        {wrongNetwork && (
          <div className="mt-4 border border-ink bg-stone p-3 text-xs text-ink">
            Your wallet is on the wrong network. Switch to {CHAIN_NAME} before signing.
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="border border-hairline px-4 py-2 text-xs font-medium text-ink transition-colors duration-150 hover:border-ink disabled:opacity-40"
          >
            Cancel
          </button>

          {wrongNetwork ? (
            <button
              type="button"
              onClick={() => switchChain({ chainId: CHAIN_ID })}
              disabled={switching}
              className="border border-ink bg-ink px-4 py-2 text-xs font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink disabled:opacity-50"
            >
              {switching ? "Switching..." : `Switch to ${CHAIN_NAME}`}
            </button>
          ) : (
            <button
              type="button"
              onClick={onConfirm}
              disabled={submitting}
              className="border border-ink bg-ink px-4 py-2 text-xs font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink disabled:opacity-50"
            >
              {submitting ? "Waiting for wallet..." : confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
