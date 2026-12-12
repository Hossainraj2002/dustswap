"use client";

import { useState } from "react";
import { formatUnits } from "viem";
import { BASE_CHAIN_ID, getSweepChain } from "@/config/sweepChainConfig";
import {
  type DustSweepQuoteResponse,
  type DustSweepRoute,
  type SelectedToken,
  type Token,
} from "@/types/dustsweep";

const MAX_VISIBLE_ROUTES = 5;

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

// The router totals deliberately EXCLUDE the WETH→ETH unwrap (1:1, fee-free, wallet-side) —
// add it back for everything the user reads as "what I receive".
function getUnwrapAmountRaw(quote: DustSweepQuoteResponse): bigint {
  try {
    return quote.wethUnwrap ? BigInt(quote.wethUnwrap.amount) : 0n;
  } catch {
    return 0n;
  }
}

function formatOutput(quote: DustSweepQuoteResponse, tokenOut: Token | null) {
  if (!tokenOut) return "0";
  try {
    const routerOut = BigInt(quote.netEstimatedOut || quote.totalEstimatedOut || "0");
    const value = formatUnits(routerOut + getUnwrapAmountRaw(quote), tokenOut.decimals);
    const num = Number(value);
    return Number.isFinite(num)
      ? num.toLocaleString(undefined, { maximumFractionDigits: 6 })
      : value;
  } catch {
    return "0";
  }
}

function formatUsd(value: number) {
  if (value > 0 && value < 0.01) return "<$0.01";
  return `$${value.toFixed(2)}`;
}

const GENERIC_DEX_ICON = "/dex/generic.svg";

// The API emits human-readable dexNames ("Uniswap V3", "Aerodrome via WETH",
// "Aerodrome Slipstream (ts 200)", "PancakeSwap V3", "0x Aggregator", ...) while
// internal constants use UPPER_SNAKE ("UNISWAP_V3"). Match by brand substring so
// every variant resolves to the official logo.
function getDexIcon(dexName: string) {
  const name = dexName.toUpperCase();
  // QuickSwap (Algebra) must be matched before any generic "SWAP"/aggregator fallthrough.
  if (name.includes("QUICKSWAP") || name.includes("ALGEBRA")) return "/dex/quickswap.png";
  if (name.includes("UNISWAP") || name.includes("UNI ")) return "/dex/uniswap.png";
  // SushiSwap is a native source on BOTH Ethereum and Arbitrum ("SushiSwap", "SushiSwap via WETH").
  // Without this it fell through to the generic icon on every Sushi route.
  if (name.includes("SUSHI")) return "/dex/sushiswap.png";
  if (name.includes("VELODROME")) return "/dex/velodrome.svg";
  if (name.includes("AERODROME") || name.includes("AERO ")) return "/dex/aerodrome.png";
  if (name.includes("PANCAKE") || name.includes("CAKE")) return "/dex/pancakeswap.png";
  if (name.includes("BISWAP")) return "/dex/biswap.png";
  if (name.includes("BASESWAP")) return "/dex/baseswap.png";
  if (name.includes("ALIEN")) return "/dex/alienbase.png";
  if (name.includes("DACKIE")) return "/dex/dackieswap.png";
  if (name.includes("LI.FI") || name.includes("LIFI")) return "/dex/lifi.png";
  if (name.includes("OPENOCEAN")) return "/dex/openocean.png";
  if (name.includes("KYBER")) return "/dex/kyberswap.png";
  if (name.includes("HYDREX")) return "/dex/hydrex.png";
  if (name.startsWith("0X")) return "/dex/zerox.png";
  // Wrapped-native passthrough legs ("WBNB → BNB", "WETH → ETH"). These run LAST so a branded
  // route that merely hops through the wrapped native ("Aerodrome via WETH", "Uniswap V3 via WETH")
  // is already resolved to its own DEX logo above and never reaches here. Matching on the arrow
  // keeps it to genuine passthrough legs. Covers Ethereum, Robinhood and Arbitrum, which all
  // settle native ETH — previously only BSC's leg had a real mark.
  if (name.includes("→ ETH")) return "/dex/eth.png";
  // BSC passthrough leg ("WBNB → BNB") — real BNB mark instead of the generic icon.
  if (name.includes("WBNB") || name.includes("BNB")) return "/dex/bnb.png";
  return GENERIC_DEX_ICON;
}

function formatDexName(dexName: string) {
  const name = dexName.toUpperCase();
  if (name.includes("QUICKSWAP") || name.includes("ALGEBRA")) return "QuickSwap";
  if (name.includes("UNISWAP")) {
    if (name.includes("V4")) return "Uniswap V4";
    if (name.includes("V3")) return "Uniswap V3";
    return "Uniswap";
  }
  if (name.includes("AERODROME")) {
    return name.includes("SLIPSTREAM") ? "Aerodrome CL" : "Aerodrome";
  }
  if (name.includes("VELODROME")) {
    return name.includes("SLIPSTREAM") ? "Velodrome CL" : "Velodrome";
  }
  if (name.includes("PANCAKE") || name.includes("CAKE")) return "PancakeSwap";
  if (name.includes("BISWAP")) return "Biswap";
  if (name.includes("BASESWAP")) return "BaseSwap";
  if (name.includes("ALIEN")) return "AlienBase";
  if (name.includes("DACKIE")) return "DackieSwap";
  if (name.includes("LI.FI") || name.includes("LIFI")) return "LI.FI";
  if (name.includes("OPENOCEAN")) return "OpenOcean";
  if (name.includes("KYBER")) return "KyberSwap";
  if (name.includes("HYDREX")) return "Hydrex";
  if (name.startsWith("0X")) return "0x";
  return dexName.replace(/_/g, " ");
}

function BoltIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4">
      <path fill="currentColor" d="M13.2 2 4.8 13.1h6.1L9.8 22l8.8-12h-6.3L13.2 2Z" />
    </svg>
  );
}

function GasIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3 w-3">
      <path
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M3 20V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3.5l2 1V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm4-10h6M7 14h4"
      />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3 w-3">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <path fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 7v5l3 3" />
    </svg>
  );
}

function TinyArrow() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3 w-3 shrink-0 text-slate-300 dark:text-slate-600">
      <path d="M5 12h13m-5-6 6 6-6 6" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
    </svg>
  );
}

// Tiny round token icon with a letter fallback — TokenLogo's smallest size is
// too bulky for the compact route pills.
function MiniTokenIcon({
  token,
  className = "h-5 w-5",
}: {
  token: Pick<Token, "symbol" | "logoURI">;
  className?: string;
}) {
  if (token.logoURI) {
    return (
      <img
        src={token.logoURI}
        alt={token.symbol}
        className={cx("shrink-0 rounded-full bg-white object-cover dark:bg-white", className)}
      />
    );
  }
  return (
    <span
      className={cx(
        "flex shrink-0 items-center justify-center rounded-full bg-slate-200 text-[9px] font-bold text-slate-600",
        className,
      )}
    >
      {token.symbol?.slice(0, 1) || "?"}
    </span>
  );
}

function RoutePill({ token, route }: { token: SelectedToken; route: DustSweepRoute }) {
  const dexLabel = formatDexName(route.dexName);
  return (
    <div
      className="flex min-w-0 items-center gap-1 rounded-full border border-slate-100 bg-slate-50 py-1 pl-1 pr-1 sm:gap-1.5 dark:border-white/10 dark:bg-white/[0.04]"
      title={`${token.symbol} via ${dexLabel}`}
    >
      <MiniTokenIcon token={token} />
      <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-slate-800 dark:text-slate-200">
        {token.symbol}
      </span>
      {/* The connector arrow only fits once pills are wider than ~110px. */}
      <span className="hidden shrink-0 sm:block">
        <TinyArrow />
      </span>
      <img
        src={getDexIcon(route.dexName)}
        alt={dexLabel}
        className="h-5 w-5 shrink-0 rounded-full bg-white object-contain p-px shadow-sm ring-1 ring-[#DDD5C7] dark:bg-white dark:ring-[#2E2A24]"
      />
    </div>
  );
}

export function RouteDisplay({
  quote,
  tokenOut,
  selectedTokens,
  chainId,
}: {
  quote: DustSweepQuoteResponse | null;
  tokenOut: Token | null;
  selectedTokens: SelectedToken[];
  chainId?: number;
}) {
  const [expanded, setExpanded] = useState(false);

  if (!quote || !tokenOut) return null;

  const routeItems = quote.routes
    .map((route) => ({
      route,
      token: selectedTokens.find((item) => item.address.toLowerCase() === route.tokenIn.toLowerCase()),
    }))
    .filter((item): item is { route: DustSweepRoute; token: SelectedToken } => Boolean(item.token));

  // WETH → ETH unwrap: shown as its own pill (1:1, fee-free, executed as a direct
  // WETH.withdraw from the user's wallet — not a router route). Resolve the active chain's
  // wrapped native address so non-Base chains (and Arc's bridged WETH) never match Base WETH.
  const activeChainWeth = getSweepChain(chainId ?? quote.chainId ?? BASE_CHAIN_ID).weth;
  const unwrapToken = quote.wethUnwrap
    ? selectedTokens.find((item) => item.address.toLowerCase() === activeChainWeth.toLowerCase())
    : undefined;
  if (unwrapToken && quote.wethUnwrap) {
    routeItems.push({
      token: unwrapToken,
      route: {
        tokenIn: unwrapToken.address,
        amountIn: quote.wethUnwrap.amount,
        amountOutMin: quote.wethUnwrap.amount,
        estimatedOut: quote.wethUnwrap.amount,
        dex: -1,
        dexName: "Unwrap",
        dexData: "0x",
        priceImpactBps: 0,
        priceImpactKnown: true,
      },
    });
  }
  const visibleItems = expanded ? routeItems : routeItems.slice(0, MAX_VISIBLE_ROUTES);
  const remainder = routeItems.length - visibleItems.length;

  // Providers ranked by how many tokens they route, for the footer summary.
  // Group by cleaned brand name so "Uniswap V3" and "Uniswap V3 via WETH"
  // count as one provider.
  const dexCounts = new Map<string, number>();
  for (const route of quote.routes) {
    const brand = formatDexName(route.dexName);
    dexCounts.set(brand, (dexCounts.get(brand) || 0) + 1);
  }
  if (unwrapToken) dexCounts.set("Unwrap", 1);
  const routedCount = quote.routes.length + (unwrapToken ? 1 : 0);
  const rankedDexes = [...dexCounts.entries()].sort((a, b) => b[1] - a[1]);
  const providerCount = rankedDexes.length || 1;
  const namedDexes = rankedDexes.slice(0, 2);
  const extraDexCount = rankedDexes.length - namedDexes.length;
  const dexSummary =
    namedDexes.map(([brand, count]) => `${brand}${count > 1 ? ` ×${count}` : ""}`).join(" · ") +
    (extraDexCount > 0 ? ` +${extraDexCount}` : "");

  return (
    <div className="overflow-hidden rounded-[16px] border border-[#C9D6FF] bg-[#FCFBF8] shadow-[0_2px_0_#DDD5C7] dark:border-[#4F7BFF]/25 dark:bg-[#1A1815] dark:shadow-none">
      {/* ── Header: title + meta on the left, estimated output on the right ── */}
      <div className="flex items-start justify-between gap-3 px-3.5 pt-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] dark:bg-[#4F7BFF]">
            <BoltIcon />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white">Smart routing</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span>
                {routedCount}/{selectedTokens.length} tokens
              </span>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <span>
                {providerCount} provider{providerCount === 1 ? "" : "s"}
              </span>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <span className="inline-flex items-center gap-1">
                <GasIcon />~{formatUsd(quote.gasEstimateUSD)}
              </span>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <span className="inline-flex items-center gap-1">
                <ClockIcon />
                ~2s
              </span>
            </div>
          </div>
        </div>

        <div className="shrink-0 text-right">
          <p className="font-mono text-base font-bold leading-tight tabular-nums text-slate-900 dark:text-white">
            {formatOutput(quote, tokenOut)} {tokenOut.symbol}
          </p>
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            ~$
            {(
              (quote.netEstimatedOutUSD ?? quote.totalEstimatedOutUSD) +
              (quote.wethUnwrap?.valueUSD ?? 0)
            ).toFixed(2)}
          </p>
        </div>
      </div>

      {/* ── Compact route grid: token → official DEX logo, 3 per row ── */}
      <div className="grid grid-cols-3 gap-1.5 px-3.5 py-3">
        {visibleItems.map(({ token, route }) => (
          <RoutePill key={token.address} token={token} route={route} />
        ))}
        {remainder > 0 ? (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="flex items-center justify-center rounded-full border border-dashed border-blue-200 bg-blue-50/50 px-2 py-1 text-[11px] font-bold text-blue-600 transition hover:border-blue-300 hover:bg-blue-50 dark:border-blue-400/25 dark:bg-blue-400/5 dark:text-blue-300 dark:hover:bg-blue-400/10"
          >
            +{remainder} more
          </button>
        ) : null}
        {expanded && routeItems.length > MAX_VISIBLE_ROUTES ? (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="flex items-center justify-center rounded-full border border-dashed border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-400 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-600 dark:border-white/10 dark:hover:bg-white/5"
          >
            Show less
          </button>
        ) : null}
      </div>

      {/* ── Footer: providers used → output token ── */}
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/80 px-3.5 py-2.5 dark:border-white/5 dark:bg-white/[0.02]">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex shrink-0 -space-x-1.5">
            {/* Dedupe by icon: Aerodrome classic + Slipstream share one brand logo. */}
            {[...new Set(rankedDexes.map(([dexName]) => getDexIcon(dexName)))]
              .slice(0, 4)
              .map((icon) => (
                <img
                  key={icon}
                  src={icon}
                  alt=""
                  className="h-5 w-5 rounded-full border-2 border-[#FCFBF8] bg-white object-contain shadow-sm dark:border-[#1A1815] dark:bg-white"
                />
              ))}
          </div>
          <span className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">via {dexSummary}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <TinyArrow />
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 py-1 pl-1 pr-2.5 text-white shadow-sm dark:bg-white/10">
            <MiniTokenIcon token={tokenOut} />
            <span className="text-xs font-bold">{tokenOut.symbol}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
