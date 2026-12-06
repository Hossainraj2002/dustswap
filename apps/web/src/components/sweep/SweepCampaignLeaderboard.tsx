"use client";

import { useState } from "react";
import {
  formatCampaignPp,
  formatCampaignUsd,
  getCampaignDaysLeft,
  type CampaignLeaderboard,
  type CampaignLeaderboardEntry,
} from "@/lib/sweepCampaign";

const COLLAPSED_ROWS = 10;

function shortAddress(address: string) {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

const MEDAL_RANK_CLASSES: Record<number, string> = {
  1: "bg-[#102A7A] text-white dark:bg-[#4F7BFF] dark:text-white",
  2: "bg-[#EFE9DC] text-[#161513] dark:bg-[#2E2A24] dark:text-[#F4EFE6]",
  3: "bg-[#DFF2E8] text-[#157347] dark:bg-[#157347]/30 dark:text-[#4ADE80]",
};

function LeaderboardRow({
  entry,
  isViewer,
}: {
  entry: CampaignLeaderboardEntry;
  isViewer: boolean;
}) {
  const medalClass = MEDAL_RANK_CLASSES[entry.rank];

  return (
    <div
      className={`grid h-[38px] items-center gap-2 border-b border-[#EFE9DC] px-3 text-[12px] last:border-b-0 dark:border-[#2E2A24] ${
        isViewer
          ? "bg-[#E8EEFF]/75 dark:bg-[#172554]/50"
          : "bg-[#FCFBF8] dark:bg-transparent"
      }`}
      style={{ gridTemplateColumns: "44px minmax(0,1fr) 76px 92px" }}
    >
      <span className="font-mono font-bold tabular-nums text-[#7C756B] dark:text-[#8D8579]">
        {medalClass ? (
          <span
            className={`inline-flex h-[22px] w-[22px] items-center justify-center rounded-full text-[11px] font-bold ${medalClass}`}
          >
            {entry.rank}
          </span>
        ) : (
          `#${entry.rank}`
        )}
      </span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-mono font-semibold text-[#161513] dark:text-[#F4EFE6]">
          {shortAddress(entry.address)}
        </span>
        {isViewer ? (
          <span className="shrink-0 rounded-full bg-[#1B4BFF] px-1.5 py-0.5 text-[9px] font-bold uppercase text-white dark:bg-[#4F7BFF]">
            You
          </span>
        ) : null}
      </span>
      <span className="text-right font-mono font-bold tabular-nums text-[#161513] dark:text-[#F4EFE6]">
        {formatCampaignUsd(entry.volumeUsd)}
      </span>
      <span className="text-right">
        {entry.prizeUsdc ? (
          <span className="inline-flex flex-col items-end leading-tight">
            <span className="font-bold text-[#157347] dark:text-[#4ADE80]">
              {formatCampaignUsd(entry.prizeUsdc)}
            </span>
            {entry.prizePp ? (
              <span className="text-[9px] font-semibold text-[#1B4BFF] dark:text-[#7FA2FF]">
                +{formatCampaignPp(entry.prizePp)}
              </span>
            ) : null}
          </span>
        ) : (
          <span className="text-[#C5BBAE] dark:text-[#433E35]">&nbsp;</span>
        )}
      </span>
    </div>
  );
}

export function SweepCampaignLeaderboard({
  leaderboard,
  isLoading,
}: {
  leaderboard: CampaignLeaderboard | null;
  isLoading: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  // The board only exists once the campaign is running. Before the start date
  // there is no volume to rank, so showing an empty board or skeleton would
  // misrepresent the challenge as already live.
  const phase = leaderboard?.phase ?? "closed";
  if ((isLoading && !leaderboard?.campaign) || !leaderboard?.campaign || phase === "closed" || phase === "upcoming") {
    return null;
  }

  const entries = leaderboard.entries;
  const viewer = leaderboard.viewer;
  const prizes = leaderboard.prizes ?? [];
  const topPrize = prizes.find((prize) => prize.rankFrom === 1);
  const daysLeft = getCampaignDaysLeft(leaderboard.campaign.endsAt);
  const isLive = phase === "live";
  const visibleEntries = expanded ? entries : entries.slice(0, COLLAPSED_ROWS);
  // Pin the viewer's own row on top when they aren't in the visible slice.
  const viewerPinned =
    viewer && !visibleEntries.some((entry) => entry.rank === viewer.rank) ? viewer : null;

  return (
    <div
      className="mt-4 overflow-hidden rounded-[18px] border border-[#DDD5C7] bg-[#FCFBF8] shadow-[0_2px_0_#DDD5C7] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none"
    >
      {/* Deep Indigo Editorial header */}
      <div className="bg-[#102A7A] px-4 py-3.5 dark:bg-[#172554]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#BFD1FF]">
              2-week challenge
            </p>
            <h3 className="font-editorial text-[18px] font-medium text-white">Sweep Challenge Top 50</h3>
          </div>
          <span className="shrink-0 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 font-mono text-[11px] font-bold text-white">
            {isLive ? `${daysLeft}d left` : "Final results"}
          </span>
        </div>
        {topPrize ? (
          <p className="mt-1.5 text-[11px] font-medium text-[#E8EEFF]">
            1st place {formatCampaignUsd(topPrize.prizeUsdc)} + {formatCampaignPp(topPrize.prizePp)}.
            Every rank in the top 50 earns USDC and PP, paid out once the challenge ends.
          </p>
        ) : null}
      </div>

      {/* Column header */}
      <div
        className="grid h-[32px] items-center gap-2 border-b border-[#DDD5C7] bg-[#EFE9DC] px-3 text-[10px] font-bold uppercase tracking-[0.12em] text-[#57524A] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]"
        style={{ gridTemplateColumns: "44px minmax(0,1fr) 76px 92px" }}
      >
        <span>Rank</span>
        <span>Sweeper</span>
        <span className="text-right">Volume</span>
        <span className="text-right">Prize</span>
      </div>

      {viewerPinned ? <LeaderboardRow entry={viewerPinned} isViewer /> : null}

      {visibleEntries.length === 0 ? (
        <p className="px-4 py-6 text-center text-[12px] font-semibold text-[#7C756B] dark:text-[#8D8579]">
          No verified sweeps yet. The first sweep of the challenge takes rank 1.
        </p>
      ) : (
        visibleEntries.map((entry) => (
          <LeaderboardRow
            key={entry.rank}
            entry={entry}
            isViewer={viewer?.rank === entry.rank}
          />
        ))
      )}

      {entries.length > COLLAPSED_ROWS ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="flex h-[38px] w-full items-center justify-center gap-1 border-t border-[#DDD5C7] text-[12px] font-bold text-[#1B4BFF] transition hover:bg-[#E8EEFF]/60 dark:border-[#2E2A24] dark:text-[#7FA2FF] dark:hover:bg-[#23201B]"
        >
          {expanded ? "Show top 10" : `Show all ${entries.length}`}
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
          >
            <path
              d="m6 9 6 6 6-6"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.5"
            />
          </svg>
        </button>
      ) : null}
    </div>
  );
}
