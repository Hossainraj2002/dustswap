"use client";

import { TokenLogo } from "@/components/sweep/TokenLogo";
import { type UnavailableToken } from "@/types/dustsweep";

function reasonBadge(reason: UnavailableToken["reason"]) {
  if (reason === "NO_LIQUIDITY") return "No liquidity";
  if (reason === "NOT_WHITELISTED") return "Not listed";
  if (reason === "BALANCE_CHANGED") return "Balance changed";
  if (reason === "QUOTE_FAILED") return "No route";
  if (reason === "NATIVE_WRAP_REQUIRED") return "Wrap to WETH";
  if (reason === "NATIVE_GAS_INPUT_UNSUPPORTED") return "Native gas token";
  if (reason === "OUTPUT_ASSET") return "Output asset";
  if (reason === "UNKNOWN_PRICE") return "No price";
  if (reason === "SPAM_OR_DENYLISTED") return "Blocked";
  if (reason === "CANT_TRANSFER") return "Can't transfer";
  return "Too small";
}

function InfoIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3 w-3 shrink-0">
      <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path fill="currentColor" d="M7.25 6.5h1.5v5h-1.5zM7.25 4.5h1.5v1.5h-1.5z" />
    </svg>
  );
}

export function UnavailablePanel({
  tokens,
  onClearAll,
  onRemove,
  chainId,
}: {
  tokens: UnavailableToken[];
  onClearAll: () => void;
  onRemove: (address: string) => void;
  chainId?: number;
}) {
  if (tokens.length === 0) return null;

  return (
    <div className="rounded-[16px] border border-[#DDD5C7] bg-[#FCFBF8] px-3.5 py-3 shadow-[0_2px_0_#DDD5C7] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-semibold text-[#57524A] dark:text-[#BFB8AC]">Hidden or unavailable</h3>
        <button
          type="button"
          onClick={onClearAll}
          className="min-h-0 rounded-[9px] px-2 py-1 text-sm font-bold text-[#1B4BFF] transition hover:bg-[#E8EEFF] dark:text-[#7FA2FF] dark:hover:bg-[#172554]/55"
        >
          Clear all
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {tokens.map((token) => (
          <div
            key={token.address}
            title={reasonBadge(token.reason)}
            className="inline-flex h-[32px] items-center gap-1.5 rounded-[10px] border border-[#DDD5C7] bg-[#EFE9DC] pl-1.5 pr-1 text-sm text-[#57524A] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]"
          >
            <TokenLogo token={token} size="sm" muted chainId={chainId} />
            <span className="font-semibold">{token.symbol}</span>
            <span className="text-[#B42318] dark:text-[#F87171]">
              <InfoIcon />
            </span>
            <button
              type="button"
              onClick={() => onRemove(token.address)}
              className="flex h-6 w-6 items-center justify-center rounded-[8px] text-[#7C756B] transition hover:bg-[#DDD5C7] hover:text-[#161513] dark:hover:bg-[#2E2A24] dark:hover:text-[#F4EFE6]"
              aria-label={`Remove unavailable ${token.symbol}`}
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
