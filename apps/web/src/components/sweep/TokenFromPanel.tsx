"use client";

import { useState } from "react";
import { TokenLogo } from "@/components/sweep/TokenLogo";
import { type SelectedToken } from "@/types/dustsweep";

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function formatAmount(value: string) {
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) return "0";
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 10_000) return num.toLocaleString(undefined, { maximumFractionDigits: 0 });
  if (num >= 1) return num.toLocaleString(undefined, { maximumFractionDigits: 4 });
  if (num >= 0.001) return num.toPrecision(4);
  return num.toExponential(2);
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[18px] w-[18px]">
      <path
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="M12 8.3a3.7 3.7 0 1 1 0 7.4 3.7 3.7 0 0 1 0-7.4Zm7.2 4.9a7.8 7.8 0 0 0 .05-1.2l2-1.55-2-3.46-2.42.98a8.2 8.2 0 0 0-1.04-.6L15.43 4h-4l-.36 3.36c-.37.17-.72.37-1.05.6L7.6 6.99l-2 3.46L7.6 12a8.03 8.03 0 0 0 0 1.2l-2 1.55 2 3.46 2.42-.98c.33.23.68.43 1.05.6l.36 3.36h4l.36-3.36c.36-.17.71-.37 1.04-.6l2.42.98 2-3.46-2.05-1.55Z"
      />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4">
      <path
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M12 5v14M5 12h14"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5">
      <path
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.2"
        d="M6 6l12 12M18 6 6 18"
      />
    </svg>
  );
}

export function TokenFromPanel({
  selectedTokens,
  onRemove,
  onClearAll,
  onAddMore,
  autoMode,
  onToggleAuto,
  onOpenSettings,
  routeMaxCap,
  failedTokenAddresses,
  chainId,
}: {
  selectedTokens: SelectedToken[];
  onRemove: (address: string) => void;
  onClearAll: () => void;
  onAddMore: () => void;
  autoMode: boolean;
  onToggleAuto: () => void;
  onOpenSettings: () => void;
  routeMaxCap: number;
  failedTokenAddresses: string[];
  chainId?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const failedSet = new Set(failedTokenAddresses.map((address) => address.toLowerCase()));
  const sorted = [...selectedTokens].sort((a, b) => (b.valueUSD ?? 0) - (a.valueUSD ?? 0));

  // Collapsed view shows 5 chips + a "+N more" tile (a 2x3 grid). Expanding
  // reveals every selected token, always 3 per row.
  const COLLAPSED_LIMIT = 5;
  const canCollapse = sorted.length > 6;
  const showMore = canCollapse && !expanded;
  const visibleTokens = showMore ? sorted.slice(0, COLLAPSED_LIMIT) : sorted;
  const moreCount = sorted.length - COLLAPSED_LIMIT;

  return (
    <section className="sweep-well p-3">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-slate-400 dark:text-slate-500">
          Sweep from
        </p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onClearAll}
            disabled={selectedTokens.length === 0}
            className="min-h-0 rounded-[9px] px-2 py-1 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={onToggleAuto}
            className={cx(
              "min-h-0 rounded-[9px] px-2.5 py-1 text-xs font-bold transition",
              autoMode
                ? "bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] dark:bg-[#4F7BFF]"
                : "text-[#1B4BFF] hover:bg-[#E8EEFF] dark:text-[#9BB6FF] dark:hover:bg-[#4F7BFF]/15",
            )}
          >
            Auto
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex h-7 w-7 items-center justify-center rounded-[9px] text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            aria-label="Sweep settings"
            title="Settings"
          >
            <SettingsIcon />
          </button>
        </div>
      </div>

      {sorted.length === 0 ? (
        <div className="flex min-h-[64px] items-center justify-between gap-2.5 rounded-[14px] border border-dashed border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] px-3 py-3 sm:gap-3 sm:px-3.5">
          <div className="min-w-0">
            <p className="font-mono text-[26px] font-bold leading-none tabular-nums text-[var(--ds-text-primary)]">0</p>
            <p className="mt-1.5 text-[12.5px] leading-snug text-[var(--ds-text-muted)] sm:text-[13px]">
              Select tokens or use Auto
            </p>
          </div>
          <button
            type="button"
            onClick={onAddMore}
            className="sweep-select inline-flex h-11 shrink-0 items-center gap-1.5 px-3 text-[13px] font-semibold text-[#1B4BFF] dark:text-[#9BB6FF] sm:gap-2 sm:px-3.5 sm:text-sm"
          >
            <PlusIcon />
            Select tokens
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            {visibleTokens.map((token) => {
              const failed = failedSet.has(token.address.toLowerCase());
              const tokenLabel =
                token.name && token.name !== token.symbol
                  ? `${token.symbol} - ${token.name}`
                  : token.symbol;

              return (
                <div
                  key={token.address}
                  className={cx(
                    "flex h-11 w-full items-center gap-1.5 rounded-[11px] pl-1.5 pr-0.5 text-left",
                    failed
                      ? "border border-red-200 bg-red-50 text-red-800 dark:border-red-400/30 dark:bg-red-400/10"
                      : "sweep-chip text-slate-900 dark:text-white",
                  )}
                  title={failed ? `${tokenLabel} has no current route` : tokenLabel}
                >
                  <TokenLogo token={token} size="sm" muted={failed} chainId={chainId} />
                  <div className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-[13px] font-semibold tabular-nums">
                      {formatAmount(token.balanceFormatted)}
                    </span>
                    <span className="block truncate text-[10px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                      {token.symbol}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemove(token.address)}
                    className={cx(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] transition",
                      failed
                        ? "text-red-400 hover:bg-red-100 hover:text-red-700 dark:hover:bg-red-400/20"
                        : "text-slate-300 hover:bg-slate-100 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-white/10 dark:hover:text-white",
                    )}
                    aria-label={`Remove ${token.symbol}`}
                  >
                    <CloseIcon />
                  </button>
                </div>
              );
            })}

            {showMore ? (
              <button
                type="button"
                onClick={() => setExpanded(true)}
                aria-label={`Show ${moreCount} more tokens`}
                className="flex h-11 w-full items-center justify-center gap-1 rounded-[11px] border border-dashed border-[#1B4BFF]/40 bg-[#E8EEFF]/60 text-[#1B4BFF] transition hover:border-[#1B4BFF] hover:bg-[#E8EEFF] dark:border-[#4F7BFF]/40 dark:bg-[#4F7BFF]/10 dark:text-[#9BB6FF]"
              >
                <span className="text-[15px] font-extrabold leading-none tabular-nums">+{moreCount}</span>
                <span className="text-[11px] font-bold uppercase tracking-[0.08em]">more</span>
              </button>
            ) : selectedTokens.length < routeMaxCap ? (
              <button
                type="button"
                onClick={onAddMore}
                className="flex h-11 w-full items-center justify-center gap-1 rounded-[11px] border border-dashed border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] text-xs font-semibold text-[#1B4BFF] transition hover:border-[#1B4BFF] hover:bg-[#E8EEFF]/60 dark:text-[#9BB6FF] dark:hover:bg-[#4F7BFF]/10"
              >
                <PlusIcon />
                Add more
              </button>
            ) : selectedTokens.length > 0 ? (
              <div className="flex h-11 w-full items-center justify-center rounded-[11px] border border-dashed border-amber-200 bg-amber-50/40 text-xs font-semibold text-amber-600 dark:border-amber-400/25 dark:bg-amber-400/[0.06] dark:text-amber-300">
                Max {routeMaxCap} tokens reached
              </div>
            ) : null}
          </div>

          {expanded && canCollapse ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="rounded-[9px] px-3 py-1 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              >
                Show less
              </button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
