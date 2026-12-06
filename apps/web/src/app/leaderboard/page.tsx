"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useAccount } from "wagmi";
import { WalletConnectButton } from "@/components/wallet/WalletConnectButton";
import { subscribeToDataInvalidation } from "@/lib/clientEvents";
import {
  fetchLeaderboardHub,
  fetchPointsSummary,
  type CachedLeaderboardProfile,
  type LeaderboardBoardType,
  type LeaderboardHubEntry,
  type LeaderboardHubResponse,
  type ReferralLeaderboardSort,
} from "@/lib/points";
import { LeaderboardHistory } from "@/components/leaderboard/LeaderboardHistory";

type NeynarProfile = {
  fid: number;
  username: string;
  display_name: string;
  pfp_url: string;
};

const BOARD_PAGE_SIZE = 10;
const LEADERBOARD_FALLBACK_REFRESH_MS = 300000;
const REFERRAL_BOARD_REFRESH_LABEL = "Snapshot updates every 4 hours";

function isEnabledFlag(value: string | undefined) {
  return ["1", "true", "yes", "on"].includes(String(value || "").trim().toLowerCase());
}

const VOLUME_LEADERBOARD_ENABLED =
  isEnabledFlag(process.env.NEXT_PUBLIC_VOLUME_LEADERBOARD_ENABLED);

const BOARD_OPTIONS: Array<{
  id: LeaderboardBoardType;
  label: string;
}> = [
  { id: "particle_points", label: "Particle Points" },
  { id: "referral", label: "Referrals" },
  { id: "volume", label: "Volume" },
];
const VISIBLE_BOARD_OPTIONS = BOARD_OPTIONS.filter(
  (option) => VOLUME_LEADERBOARD_ENABLED || option.id !== "volume"
);

function shortAddress(address: string) {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function formatWhole(value: number) {
  return Math.round(Number(value || 0)).toLocaleString();
}

// Compact large scores (e.g. 10,610,217,922 -> "10.6B") so the Refs and PP
// columns stay narrow and never visually collide. Values under 1M stay exact;
// callers keep the full value available via a title tooltip.
function formatCompactScore(value: number) {
  const rounded = Math.max(0, Math.round(Number(value || 0)));

  if (rounded < 1_000_000) {
    return rounded.toLocaleString();
  }

  const units: Array<[number, string]> = [
    [1_000_000_000_000, "T"],
    [1_000_000_000, "B"],
    [1_000_000, "M"],
  ];

  for (const [divisor, suffix] of units) {
    if (rounded >= divisor) {
      const scaled = rounded / divisor;
      const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
      const fixed = scaled.toFixed(digits);
      // Only strip trailing zeros when there is a decimal part; otherwise
      // "250".replace(/\.?0+$/, "") would wrongly become "25".
      const text = digits > 0 ? fixed.replace(/\.?0+$/, "") : fixed;
      return `${text}${suffix}`;
    }
  }

  return rounded.toLocaleString();
}

function formatUsd(value: number) {
  return `$${Number(value || 0).toLocaleString(undefined, {
    minimumFractionDigits: value > 0 && value < 100 ? 2 : 0,
    maximumFractionDigits: value > 0 && value < 100 ? 2 : 0,
  })}`;
}

function getViewerName(
  liveProfile: NeynarProfile | null,
  cachedProfile: CachedLeaderboardProfile | null,
  address?: string
) {
  if (cachedProfile?.displayName) {
    return cachedProfile.displayName;
  }

  if (cachedProfile?.username) {
    return cachedProfile.username;
  }

  if (liveProfile?.display_name) {
    return liveProfile.display_name;
  }

  if (liveProfile?.username) {
    return liveProfile.username;
  }

  return address ? shortAddress(address) : "Wallet not connected";
}

function getViewerAvatar(
  liveProfile: NeynarProfile | null,
  cachedProfile: CachedLeaderboardProfile | null
) {
  return cachedProfile?.pfpUrl || liveProfile?.pfp_url || "";
}

function getRowUsername(profile: CachedLeaderboardProfile | null, address: string) {
  if (profile?.username) {
    return `@${profile.username}`;
  }

  return shortAddress(address);
}

function getInitials(label: string) {
  const compactLabel = label.trim();

  if (compactLabel.toLowerCase().startsWith("0x")) {
    return "0x";
  }

  const letters = label
    .replace(/@/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return letters && letters !== "0" ? letters : "0x";
}

function getBoardColumns(type: LeaderboardBoardType): CSSProperties {
  if (type === "referral") {
    return {
      gridTemplateColumns: "40px minmax(0,1fr) 54px 68px",
      columnGap: "12px",
    };
  }

  if (type === "volume") {
    return {
      gridTemplateColumns: "44px minmax(0,1fr) 84px",
    };
  }

  return {
    gridTemplateColumns: "44px minmax(0,1fr) 86px",
  };
}

function getBoardHeaders(type: LeaderboardBoardType) {
  if (type === "referral") {
    return ["Rank", "User", "Refs", "PP"];
  }

  if (type === "volume") {
    return ["Rank", "User", "Volume"];
  }

  return ["Rank", "User", "PP"];
}

function getViewerScoreDisplay(type: LeaderboardBoardType, entry: LeaderboardHubEntry | null) {
  if (!entry) {
    return type === "volume" ? formatUsd(0) : type === "referral" ? "0 referrals" : "0 PP";
  }

  if (type === "referral") {
    return `${formatWhole(entry.referredUsers)} referral${entry.referredUsers === 1 ? "" : "s"}`;
  }

  if (type === "volume") {
    return formatUsd(entry.swapVolume);
  }

  return `${formatWhole(entry.totalPoints)} PP`;
}

function getViewerScoreDetail(type: LeaderboardBoardType, entry: LeaderboardHubEntry | null) {
  if (!entry) {
    return type === "referral" ? "0 PP" : null;
  }

  if (type === "referral") {
    return `${formatWhole(entry.referralPoints)} PP`;
  }

  return null;
}

function getVisiblePages(currentPage: number, totalPages: number) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const visiblePages: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  if (start > 2) {
    visiblePages.push("ellipsis");
  }

  for (let page = start; page <= end; page += 1) {
    visiblePages.push(page);
  }

  if (end < totalPages - 1) {
    visiblePages.push("ellipsis");
  }

  visiblePages.push(totalPages);

  return visiblePages;
}

function Avatar({
  src,
  label,
  sizeClass = "h-9 w-9",
  textClass = "text-[11px]",
}: {
  src?: string;
  label: string;
  sizeClass?: string;
  textClass?: string;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt={label}
        className={`${sizeClass} rounded-full border border-white object-cover shadow-sm`}
        referrerPolicy="no-referrer"
      />
    );
  }

  return (
    <div
      className={`flex ${sizeClass} items-center justify-center rounded-full border border-[#C9D6FF] bg-[#E8EEFF] font-mono font-bold text-[#1B4BFF] dark:border-[#4F7BFF]/35 dark:bg-[#172554] dark:text-[#7FA2FF] ${textClass}`}
    >
      {getInitials(label)}
    </div>
  );
}

function OverviewMetric({
  label,
  value,
  isLoading,
  tone = "white",
}: {
  label: string;
  value: string;
  isLoading?: boolean;
  tone?: "white" | "blue" | "gold" | "mint";
}) {
  const tones = {
    white: "border-[#DDD5C7] bg-[#F4EFE6] text-[#161513] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#F4EFE6]",
    blue: "border-[#C9D6FF] bg-[#E8EEFF] text-[#102A7A] dark:border-[#4F7BFF]/35 dark:bg-[#172554]/55 dark:text-[#E8EEFF]",
    gold: "border-[#102A7A] bg-[#102A7A] text-white dark:border-[#4F7BFF]/45 dark:bg-[#1E3A8A] dark:text-[#F4EFE6]",
    mint: "border-[#B6E2CA] bg-[#DFF2E8] text-[#157347] dark:border-[#157347]/40 dark:bg-[#157347]/20 dark:text-[#4ADE80]",
  };

  return (
    <div
      data-tone={tone}
      className={`leaderboard-metric-card flex min-h-[58px] min-w-0 flex-col justify-center rounded-[12px] border px-2.5 py-2 ${tones[tone]}`}
    >
      <p className={`leaderboard-metric-label truncate text-[8px] font-bold uppercase leading-none tracking-[0.16em] ${tone === "gold" ? "text-[#BFD1FF]" : "opacity-70"}`}>
        {label}
      </p>
      <p className="mt-1 break-words font-mono text-[12px] font-bold leading-tight tabular-nums sm:text-[13px]">
        {isLoading ? <span className="animate-pulse opacity-40">...</span> : value}
      </p>
    </div>
  );
}

function SkeletonTable({ type }: { type: LeaderboardBoardType }) {
  const columns = getBoardColumns(type);

  return (
    <div className="space-y-1.5">
      {Array.from({ length: 6 }).map((_, index) => (
        <div
          key={index}
          className="grid h-[38px] items-center rounded-[10px] border border-[#DDD5C7] bg-[#FCFBF8] px-2.5 dark:border-[#2E2A24] dark:bg-[#1A1815]"
          style={columns}
        >
          <div className="h-3 w-8 animate-pulse rounded-full bg-[#EFE9DC] dark:bg-[#23201B]" />
          <div className="h-6 w-24 animate-pulse rounded-full bg-[#EFE9DC] dark:bg-[#23201B]" />
          <div className="ml-auto h-3 w-14 animate-pulse rounded-full bg-[#EFE9DC] dark:bg-[#23201B]" />
          {type === "referral" ? (
            <div className="ml-auto h-3 w-10 animate-pulse rounded-full bg-[#EFE9DC] dark:bg-[#23201B]" />
          ) : null}
        </div>
      ))}
    </div>
  );
}

function TableCellValue({
  type,
  entry,
  sort = "count",
}: {
  type: LeaderboardBoardType;
  entry: LeaderboardHubEntry;
  sort?: ReferralLeaderboardSort;
}) {
  if (type === "referral") {
    const countActive = sort === "count";

    return (
      <>
        <div
          title={`${formatWhole(entry.referredUsers)} referrals`}
          className={`truncate text-right text-xs font-semibold leading-none tabular-nums ${
            countActive
              ? "text-slate-950 dark:text-white"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          {formatWhole(entry.referredUsers)}
        </div>
        <div
          title={`${formatWhole(entry.referralPoints)} PP`}
          className={`truncate text-right text-xs font-semibold leading-none tabular-nums ${
            countActive
              ? "text-slate-500 dark:text-slate-400"
              : "text-slate-950 dark:text-white"
          }`}
        >
          {formatCompactScore(entry.referralPoints)}
        </div>
      </>
    );
  }

  if (type === "volume") {
    return (
      <div className="truncate text-right text-xs font-semibold text-slate-950">
        {formatUsd(entry.swapVolume)}
      </div>
    );
  }

  return (
    <div className="truncate text-right text-xs font-semibold text-slate-950">
      {formatWhole(entry.totalPoints)} PP
    </div>
  );
}

function LeaderboardRow({
  type,
  entry,
  columns,
  label,
  avatarSrc,
  isViewer,
  badge,
  animationDelayMs = 0,
  sort = "count",
}: {
  type: LeaderboardBoardType;
  entry: LeaderboardHubEntry;
  columns: CSSProperties;
  label: string;
  avatarSrc?: string;
  isViewer?: boolean;
  badge?: string;
  animationDelayMs?: number;
  sort?: ReferralLeaderboardSort;
}) {
  return (
    <div
      className={`leaderboard-row grid h-[38px] items-center rounded-[10px] border px-2.5 transition-colors ${
        isViewer
          ? "leaderboard-row-viewer border-[#C9D6FF] bg-[#E8EEFF]/80 dark:border-[#4F7BFF]/45 dark:bg-[#172554]/50"
          : "leaderboard-row-normal border-[#DDD5C7] bg-[#FCFBF8] hover:border-[#C5BBAE] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:hover:border-[#433E35]"
      }`}
      style={{
        ...columns,
        animation: "leaderboard-row-in 480ms cubic-bezier(0.22,1,0.36,1) both",
        animationDelay: `${animationDelayMs}ms`,
      }}
    >
      <div className="leaderboard-row-rank truncate font-mono text-xs font-bold tabular-nums text-[#57524A] dark:text-[#BFB8AC]">#{entry.rank}</div>
      <div className="flex min-w-0 items-center gap-2">
        <Avatar
          src={avatarSrc || ""}
          label={label}
          sizeClass="h-6 w-6"
          textClass="text-[9px]"
        />
        <div className="leaderboard-row-user min-w-0 flex-1 truncate text-xs font-bold text-[#161513] dark:text-[#F4EFE6]">
          {label}
        </div>
        {badge ? (
          <span className="leaderboard-row-badge rounded-full border border-[#C9D6FF] bg-[#FCFBF8] px-1.5 py-0 text-[9px] font-bold text-[#1B4BFF] dark:border-[#4F7BFF]/40 dark:bg-[#172554] dark:text-[#7FA2FF]">
            {badge}
          </span>
        ) : null}
      </div>
      <TableCellValue type={type} entry={entry} sort={sort} />
    </div>
  );
}

export default function LeaderboardPage() {
  const { address } = useAccount();
  const [selectedBoard, setSelectedBoard] = useState<LeaderboardBoardType>("particle_points");
  const [referralSort, setReferralSort] = useState<ReferralLeaderboardSort>("count");
  const [currentPage, setCurrentPage] = useState(1);
  const [leaderboard, setLeaderboard] = useState<LeaderboardHubResponse | null>(null);
  const [profile, setProfile] = useState<NeynarProfile | null>(null);
  const [isCheckingAccess, setIsCheckingAccess] = useState(true);
  const [hasLeaderboardAccess, setHasLeaderboardAccess] = useState(false);
  const [isLoadingBoard, setIsLoadingBoard] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);
  const isMountedRef = useRef(true);
  const leaderboardRef = useRef<LeaderboardHubResponse | null>(null);
  const autoRefreshPausedRef = useRef(false);
  const loadRequestIdRef = useRef(0);

  const normalizedAddress = address?.toLowerCase();
  const visibleLeaderboard =
    leaderboard?.type === selectedBoard &&
    leaderboard?.page === currentPage &&
    (selectedBoard !== "referral" || leaderboard?.sort === referralSort)
      ? leaderboard
      : null;
  const viewer = visibleLeaderboard?.viewer ?? null;
  const viewerProfile = viewer?.profile ?? null;
  const viewerName = getViewerName(profile, viewerProfile, address);
  const viewerAvatar = getViewerAvatar(profile, viewerProfile);
  const boardColumns = getBoardColumns(selectedBoard);
  const boardHeaders = getBoardHeaders(selectedBoard);
  const tableEntries = visibleLeaderboard?.entries ?? [];
  const pinnedViewerEntry = normalizedAddress && viewer ? viewer : null;
  const displayEntries = pinnedViewerEntry
    ? tableEntries.filter((entry) => entry.address.toLowerCase() !== normalizedAddress)
    : tableEntries;
  const hasVisibleEntries = Boolean(pinnedViewerEntry) || displayEntries.length > 0;
  const totalPages = visibleLeaderboard?.totalPages ?? 1;
  const visiblePages = getVisiblePages(currentPage, totalPages);
  const shouldShowBoardSkeleton = hasLeaderboardAccess && isLoadingBoard && !visibleLeaderboard;
  const boardAutoRefreshEnabled = selectedBoard !== "referral";

  const handleReferralSortChange = useCallback(
    (nextSort: ReferralLeaderboardSort) => {
      if (nextSort === referralSort) {
        return;
      }

      setReferralSort(nextSort);
      setCurrentPage(1);
    },
    [referralSort]
  );

  useEffect(() => {
    if (!VISIBLE_BOARD_OPTIONS.some((option) => option.id === selectedBoard)) {
      setSelectedBoard("particle_points");
      setCurrentPage(1);
    }
  }, [selectedBoard]);

  const loadLeaderboard = useCallback(
    async (options?: { manual?: boolean; silent?: boolean }) => {
      if (!normalizedAddress || !hasLeaderboardAccess) {
        if (!(options?.silent ?? false)) {
          setIsLoadingBoard(false);
        }
        return;
      }

      const silent = options?.silent ?? false;
      const manual = options?.manual ?? false;

      if (silent && autoRefreshPausedRef.current) {
        return;
      }

      if (manual) {
        autoRefreshPausedRef.current = false;
      }

      const requestId = loadRequestIdRef.current + 1;
      loadRequestIdRef.current = requestId;

      if (!silent) {
        setIsLoadingBoard(true);
      }

      if (!silent || manual) {
        setError(null);
        setRefreshNotice(null);
      }

      try {
        const response = await fetchLeaderboardHub(selectedBoard, {
          page: currentPage,
          pageSize: BOARD_PAGE_SIZE,
          viewerAddress: normalizedAddress,
          sort: selectedBoard === "referral" ? referralSort : undefined,
        });

        if (!response.success) {
          throw new Error(response.error || "Failed to load leaderboard");
        }

        if (isMountedRef.current && loadRequestIdRef.current === requestId) {
          autoRefreshPausedRef.current = false;
          setError(null);
          setRefreshNotice(null);
          setLeaderboard(response);
          setCurrentPage(response.page);
        }
      } catch (loadError) {
        if (isMountedRef.current && loadRequestIdRef.current === requestId) {
          const message = (loadError as Error).message || "Failed to load leaderboard";
          const currentLeaderboard = leaderboardRef.current;
          const hasCompatibleLeaderboard =
            currentLeaderboard?.type === selectedBoard &&
            currentLeaderboard?.page === currentPage;

          autoRefreshPausedRef.current = true;

          if (hasCompatibleLeaderboard) {
            setRefreshNotice(
              "Leaderboard refresh paused after a server error. Retry manually when ready."
            );
          } else {
            setError(message);
          }
        }
      } finally {
        if (isMountedRef.current && loadRequestIdRef.current === requestId && !silent) {
          setIsLoadingBoard(false);
        }
      }
    },
    [currentPage, hasLeaderboardAccess, normalizedAddress, selectedBoard, referralSort]
  );

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    leaderboardRef.current = leaderboard;
  }, [leaderboard]);

  useEffect(() => {
    let cancelled = false;

    if (!normalizedAddress) {
      setIsCheckingAccess(false);
      setHasLeaderboardAccess(false);
      setLeaderboard(null);
      setError(null);
      setRefreshNotice(null);
      setIsLoadingBoard(false);
      return () => {
        cancelled = true;
      };
    }

    setIsCheckingAccess(true);

    void fetchPointsSummary(normalizedAddress, { force: true })
      .then((summary) => {
        if (cancelled) {
          return;
        }

        const hasAccess = Boolean(summary.success && summary.balance?.lastCheckIn);
        setHasLeaderboardAccess(hasAccess);

        if (!hasAccess) {
          setLeaderboard(null);
          setError(null);
          setRefreshNotice(null);
          setIsLoadingBoard(false);
        }
      })
      .catch(() => {
        if (cancelled) {
          return;
        }

        setHasLeaderboardAccess(false);
        setLeaderboard(null);
        setError(null);
        setRefreshNotice(null);
        setIsLoadingBoard(false);
      })
      .finally(() => {
        if (!cancelled) {
          setIsCheckingAccess(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [normalizedAddress]);

  useEffect(() => {
    if (!normalizedAddress || !hasLeaderboardAccess) {
      setLeaderboard(null);
      setError(null);
      setRefreshNotice(null);
      setIsLoadingBoard(false);
      return;
    }

    void loadLeaderboard();
  }, [hasLeaderboardAccess, loadLeaderboard, normalizedAddress]);

  useEffect(() => {
    if (!normalizedAddress || !hasLeaderboardAccess) {
      setProfile(null);
      return;
    }

    let cancelled = false;

    fetch(`/api/neynar/user?address=${normalizedAddress}`, {
      cache: "no-store",
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled) {
          setProfile(data && !data.error ? (data as NeynarProfile) : null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProfile(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [hasLeaderboardAccess, normalizedAddress]);

  useEffect(() => {
    if (!boardAutoRefreshEnabled) {
      return;
    }

    const unsubscribe = subscribeToDataInvalidation("leaderboard", () => {
      void loadLeaderboard({ silent: true });
    });
    const handleFocus = () => {
      void loadLeaderboard({ silent: true });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void loadLeaderboard({ silent: true });
      }
    };
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadLeaderboard({ silent: true });
      }
    }, LEADERBOARD_FALLBACK_REFRESH_MS);

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      unsubscribe();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [boardAutoRefreshEnabled, loadLeaderboard]);

  const selectedBoardLabel =
    VISIBLE_BOARD_OPTIONS.find((option) => option.id === selectedBoard)?.label ?? "Particle Points";
  const selectedBoardSubtitle =
    selectedBoard === "referral"
      ? `Ranked by ${referralSort === "count" ? "referrals" : "PP"} · ${REFERRAL_BOARD_REFRESH_LABEL}`
      : "Live rank and score";
  const viewerRankLabel = viewer?.rank ? `#${formatWhole(viewer.rank)}` : "--";
  const viewerScoreDisplay = getViewerScoreDisplay(selectedBoard, viewer);
  const viewerScoreDetail = getViewerScoreDetail(selectedBoard, viewer);
  const viewerScoreLabel = viewerScoreDetail
    ? `${viewerScoreDisplay} / ${viewerScoreDetail}`
    : viewerScoreDisplay;
  const viewerAddressLabel = normalizedAddress ? shortAddress(normalizedAddress) : "Connect wallet";

  return (
    <div
      className="theme-page min-h-[calc(100dvh-76px)] bg-[#F4EFE6] px-3 pb-16 pt-4 sm:px-5 sm:pb-16 sm:pt-6 md:px-8 md:pt-8 dark:bg-[#12110F]"
    >
      <section
        className="mx-auto flex w-full max-w-5xl flex-col"
      >
        <div className="flex flex-col gap-3.5">
          <section className="overflow-hidden rounded-[22px] border border-[#DDD5C7] bg-[#FCFBF8] p-3.5 shadow-[0_2px_0_#DDD5C7,0_10px_28px_rgba(22,21,19,0.04)] sm:p-4 dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:flex-nowrap sm:gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#1B4BFF] dark:text-[#7FA2FF]">
                  Rankings
                </p>
                <h1 className="font-editorial text-xl font-medium leading-tight tracking-[-0.02em] text-[#161513] sm:text-2xl dark:text-[#F4EFE6]">
                  DustSwap Leaderboard
                </h1>
              </div>

              <div className="flex min-w-0 shrink-0 items-center gap-2">
                <LeaderboardHistory />
                <div className="flex min-w-0 shrink-0 items-center gap-2 rounded-full border border-[#DDD5C7] bg-[#EFE9DC] px-2.5 py-1 dark:border-[#2E2A24] dark:bg-[#23201B]">
                  <Avatar
                    src={viewerAvatar}
                    label={viewerName}
                    sizeClass="h-7 w-7"
                    textClass="text-[10px]"
                  />
                  <p className="max-w-[116px] truncate font-mono text-[11px] font-bold text-[#161513] sm:max-w-[170px] dark:text-[#F4EFE6]">
                    {viewerAddressLabel}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <OverviewMetric
                label="Rank"
                value={viewerRankLabel}
                tone="gold"
                isLoading={shouldShowBoardSkeleton}
              />
              <OverviewMetric
                label="Score"
                value={viewerScoreLabel}
                tone="blue"
                isLoading={shouldShowBoardSkeleton}
              />
              <OverviewMetric
                label="Total PP"
                value={`${formatWhole(visibleLeaderboard?.totalParticlePoints || 0)} PP`}
                tone="mint"
                isLoading={shouldShowBoardSkeleton}
              />
              <OverviewMetric
                label="Users"
                value={formatWhole(visibleLeaderboard?.totalUserCount || 0)}
                isLoading={shouldShowBoardSkeleton}
              />
            </div>
          </section>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {VISIBLE_BOARD_OPTIONS.map((option) => {
              const active = option.id === selectedBoard;

              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setSelectedBoard(option.id);
                    setCurrentPage(1);
                  }}
                  className={`flex !h-[34px] !max-h-[34px] !min-h-0 shrink-0 items-center justify-center rounded-full border px-3.5 text-xs font-bold leading-none transition-colors ${
                    active
                      ? "border-[#1B4BFF] bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] dark:border-[#4F7BFF] dark:bg-[#4F7BFF]"
                      : "border-[#DDD5C7] bg-[#FCFBF8] text-[#57524A] hover:border-[#1B4BFF] hover:text-[#161513] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#BFB8AC]"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          {isCheckingAccess ? (
            <div className="rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] p-6 text-center shadow-[0_2px_0_#DDD5C7] sm:p-7 dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#7C756B]">
                Checking access
              </p>
              <p className="mt-2 text-sm font-semibold text-[#161513] dark:text-[#F4EFE6]">
                Verifying your first onchain check-in before loading the leaderboard.
              </p>
            </div>
          ) : !normalizedAddress ? (
            <div className="rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] p-6 text-center shadow-[0_2px_0_#DDD5C7] sm:p-8 dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
              <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#1B4BFF] dark:text-[#7FA2FF]">
                Connect wallet
              </p>
              <h2 className="font-editorial mt-2 text-2xl font-medium tracking-[-0.02em] text-[#161513] dark:text-[#F4EFE6]">
                Connect your wallet, then complete one check-in to unlock the leaderboard.
              </h2>
              <p className="mt-2 text-sm leading-6 text-[#57524A] dark:text-[#BFB8AC]">
                Leaderboard access starts after your first onchain check-in.
              </p>
              <div className="mt-5 flex justify-center">
                <WalletConnectButton
                  showDisconnect
                  className="inline-flex min-h-[44px] items-center justify-center rounded-full border-transparent bg-[#1B4BFF] px-5 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] hover:text-white"
                  description="Connect your wallet, then complete one check-in to unlock the leaderboard."
                />
              </div>
            </div>
          ) : !hasLeaderboardAccess ? (
            <div className="rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] p-6 text-center shadow-[0_2px_0_#DDD5C7] sm:p-8 dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
              <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#1B4BFF] dark:text-[#7FA2FF]">
                Leaderboard locked
              </p>
              <h2 className="font-editorial mt-2 text-2xl font-medium tracking-[-0.02em] text-[#161513] dark:text-[#F4EFE6]">
                Complete your first onchain check-in to unlock leaderboard access.
              </h2>
              <p className="mt-2 text-sm leading-6 text-[#57524A] dark:text-[#BFB8AC]">
                After your first check-in, you&apos;ll be able to view Particle Points and Referrals rankings.
              </p>
              <div className="mt-5 flex justify-center">
                <Link
                  href="/profile"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#1B4BFF] px-5 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
                >
                  Go to Profile Check-In
                </Link>
              </div>
            </div>
          ) : (
            <section className="leaderboard-table-card overflow-hidden rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] shadow-[0_2px_0_#DDD5C7,0_10px_28px_rgba(22,21,19,0.04)] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
              <div className="flex items-center justify-between gap-3 bg-[#102A7A] px-4 py-3 sm:px-5 dark:bg-[#172554]">
                <div>
                  <p className="font-editorial text-lg font-medium text-white">
                    {selectedBoardLabel}
                  </p>
                  <p className="text-[11px] font-medium text-[#BFD1FF]">
                    {selectedBoardSubtitle}
                  </p>
                </div>
                <div className="flex h-[30px] items-center rounded-full border border-white/20 bg-white/10 px-3 font-mono text-[11px] font-bold leading-none text-white">
                  Page {visibleLeaderboard?.page ?? currentPage}/{totalPages}
                </div>
              </div>

              <div
                className="leaderboard-table-header grid h-[34px] items-center border-b border-[#DDD5C7] bg-[#EFE9DC] px-2.5 sm:px-3.5 dark:border-[#2E2A24] dark:bg-[#23201B]"
                style={boardColumns}
              >
                {boardHeaders.map((header, index) => {
                  const columnSort: ReferralLeaderboardSort | null =
                    selectedBoard === "referral" && index === 2
                      ? "count"
                      : selectedBoard === "referral" && index === 3
                        ? "pp"
                        : null;

                  if (columnSort) {
                    const active = referralSort === columnSort;

                    return (
                      <button
                        key={header}
                        type="button"
                        onClick={() => handleReferralSortChange(columnSort)}
                        aria-pressed={active}
                        title={
                          columnSort === "count"
                            ? "Sort by number of referrals"
                            : "Sort by referral PP"
                        }
                        className={`flex min-w-0 items-center justify-end gap-0.5 truncate bg-transparent p-0 text-[11px] font-bold uppercase leading-none transition-colors ${
                          active
                            ? "text-[#1B4BFF] dark:text-[#7FA2FF]"
                            : "text-[#7C756B] hover:text-[#161513] dark:text-[#8D8579] dark:hover:text-[#F4EFE6]"
                        }`}
                      >
                        <span className="truncate">{header}</span>
                        <span aria-hidden className={`shrink-0 text-[8px] ${active ? "opacity-100" : "opacity-30"}`}>
                          ▼
                        </span>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={header}
                      className={`truncate text-[10px] font-bold uppercase tracking-[0.14em] text-[#57524A] dark:text-[#BFB8AC] ${
                        index === 0 ? "" : index === 1 ? "" : "text-right"
                      }`}
                    >
                      {header}
                    </div>
                  );
                })}
              </div>

              <div className="p-2.5 sm:p-3.5">
                {refreshNotice ? (
                  <div className="mb-3 flex flex-col gap-2 rounded-[12px] border border-[#C9D6FF] bg-[#E8EEFF] px-3 py-3 text-sm text-[#102A7A] sm:flex-row sm:items-center sm:justify-between dark:border-[#4F7BFF]/35 dark:bg-[#172554]/50 dark:text-[#E8EEFF]">
                    <span>{refreshNotice}</span>
                    <button
                      type="button"
                      onClick={() => void loadLeaderboard({ manual: true })}
                      className="inline-flex items-center justify-center rounded-full border border-[#C9D6FF] bg-[#FCFBF8] px-3 py-1.5 text-xs font-bold text-[#1B4BFF] transition-colors hover:bg-[#E8EEFF] dark:border-[#4F7BFF]/40 dark:bg-[#1A1815] dark:text-[#7FA2FF]"
                    >
                      Retry
                    </button>
                  </div>
                ) : null}

                {shouldShowBoardSkeleton ? <SkeletonTable type={selectedBoard} /> : null}

                {!shouldShowBoardSkeleton && error ? (
                  <div className="rounded-[12px] border border-[#F5C2C7] bg-[#FFF5F5] px-3 py-3 text-sm text-[#B42318] dark:border-[#5C2329] dark:bg-[#2A1517] dark:text-[#F87171]">
                    <p>{error}</p>
                    <button
                      type="button"
                      onClick={() => void loadLeaderboard({ manual: true })}
                      className="mt-3 inline-flex items-center justify-center rounded-full border border-[#F5C2C7] bg-[#FCFBF8] px-3 py-1.5 text-xs font-bold text-[#B42318] transition-colors hover:bg-[#FFF5F5] dark:border-[#5C2329] dark:bg-[#1A1815] dark:text-[#F87171]"
                    >
                      Retry leaderboard
                    </button>
                  </div>
                ) : null}

                {!shouldShowBoardSkeleton && !error && !hasVisibleEntries ? (
                  <div className="rounded-[12px] border border-[#DDD5C7] bg-[#F4EFE6] px-3 py-5 text-center text-sm text-[#7C756B] dark:border-[#2E2A24] dark:bg-[#23201B]">
                    No leaderboard data yet.
                  </div>
                ) : null}

                {!shouldShowBoardSkeleton && !error && hasVisibleEntries ? (
                  <div className="space-y-1.5">
                    {pinnedViewerEntry ? (
                      <LeaderboardRow
                        type={selectedBoard}
                        entry={pinnedViewerEntry}
                        columns={boardColumns}
                        label={getRowUsername(viewerProfile, pinnedViewerEntry.address)}
                        avatarSrc={viewerAvatar || pinnedViewerEntry.profile?.pfpUrl || ""}
                        isViewer
                        badge="You"
                        sort={referralSort}
                      />
                    ) : null}

                    {displayEntries.map((entry, index) => {
                      const isViewer =
                        Boolean(normalizedAddress) &&
                        entry.address.toLowerCase() === normalizedAddress;

                      return (
                        <LeaderboardRow
                          key={`${selectedBoard}-${entry.userId}-${entry.rank}-${index}`}
                          type={selectedBoard}
                          entry={entry}
                          columns={boardColumns}
                          label={getRowUsername(entry.profile, entry.address)}
                          avatarSrc={entry.profile?.pfpUrl || ""}
                          isViewer={isViewer}
                          badge={isViewer ? "You" : undefined}
                          animationDelayMs={index * 40}
                          sort={referralSort}
                        />
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {!shouldShowBoardSkeleton && !error && totalPages > 1 ? (
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 px-3 pb-4 sm:px-4">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                    disabled={currentPage <= 1}
                    className="flex !h-[32px] !max-h-[32px] !min-h-0 items-center justify-center rounded-full border border-[#DDD5C7] bg-[#FCFBF8] px-3 text-xs font-bold leading-none text-[#57524A] transition-colors hover:border-[#1B4BFF] hover:text-[#161513] disabled:cursor-not-allowed disabled:opacity-45 dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]"
                  >
                    Prev
                  </button>

                  {visiblePages.map((page, index) =>
                    page === "ellipsis" ? (
                      <span
                        key={`ellipsis-${index}`}
                        className="flex h-[32px] w-[32px] items-center justify-center text-xs font-semibold leading-none text-[#7C756B]"
                      >
                        ...
                      </span>
                    ) : (
                      <button
                        key={page}
                        type="button"
                        onClick={() => setCurrentPage(page)}
                        className={`flex !h-[32px] !max-h-[32px] !min-h-0 w-[32px] !min-w-0 items-center justify-center rounded-full border font-mono text-xs font-bold leading-none transition-colors ${
                          page === currentPage
                            ? "border-[#1B4BFF] bg-[#1B4BFF] text-white dark:border-[#4F7BFF] dark:bg-[#4F7BFF]"
                            : "border-[#DDD5C7] bg-[#FCFBF8] text-[#57524A] hover:border-[#1B4BFF] hover:text-[#161513] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]"
                        }`}
                      >
                        {page}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                    disabled={currentPage >= totalPages}
                    className="flex !h-[32px] !max-h-[32px] !min-h-0 items-center justify-center rounded-full border border-[#DDD5C7] bg-[#FCFBF8] px-3 text-xs font-bold leading-none text-[#57524A] transition-colors hover:border-[#1B4BFF] hover:text-[#161513] disabled:cursor-not-allowed disabled:opacity-45 dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]"
                  >
                    Next
                  </button>
                </div>
              ) : null}
            </section>
          )}
        </div>
      </section>
    </div>
  );
}
