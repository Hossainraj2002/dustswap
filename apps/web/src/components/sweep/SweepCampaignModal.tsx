"use client";

import { useEffect, useRef, useState } from "react";
import { useSignMessage } from "wagmi";
import { SweepModal } from "@/components/sweep/SweepModal";
import type { Hex } from "viem";
import {
  buildCampaignClaimMessage,
  buildPrizeClaimMessage,
  claimCampaignPrize,
  claimCampaignTier,
  formatCampaignPp,
  formatCampaignUsd,
  getCampaignDaysLeft,
  type CampaignStatus,
  type CampaignTierState,
} from "@/lib/sweepCampaign";

function LockIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5" aria-hidden="true">
      <path
        d="M4.5 6.5V5a3.5 3.5 0 1 1 7 0v1.5m-8 0h9a1 1 0 0 1 1 1V13a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5" aria-hidden="true">
      <path
        d="m3.5 8.5 3 3 6-7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Campaign times are always shown in UTC, never the viewer's local timezone.
 * The campaign window is a single global deadline, so every user must read the
 * same clock: a local rendering would show different dates in different
 * countries for the same instant.
 */
function formatUtc(iso: string) {
  return `${new Date(iso).toLocaleString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })} UTC`;
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4">
      <path
        d="M6 6l12 12M18 6 6 18"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
    </svg>
  );
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

function TierRow({
  tier,
  isClaiming,
  payoutsAvailable,
  onClaim,
}: {
  tier: CampaignTierState;
  isClaiming: boolean;
  payoutsAvailable: boolean;
  onClaim: (tier: number) => void;
}) {
  const isPaid = tier.status === "paid";
  const isClaimable = tier.status === "claimable";
  const isProcessing = tier.status === "processing";

  return (
    <div
      className={`flex items-center gap-3 rounded-[14px] border px-3 py-2.5 transition ${
        isPaid
          ? "border-[#B6E2CA] bg-[#DFF2E8]/70 dark:border-[#157347]/40 dark:bg-[#157347]/15"
          : isClaimable
            ? "border-[#1B4BFF]/40 bg-[#E8EEFF]/70 dark:border-[#4F7BFF]/45 dark:bg-[#172554]/50"
            : "border-[#DDD5C7] bg-[#FCFBF8] dark:border-[#2E2A24] dark:bg-[#23201B]"
      }`}
    >
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold ${
          isPaid
            ? "bg-[#157347] text-white"
            : isClaimable
              ? "bg-[#1B4BFF] text-white dark:bg-[#4F7BFF]"
              : "bg-[#EFE9DC] text-[#7C756B] dark:bg-[#1A1815] dark:text-[#8D8579]"
        }`}
      >
        {isPaid ? <CheckIcon /> : tier.tier}
      </span>

      <span className="flex min-w-0 flex-col">
        <span className="text-[13px] font-bold text-slate-900 dark:text-white">
          Sweep {formatCampaignUsd(tier.thresholdUsd)}
        </span>
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Reward: {formatCampaignUsd(tier.rewardUsdc)} USDC
        </span>
      </span>

      <span className="ml-auto shrink-0">
        {isClaimable && !payoutsAvailable ? (
          // Reward delivery is briefly unavailable. Show a calm, neutral state
          // instead of a claim that would fail, and never hint at why.
          <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-700 dark:bg-amber-400/15 dark:text-amber-400">
            Opening soon
          </span>
        ) : isClaimable ? (
          <button
            type="button"
            disabled={isClaiming}
            onClick={() => onClaim(tier.tier)}
            className="sweep-cta inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-[10px] px-3.5 text-[12px] font-bold disabled:opacity-60"
          >
            {isClaiming ? <Spinner /> : null}
            {isClaiming ? "Signing" : `Claim $${tier.rewardUsdc}`}
          </button>
        ) : isProcessing ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8EEFF] px-2.5 py-1 text-[11px] font-bold text-[#1B4BFF] dark:bg-[#172554]/60 dark:text-[#7FA2FF]">
            {payoutsAvailable ? <Spinner /> : null}
            {payoutsAvailable ? "Sending" : "Queued"}
          </span>
        ) : isPaid ? (
          tier.payoutTxHash ? (
            <a
              href={`https://basescan.org/tx/${tier.payoutTxHash}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-400/15 dark:text-emerald-300 dark:hover:bg-emerald-400/25"
            >
              <CheckIcon />
              Paid
            </a>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
              <CheckIcon />
              Paid
            </span>
          )
        ) : tier.status === "failed" ? (
          <span className="inline-flex items-center rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:bg-rose-400/15 dark:text-rose-300">
            Payout issue
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-400 dark:bg-white/10 dark:text-slate-500">
            <LockIcon />
            Locked
          </span>
        )}
      </span>
    </div>
  );
}

export function SweepCampaignModal({
  open,
  status,
  address,
  onClose,
  onRefresh,
}: {
  open: boolean;
  status: CampaignStatus | null;
  address?: string | null;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const { signMessageAsync } = useSignMessage();
  const [claimingTier, setClaimingTier] = useState<number | null>(null);
  const [claimingPrize, setClaimingPrize] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current) clearTimeout(timer);
      timersRef.current = [];
    };
  }, []);

  if (!open || !status?.campaign) return null;

  const campaign = status.campaign;
  const viewer = status.viewer;
  const prize = viewer?.prize ?? null;
  const phase = status.phase ?? "closed";
  const capUsd = campaign.volumeCapUsd || 500;
  const cappedVolume = Math.min(viewer?.cappedVolumeUsd ?? 0, capUsd);
  const progressPercent = Math.max(0, Math.min(100, (cappedVolume / capUsd) * 100));
  const daysLeft = getCampaignDaysLeft(campaign.endsAt);
  const totalReward = campaign.tiers.reduce((sum, tier) => sum + tier.rewardUsdc, 0);
  // Default to true so a slightly older cached payload never hides the button.
  const payoutsAvailable = status.payoutsAvailable !== false;
  const hasUnlockedTier = (viewer?.tiers ?? []).some(
    (tier) => tier.status === "claimable" || tier.status === "processing"
  );


  const handleClaimPrize = async () => {
    if (!address || claimingPrize || !prize) return;
    setClaimError(null);
    setClaimingPrize(true);
    try {
      const message = buildPrizeClaimMessage(address, campaign.slug, prize.rank);
      const signature = (await signMessageAsync({ message })) as Hex;
      await claimCampaignPrize({ address, message, signature });
      onRefresh();
      for (const delay of [6_000, 18_000, 40_000]) {
        timersRef.current.push(setTimeout(onRefresh, delay));
      }
    } catch (error) {
      const message =
        error instanceof Error && error.message && !/user rejected/i.test(error.message)
          ? error.message
          : null;
      if (message) setClaimError(message);
    } finally {
      setClaimingPrize(false);
    }
  };
  const handleClaim = async (tier: number) => {
    if (!address || claimingTier !== null) return;
    setClaimError(null);
    setClaimingTier(tier);
    try {
      const message = buildCampaignClaimMessage(address, campaign.slug, tier);
      const signature = (await signMessageAsync({ message })) as Hex;
      await claimCampaignTier({ address, tier, message, signature });
      onRefresh();
      // The payout worker usually lands the USDC within seconds — poll the
      // status a few times so the tier flips from Sending to Paid without a reload.
      for (const delay of [6_000, 18_000, 40_000]) {
        timersRef.current.push(setTimeout(onRefresh, delay));
      }
    } catch (error) {
      const message =
        error instanceof Error && error.message && !/user rejected/i.test(error.message)
          ? error.message
          : null;
      if (message) {
        setClaimError(message);
      }
    } finally {
      setClaimingTier(null);
    }
  };

  return (
    <SweepModal onClose={onClose} layer={85} className="bg-slate-950/25" labelledBy="sweep-campaign-title">
      <div className="relative max-h-[calc(100dvh_-_1.5rem_-_env(safe-area-inset-top)_-_var(--safe-area-bottom))] w-full max-w-[420px] overflow-y-auto overscroll-contain rounded-[24px] border border-[#DDD5C7] bg-[#FCFBF8] px-4 pb-4 pt-6 shadow-[0_3px_0_#DDD5C7,0_26px_70px_rgba(22,21,19,0.22)] dark:border-[#2E2A24] dark:bg-[#1A1815] sm:max-h-[calc(100dvh_-_3rem)] sm:max-w-[480px] sm:px-6 sm:pb-6">
        {/* Solid Editorial Cobalt top rail */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[3px] rounded-t-[24px] bg-[#1B4BFF] dark:bg-[#4F7BFF]"
        />

        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-[8px] text-[#7C756B] transition hover:bg-[#EFE9DC] hover:text-[#161513] dark:hover:bg-[#23201B]"
          aria-label="Close campaign details"
        >
          <CloseIcon />
        </button>

        <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#1B4BFF] dark:text-[#7FA2FF]">
          Limited-time campaign
        </p>
        <h2
          id="sweep-campaign-title"
          className="font-editorial mt-1 text-2xl font-medium tracking-[-0.02em] text-[#161513] dark:text-[#F4EFE6] sm:text-[26px]"
        >
          Sweep $500, earn ${totalReward} USDC
        </h2>
        <p className="mt-1.5 text-[13px] font-medium leading-snug text-[#57524A] dark:text-[#BFB8AC]">
          {phase === "upcoming"
            ? `Opens ${formatUtc(campaign.startsAt)}. Sweeps before this time do not count.`
            : phase === "grace"
              ? `The sweep window has closed. Rewards can be claimed until ${formatUtc(campaign.claimsCloseAt)}.`
              : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left. Every verified sweep on Base counts.`}
        </p>

        {/* Progress hero */}
        <div className="mt-4 rounded-[16px] border border-[#DDD5C7] bg-[#F4EFE6] p-3.5 dark:border-[#2E2A24] dark:bg-[#23201B]">
          <div className="flex items-end justify-between">
            <p className="font-mono text-[26px] font-bold leading-none tabular-nums text-[#161513] dark:text-[#F4EFE6]">
              {formatCampaignUsd(cappedVolume)}
            </p>
            <p className="text-[12px] font-semibold text-[#7C756B] dark:text-[#8D8579]">
              of {formatCampaignUsd(capUsd)} swept
            </p>
          </div>
          <div className="relative mt-2.5 h-2 overflow-hidden rounded-full bg-[#DDD5C7] dark:bg-[#1A1815]">
            <div
              className="h-full rounded-full bg-[#1B4BFF] transition-all duration-700 dark:bg-[#4F7BFF]"
              style={{ width: `${progressPercent}%` }}
            />
            {/* Tier tick marks */}
            {campaign.tiers.slice(0, -1).map((tier) => (
              <span
                key={tier.tier}
                className="absolute top-0 h-full w-[2px] bg-[#FCFBF8]/90 dark:bg-[#1A1815]/90"
                style={{ left: `${(tier.thresholdUsd / capUsd) * 100}%` }}
              />
            ))}
          </div>
          {viewer && viewer.pendingCount > 0 ? (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
              <Spinner />
              Verifying {viewer.pendingCount} recent sweep{viewer.pendingCount === 1 ? "" : "s"} on-chain
            </p>
          ) : null}
        </div>

        {!address ? (
          <p className="mt-3 rounded-[12px] border border-slate-200 bg-slate-50 px-3 py-2.5 text-[12px] font-semibold text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400">
            Connect your wallet to track progress and claim rewards.
          </p>
        ) : null}

        {!payoutsAvailable && hasUnlockedTier ? (
          <p className="mt-3 rounded-[12px] border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] font-semibold leading-snug text-amber-700 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-400">
            Reward claims are opening again shortly. Your unlocked tiers are saved and stay
            claimable, nothing expires.
          </p>
        ) : null}

        {claimError ? (
          <p className="mt-3 rounded-[12px] border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12px] font-semibold text-rose-700 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-300">
            {claimError}
          </p>
        ) : null}

        {prize ? (
          <div className="mt-4 rounded-[16px] border border-[#C9D6FF] bg-[#E8EEFF] p-4 dark:border-[#4F7BFF]/35 dark:bg-[#172554]/50">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#1B4BFF] dark:text-[#7FA2FF]">
              Leaderboard prize
            </p>
            <div className="mt-1.5 flex items-end justify-between gap-3">
              <div>
                <p className="text-[22px] font-bold leading-none text-slate-950 dark:text-white">
                  Rank #{prize.rank}
                </p>
                <p className="mt-1.5 text-[13px] font-semibold text-slate-600 dark:text-slate-300">
                  {formatCampaignUsd(prize.amountUsdc)} USDC
                  {prize.prizePp > 0 ? ` plus ${formatCampaignPp(prize.prizePp)}` : ""}
                </p>
              </div>
              {prize.status === "paid" ? (
                prize.payoutTxHash ? (
                  <a
                    href={`https://basescan.org/tx/${prize.payoutTxHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 rounded-full bg-emerald-100 px-3 py-1.5 text-[12px] font-bold text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-400/15 dark:text-emerald-300"
                  >
                    Paid
                  </a>
                ) : (
                  <span className="shrink-0 rounded-full bg-emerald-100 px-3 py-1.5 text-[12px] font-bold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                    Paid
                  </span>
                )
              ) : prize.claimable ? (
                <button
                  type="button"
                  disabled={claimingPrize}
                  onClick={() => void handleClaimPrize()}
                  className="sweep-cta inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-[11px] px-4 text-[13px] font-bold disabled:opacity-60"
                >
                  {claimingPrize ? <Spinner /> : null}
                  {claimingPrize ? "Signing" : "Claim prize"}
                </button>
              ) : prize.status === "awaiting_claim" ? (
                <span className="shrink-0 rounded-full bg-amber-100 px-3 py-1.5 text-center text-[12px] font-bold leading-tight text-amber-700 dark:bg-amber-400/15 dark:text-amber-400">
                  {campaign.prizeClaimsOpenAt
                    ? `Opens ${formatUtc(campaign.prizeClaimsOpenAt)}`
                    : "Opens soon"}
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#E8EEFF] px-3 py-1.5 text-[12px] font-bold text-[#1B4BFF] dark:bg-[#172554]/60 dark:text-[#7FA2FF]">
                  <Spinner />
                  Sending
                </span>
              )}
            </div>
          </div>
        ) : null}
        {/* Tier tracker */}
        <div className="mt-4 space-y-2">
          {(viewer?.tiers ?? campaign.tiers.map((tier) => ({
            ...tier,
            status: "locked" as const,
            payoutTxHash: null,
          }))).map((tier) => (
            <TierRow
              key={tier.tier}
              tier={tier}
              isClaiming={claimingTier === tier.tier}
              payoutsAvailable={payoutsAvailable}
              onClaim={(t) => void handleClaim(t)}
            />
          ))}
        </div>

        {/* Leaderboard prize teaser */}
        {campaign.prizes.length > 0 ? (
          <div className="mt-4 rounded-[14px] border border-[#C9D6FF] bg-[#E8EEFF]/70 px-3 py-2.5 dark:border-[#4F7BFF]/30 dark:bg-[#172554]/40">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#1B4BFF] dark:text-[#7FA2FF]">
              Leaderboard bonus
            </p>
            <p className="mt-1 text-[12px] font-medium leading-snug text-slate-600 dark:text-slate-300">
              Highest total volume wins {formatCampaignUsd(campaign.prizes[0]?.prizeUsdc ?? 0)} plus{" "}
              {formatCampaignPp(campaign.prizes[0]?.prizePp ?? 0)}. Every rank in the top 50 earns
              USDC and PP, paid out once the challenge ends.{" "}
              {phase === "upcoming"
                ? "The board opens when the campaign starts."
                : "The full board is below the sweeper."}
            </p>
          </div>
        ) : null}

        {/* Rules */}
        <div className="mt-4 space-y-1 border-t border-slate-100 pt-3 dark:border-white/10">
          {[
            "Base network sweeps only. Volume is verified on-chain.",
            `Challenge runs ${formatUtc(campaign.startsAt)} to ${formatUtc(campaign.endsAt)}.`,
            "Tier rewards are sent automatically in USDC on Base.",
            "Leaderboard prizes are paid after the 2 week challenge ends.",
            `Claims close ${formatUtc(campaign.claimsCloseAt)}.`,
          ].map((rule) => (
            <p
              key={rule}
              className="text-[11px] font-medium leading-snug text-slate-400 dark:text-slate-500"
            >
              • {rule}
            </p>
          ))}
        </div>
      </div>
    </SweepModal>
  );
}
