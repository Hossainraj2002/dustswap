"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { TokenLogo } from "@/components/sweep/TokenLogo";
import { SweepModal } from "@/components/sweep/SweepModal";
import { SweepNetworkIcon } from "@/components/sweep/SweepNetworkIcon";
import { type SweepChain } from "@/config/sweepChainConfig";
import {
  type SelectedToken,
  type SwappableToken,
  type Token,
  type UnavailableToken,
} from "@/types/dustsweep";

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5">
      <path
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="m21 21-4.35-4.35M10.8 18a7.2 7.2 0 1 1 0-14.4 7.2 7.2 0 0 1 0 14.4Z"
      />
    </svg>
  );
}

function tokenMatchesSearch(token: Token, query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;

  return (
    token.symbol.toLowerCase().includes(normalized) ||
    token.name.toLowerCase().includes(normalized) ||
    token.address.toLowerCase().includes(normalized)
  );
}

function reasonText(reason: UnavailableToken["reason"]) {
  if (reason === "NO_LIQUIDITY") return "No liquidity";
  if (reason === "NOT_WHITELISTED") return "Not whitelisted";
  if (reason === "BALANCE_CHANGED") return "Balance changed";
  if (reason === "CANT_TRANSFER") return "Can't transfer";
  if (reason === "QUOTE_FAILED") return "Quote failed";
  if (reason === "NATIVE_WRAP_REQUIRED") return "Wrap to WETH required";
  if (reason === "NATIVE_GAS_INPUT_UNSUPPORTED") return "Keep for network gas";
  if (reason === "OUTPUT_ASSET") return "Output asset";
  if (reason === "UNKNOWN_PRICE") return "No price";
  if (reason === "SPAM_OR_DENYLISTED") return "Blocked token";
  return "Below threshold";
}

function fmtBalance(value: string | undefined) {
  const num = Number(value || "0");
  if (!Number.isFinite(num) || num === 0) return "";
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(2)}K`;
  if (num >= 1) return num.toLocaleString(undefined, { maximumFractionDigits: 6 });
  if (num >= 0.001) return num.toPrecision(6);
  return num.toExponential(2);
}

function fmtUSD(value: number | undefined) {
  const v = value ?? 0;
  if (v >= 1000) return `$${(v / 1000).toFixed(1)}K`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  if (v >= 0.01) return `$${v.toFixed(2)}`;
  if (v > 0) return "<$0.01";
  return "";
}

function discoveryBadge(token: Token, mutedReason?: string) {
  if (mutedReason) return mutedReason;
  if (token.name && token.name !== token.symbol) return token.name;
  if (token.status === "LIQUIDITY_PENDING") return "Quote pending";
  if (token.status === "PRICED") return token.priceConfidence === "HIGH" ? "High confidence" : "Priced";
  if (token.status === "UNKNOWN_PRICE") return "No price";
  if (token.status === "HIDDEN") return "Hidden";
  if (token.status === "SPAM") return "Blocked";
  return token.name;
}

// Small confidence dot colour, mirroring discoveryBadge. Hidden when muted.
function confidenceDot(token: Token, mutedReason?: string) {
  if (mutedReason) return null;
  if (token.status === "PRICED") {
    return token.priceConfidence === "HIGH" ? "bg-[#157347]" : "bg-[#1B4BFF]";
  }
  if (token.status === "LIQUIDITY_PENDING") return "bg-[#102A7A]";
  if (token.status === "UNKNOWN_PRICE" || token.status === "HIDDEN") return "bg-[#C5BBAE] dark:bg-[#433E35]";
  if (token.status === "SPAM") return "bg-[#B42318]";
  return "bg-[#C5BBAE] dark:bg-[#433E35]";
}

function NetworkRow({
  chains,
  activeChainId,
  onChainChange,
  disabled,
}: {
  chains: SweepChain[];
  activeChainId: number;
  onChainChange: (chainId: number) => void;
  disabled?: boolean;
}) {
  const activeButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeChainId]);

  return (
    <div role="group" aria-label="Sweep network" className="flex w-full min-w-0 items-center gap-2 overflow-x-auto py-1">
      {chains.map((chain) => {
        const active = chain.id === activeChainId;
        return (
          <button
            ref={active ? activeButtonRef : undefined}
            key={chain.id}
            type="button"
            aria-label={`${chain.label} network`}
            title={chain.label}
            aria-pressed={active}
            disabled={disabled && !active}
            onClick={() => {
              if (!active) onChainChange(chain.id);
            }}
            className={cx(
              "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4BFF] focus-visible:ring-offset-2 disabled:opacity-50 dark:focus-visible:ring-offset-[#1A1815]",
              active
                ? "border-[1.5px] border-[#1B4BFF] bg-[#E8EEFF] font-bold text-[#161513] dark:border-[#4F7BFF] dark:bg-[#172554]/55 dark:text-[#F4EFE6]"
                : "border border-[#DDD5C7] bg-[#FCFBF8] font-semibold text-[#57524A] hover:border-[#1B4BFF] hover:text-[#161513] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC] dark:hover:text-[#F4EFE6]",
            )}
          >
            <SweepNetworkIcon chainId={chain.id} decorative />
          </button>
        );
      })}
    </div>
  );
}

function AssetRow({
  token,
  selected,
  disabled,
  mutedReason,
  multi,
  chainId,
  onClick,
}: {
  token: Token & Partial<Pick<SwappableToken, "balanceFormatted" | "valueUSD">>;
  selected?: boolean;
  disabled?: boolean;
  mutedReason?: string;
  multi?: boolean;
  chainId?: number;
  onClick?: () => void;
}) {
  const balance = fmtBalance(token.balanceFormatted);
  const usd = fmtUSD(token.valueUSD);
  const subtitle = discoveryBadge(token, mutedReason);
  const dot = confidenceDot(token, mutedReason);

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={mutedReason}
      className={cx(
        "group flex min-h-[60px] w-full items-center justify-between gap-3 rounded-[12px] px-2.5 py-2 text-left transition",
        selected && "bg-[#E8EEFF]/75 ring-1 ring-[#1B4BFF]/40 dark:bg-[#172554]/50 dark:ring-[#4F7BFF]/45",
        !selected && !disabled && "hover:bg-[#EFE9DC]/65 dark:hover:bg-[#23201B]",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <span className="flex min-w-0 items-center gap-3">
        <TokenLogo token={token} size="md" muted={disabled} chainId={chainId} />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-bold text-slate-900 dark:text-white">{token.symbol}</span>
          <span className="flex items-center gap-1.5">
            {dot ? <span className={cx("h-1.5 w-1.5 shrink-0 rounded-full", dot)} /> : null}
            <span className="block truncate text-[13px] text-slate-500 dark:text-slate-400">{subtitle}</span>
          </span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2.5">
        <span className="text-right">
          <span className="block font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{balance}</span>
          <span className="block text-xs text-slate-400 dark:text-slate-500">{usd}</span>
        </span>
        {multi && !disabled ? (
          <span
            className={cx(
              "flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition",
              selected
                ? "border-[#1B4BFF] bg-[#1B4BFF] text-white dark:border-[#4F7BFF] dark:bg-[#4F7BFF]"
                : "border-[#C5BBAE] text-transparent group-hover:border-[#1B4BFF] dark:border-[#433E35]",
            )}
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 13l4 4L19 7" />
            </svg>
          </span>
        ) : null}
      </span>
    </button>
  );
}

function SkeletonRow() {
  return (
    <div className="flex items-center justify-between gap-3 px-2.5 py-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="sweep-skel h-9 w-9 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <span className="sweep-skel block h-3 w-1/3 rounded" />
          <span className="sweep-skel mt-2 block h-2.5 w-1/2 rounded" />
        </div>
      </div>
      <div className="text-right">
        <span className="sweep-skel ml-auto block h-3 w-12 rounded" />
        <span className="sweep-skel ml-auto mt-2 block h-2.5 w-8 rounded" />
      </div>
    </div>
  );
}

export function TokenSelectModal({
  isOpen,
  mode,
  title,
  swappableTokens,
  unavailableTokens,
  selectedTokens,
  outputTokens,
  selectedOutputToken,
  discoveredCount,
  isScanning,
  onSelectToken,
  onRemoveToken,
  onSelectOutputToken,
  onSelectAll,
  onClose,
  routeMaxCap,
  enabledChains,
  chainId,
  onChainChange,
  chainChangeDisabled,
}: {
  isOpen: boolean;
  mode: "multi" | "single";
  title: string;
  swappableTokens: SwappableToken[];
  unavailableTokens: UnavailableToken[];
  selectedTokens: SelectedToken[];
  outputTokens: Token[];
  selectedOutputToken: Token | null;
  discoveredCount?: number;
  isScanning?: boolean;
  onSelectToken: (token: SwappableToken) => void;
  onRemoveToken: (address: string) => void;
  onSelectOutputToken: (token: Token) => void;
  onSelectAll: () => void;
  onClose: () => void;
  routeMaxCap: number;
  enabledChains: SweepChain[];
  chainId: number;
  onChainChange: (chainId: number) => void;
  chainChangeDisabled?: boolean;
}) {
  const activeChain = enabledChains.find((chain) => chain.id === chainId) ?? enabledChains[0];
  const [query, setQuery] = useState("");
  const selectedSet = useMemo(
    () => new Set(selectedTokens.map((token) => token.address.toLowerCase())),
    [selectedTokens],
  );
  // At the per-wallet selection ceiling: block selecting NEW tokens (already-selected rows
  // stay clickable so the user can still deselect). routeMaxCap already reflects the
  // wallet-specific limit from the hook.
  const atSelectionCap = mode === "multi" && selectedTokens.length >= routeMaxCap;

  const disabledOutputToken =
    mode === "multi" &&
    selectedOutputToken &&
    !selectedOutputToken.isNative &&
    tokenMatchesSearch(selectedOutputToken, query)
      ? selectedOutputToken
      : null;
  const disabledOutputAddress = disabledOutputToken?.address.toLowerCase() ?? null;

  const visibleSwappable = useMemo(
    () =>
      swappableTokens
        .filter(
          (token) =>
            tokenMatchesSearch(token, query) &&
            token.address.toLowerCase() !== disabledOutputAddress,
        )
        .sort((a, b) => (b.valueUSD ?? 0) - (a.valueUSD ?? 0)),
    [disabledOutputAddress, query, swappableTokens],
  );
  const visibleOutputTokens = useMemo(
    () => outputTokens.filter((token) => tokenMatchesSearch(token, query)),
    [outputTokens, query],
  );
  const visibleUnavailable = useMemo(
    () =>
      unavailableTokens.filter(
        (token) =>
          tokenMatchesSearch(token, query) &&
          token.address.toLowerCase() !== disabledOutputAddress,
      ),
    [disabledOutputAddress, query, unavailableTokens],
  );
  const visibleDiscoveredCount =
    visibleSwappable.length + visibleUnavailable.length + (disabledOutputToken ? 1 : 0);
  const walletBalanceCount = Math.max(discoveredCount ?? 0, visibleDiscoveredCount);
  const discoveryLabel = isScanning
    ? walletBalanceCount > 0
      ? `scanning ${walletBalanceCount} balances`
      : "scanning balances"
    : `${walletBalanceCount} balances scanned`;

  if (!isOpen) return null;

  return (
    <SweepModal onClose={onClose} label={title}>
      <div className="flex max-h-[86dvh] w-full max-w-[540px] flex-col rounded-[24px] border border-[#DDD5C7] bg-[#FCFBF8] shadow-[0_3px_0_#DDD5C7,0_26px_70px_rgba(22,21,19,0.22)] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-[0_30px_90px_rgba(0,0,0,0.5)]">
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <h2 className="font-editorial text-2xl font-medium tracking-[-0.02em] text-[#161513] dark:text-[#F4EFE6]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-[11px] text-[#7C756B] transition hover:bg-[#EFE9DC] hover:text-[#161513] dark:hover:bg-[#23201B] dark:hover:text-[#F4EFE6]"
            aria-label="Close token selector"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 pb-5">
          <div className="relative">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search for a token or paste address"
              className="h-11 w-full rounded-[12px] border border-[#DDD5C7] bg-[#F4EFE6] px-4 pr-11 text-base text-[#161513] outline-none transition placeholder:text-[#7C756B] focus:border-[#1B4BFF] focus:bg-[#FCFBF8] focus:ring-2 focus:ring-[#1B4BFF]/15 dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#F4EFE6] dark:focus:bg-[#1A1815]"
            />
            <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400">
              <SearchIcon />
            </span>
          </div>

          <NetworkRow
            chains={enabledChains}
            activeChainId={chainId}
            onChainChange={onChainChange}
            disabled={isScanning || chainChangeDisabled}
          />

          {mode === "single" ? (
            <div>
              <p className="mb-2 text-[13px] font-semibold text-slate-500 dark:text-slate-400">Popular tokens</p>
              <div className="flex flex-wrap gap-2">
                {visibleOutputTokens.slice(0, 5).map((token) => (
                  <button
                    key={token.address}
                    type="button"
                    onClick={() => {
                      onSelectOutputToken(token);
                      onClose();
                    }}
                    className={cx(
                      "inline-flex min-h-[36px] items-center gap-1.5 rounded-[11px] border px-3 text-sm font-bold transition",
                      selectedOutputToken?.address.toLowerCase() === token.address.toLowerCase()
                        ? "border-[#1B4BFF] bg-[#E8EEFF] text-[#1B4BFF] dark:border-[#4F7BFF] dark:bg-[#172554]/55 dark:text-[#7FA2FF]"
                        : "sweep-chip text-[#161513] hover:border-[#1B4BFF] dark:text-[#F4EFE6]",
                    )}
                  >
                    <TokenLogo token={token} size="sm" chainId={chainId} />
                    {token.symbol}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-[13px] font-semibold text-slate-500 dark:text-slate-400">
                {mode === "single" ? "Your tokens" : activeChain?.label ?? "Base"}
                {mode === "multi" ? (
                  <span className="ml-2 text-xs font-normal text-slate-400 dark:text-slate-500">
                    {visibleSwappable.length} sweepable / {discoveryLabel}
                  </span>
                ) : null}
              </p>
              {mode === "multi" && atSelectionCap ? (
                <span className="rounded-[9px] bg-[#E8EEFF] px-2 py-1 text-xs font-semibold text-[#102A7A] dark:bg-[#172554] dark:text-[#BFD1FF]">
                  Max {routeMaxCap} reached
                </span>
              ) : mode === "multi" && visibleSwappable.length > 0 ? (
                <button
                  type="button"
                  onClick={onSelectAll}
                  className="min-h-0 rounded-[9px] px-2 py-1 text-sm font-bold text-[#1B4BFF] transition hover:bg-[#E8EEFF] dark:text-[#7FA2FF] dark:hover:bg-[#172554]/55"
                >
                  Select all
                </button>
              ) : null}
            </div>

            <div className="space-y-0.5">
              {disabledOutputToken ? (
                <AssetRow
                  token={disabledOutputToken}
                  disabled
                  mutedReason="Selected output token"
                  chainId={chainId}
                />
              ) : null}

              {(mode === "single" ? visibleOutputTokens : visibleSwappable).map((token) => {
                const selected =
                  mode === "single"
                    ? selectedOutputToken?.address.toLowerCase() === token.address.toLowerCase()
                    : selectedSet.has(token.address.toLowerCase());
                // At the cap, only NEW (unselected) tokens are blocked — selected rows stay
                // tappable so the user can still deselect to make room.
                const rowDisabled = !selected && atSelectionCap;

                return (
                  <AssetRow
                    key={token.address}
                    token={token}
                    selected={selected}
                    multi={mode === "multi"}
                    disabled={rowDisabled}
                    chainId={chainId}
                    onClick={() => {
                      if (mode === "single") {
                        onSelectOutputToken(token);
                        onClose();
                      } else {
                        if (selected) {
                          onRemoveToken(token.address);
                        } else {
                          if (rowDisabled) return;
                          onSelectToken(token as SwappableToken);
                        }
                      }
                    }}
                  />
                );
              })}

              {mode === "multi" && visibleUnavailable.length > 0 ? (
                <div className="pt-3">
                  <div className="mb-2">
                    <p className="text-[13px] font-semibold text-slate-500 dark:text-slate-400">
                      Hidden / unavailable
                      <span className="ml-2 text-xs font-normal text-slate-400 dark:text-slate-500">{visibleUnavailable.length} tokens</span>
                    </p>
                    <p className="text-xs text-slate-400 dark:text-slate-500">
                      Below $0.01, no price, output assets, native {activeChain?.chain.nativeCurrency.symbol ?? "ETH"}, or risk-filtered.
                    </p>
                  </div>
                  <div className="space-y-0.5">
                    {visibleUnavailable.map((token) => (
                      <AssetRow
                        key={token.address}
                        token={token}
                        disabled
                        mutedReason={reasonText(token.reason)}
                        chainId={chainId}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {visibleSwappable.length === 0 && visibleUnavailable.length === 0 && mode === "multi" ? (
                isScanning && !query.trim() ? (
                  <div className="space-y-0.5">
                    {Array.from({ length: 6 }).map((_, index) => (
                      <SkeletonRow key={index} />
                    ))}
                  </div>
                ) : (
                  <div className="rounded-[14px] border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                    No tokens found
                  </div>
                )
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </SweepModal>
  );
}
