import { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { useAccount } from "wagmi";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { shortenAddress } from "../lib/sheet";
import { TyptoMark } from "./TyptoMark";
import { GithubIcon } from "./GithubIcon";
import { LINKS, OPENSEA_ISSUES_URL, OPENSEA_KEYCAP_URL } from "../config";

const NAV_ITEMS = [
  { to: "/", label: "Home" },
  { to: "/sheet", label: "Sheet" },
  { to: "/keycap", label: "Keycap" },
  { to: "/issues", label: "Issues" },
  { to: "/token", label: "$Typto" },
  { to: "/docs", label: "Docs" },
];

const OPENSEA_ITEMS = [
  { label: "Keycap", url: OPENSEA_KEYCAP_URL },
  { label: "Issues", url: OPENSEA_ISSUES_URL },
];

function MonochromeAvatar({ address }: { address: string }) {
  const seed = parseInt(address.slice(2, 10) || "1", 16);
  const blocks = Array.from({ length: 9 }, (_, i) => ((seed >> i) & 1) === 1);
  return (
    <span className="grid h-5 w-5 grid-cols-3 border border-ink bg-paper p-[1px]" aria-hidden="true">
      {blocks.map((filled, idx) => (
        <span key={idx} className={filled ? "bg-ink" : "bg-paper"} />
      ))}
    </span>
  );
}

function OpenSeaEntry({ label, url, onPick }: { label: string; url: string; onPick: () => void }) {
  if (!url) {
    return (
      <span
        aria-disabled="true"
        className="flex cursor-not-allowed items-center justify-between gap-4 px-3 py-2 text-xs text-muted"
      >
        <span>{label}</span>
        <span className="font-mono text-[10px]">At launch</span>
      </span>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onPick}
      className="flex items-center justify-between gap-4 px-3 py-2 text-xs text-ink hover:bg-ink hover:text-paper"
    >
      <span>{label}</span>
      <span className="font-mono text-[10px]" aria-hidden="true">
        Open
      </span>
    </a>
  );
}

function OpenSeaDropdown({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-1 transition-colors duration-150 ${
          compact ? "text-xs" : "text-sm"
        } ${open ? "text-ink" : "text-muted hover:text-ink"}`}
      >
        OpenSea
        <span aria-hidden="true" className="font-mono text-[10px]">
          {open ? "[-]" : "[+]"}
        </span>
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute z-50 mt-2 w-40 border border-ink bg-paper ${
            compact ? "right-0" : "left-1/2 -translate-x-1/2"
          }`}
        >
          {OPENSEA_ITEMS.map((item) => (
            <OpenSeaEntry key={item.label} label={item.label} url={item.url} onPick={() => setOpen(false)} />
          ))}
        </div>
      )}
    </div>
  );
}

export function Navbar() {
  const { address, isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();

  return (
    <header className="sticky top-0 z-40 border-b border-ink bg-paper">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link
          to="/"
          aria-label="Typto home"
          className="flex items-center gap-2.5 font-mono text-base font-bold tracking-[0.18em] text-ink transition-opacity duration-150 hover:opacity-70"
        >
          <TyptoMark className="h-6 w-6" />
          <span>TYPTO</span>
        </Link>

        <nav className="hidden items-center gap-6 md:flex" aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                `text-sm transition-colors duration-150 ${
                  isActive
                    ? "font-semibold text-ink underline decoration-1 underline-offset-4"
                    : "text-muted hover:text-ink"
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
          <OpenSeaDropdown />
        </nav>

        <div className="flex items-stretch gap-2">
          <a
            href={LINKS.github}
            target="_blank"
            rel="noreferrer"
            aria-label="GitHub repository"
            title="GitHub"
            className="flex w-8 items-center justify-center border border-ink bg-paper text-ink transition-colors duration-150 hover:bg-ink hover:text-paper"
          >
            <GithubIcon className="h-4 w-4" />
          </a>
          {isConnected && address ? (
            <Link
              to="/profile"
              className="flex items-center gap-2 border border-ink bg-paper px-3 py-1.5 font-mono text-xs text-ink transition-colors duration-150 hover:bg-ink hover:text-paper"
            >
              <MonochromeAvatar address={address} />
              <span>{shortenAddress(address)}</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => openConnectModal?.()}
              className="border border-ink bg-ink px-3.5 py-1.5 text-xs font-medium text-paper transition-colors duration-150 hover:bg-paper hover:text-ink"
            >
              Connect wallet
            </button>
          )}
        </div>
      </div>

      {/* Mobile navigation strip */}
      <nav
        className="flex items-center justify-between border-t border-hairline px-4 py-2 md:hidden"
        aria-label="Mobile Primary"
      >
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            className={({ isActive }) =>
              `text-xs ${isActive ? "font-semibold text-ink underline underline-offset-4" : "text-muted"}`
            }
          >
            {item.label}
          </NavLink>
        ))}
        <OpenSeaDropdown compact />
      </nav>
    </header>
  );
}
