"use client";

import Link from "next/link";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAccount, useSignMessage } from "wagmi";
import type { Hex } from "viem";
import {
  buildDiscordAccountMessage,
  buildXAccountMessage,
  createXConnectUrl,
  fetchQuestBoard,
  getDiscordConnectUrl,
  syncSwapQuestActivity,
  syncSweepQuestActivity,
  startQuest,
  verifyDiscordJoin,
  verifyDelayQuest,
  verifyXPost,
} from "@/lib/quests";
import { emitDataInvalidation, subscribeToDataInvalidation } from "@/lib/clientEvents";
import { clearPointsSummaryCache, fetchPointsSummary } from "@/lib/points";
import { buildReferralLink } from "@/lib/referrals";
import { PremiumQuestBackground } from "@/components/quests/PremiumQuestBackground";
import { WalletConnectButton } from "@/components/wallet/WalletConnectButton";
import type { QuestItem } from "@/types/quests";

type CategoryFilter = "social" | "onchain";
type PendingState = Record<string, boolean>;
type PostInputState = Record<string, string>;
type QuestInlineErrorState = Record<string, string>;
type PostVerificationFailureState = Record<string, boolean>;
type ReferralLinkState = {
  code: string;
  unlocked: boolean;
  isLoading: boolean;
  error: string | null;
};

const GENERAL_CAMPAIGN_KEY = "general";
const SHARE_REFERRAL_PLACEHOLDER_CODE = "DUST-T53WW";
const SHARE_REFERRAL_PLACEHOLDER_LINK =
  "https://app.dustswap.wtf/?ref=DUST-T53WW";

const CATEGORY_TABS = [
  { key: "social", label: "Social" },
  { key: "onchain", label: "Onchain" },
] as const;

const ONCHAIN_WINDOWS = [
  { key: "once", label: "Once" },
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
] as const;
const AUTO_ONCHAIN_SYNC_RETRY_DELAYS_MS = [0, 30_000, 120_000] as const;
const AUTO_ONCHAIN_SYNC_SESSION_KEY = "dustswap.quest.autoSwapSync";
const AUTO_ONCHAIN_SYNC_SESSION_TTL_MS = 10 * 60 * 1000;

function getDisplayError(error: unknown) {
  const message = (error as Error)?.message || "Request failed";
  if (message === "Failed to fetch") {
    return "Could not reach the quest API. Check NEXT_PUBLIC_API_URL and make sure it uses the Railway root URL without /api.";
  }

  return message;
}

function getAutoOnchainSyncSessionKey(address: string) {
  return `${AUTO_ONCHAIN_SYNC_SESSION_KEY}:${address.toLowerCase()}`;
}

function wasAutoOnchainSyncRecentlyScheduled(address: string) {
  try {
    const raw = window.sessionStorage.getItem(getAutoOnchainSyncSessionKey(address));
    const scheduledAt = raw ? Number(raw) : 0;

    return (
      Number.isFinite(scheduledAt) &&
      scheduledAt > 0 &&
      Date.now() - scheduledAt < AUTO_ONCHAIN_SYNC_SESSION_TTL_MS
    );
  } catch {
    return false;
  }
}

function markAutoOnchainSyncScheduled(address: string) {
  try {
    window.sessionStorage.setItem(
      getAutoOnchainSyncSessionKey(address),
      String(Date.now())
    );
  } catch {
    // Ignore storage failures in private mode; the in-memory guard still applies.
  }
}

function formatPoints(points: number) {
  return `${points.toLocaleString()} PP`;
}

function formatXUsernameDisplay(value?: string | null) {
  if (!value) {
    return "";
  }

  return value.startsWith("@") ? value : `@${value}`;
}

function formatDiscordName(input?: {
  displayName?: string | null;
  username?: string | null;
}) {
  return input?.displayName || input?.username || "Discord connected";
}

function getDiscordInviteUrl(quest?: QuestItem | null) {
  return (
    process.env.NEXT_PUBLIC_DISCORD_INVITE_URL ||
    quest?.ctaUrl ||
    (typeof quest?.rules.externalUrl === "string" ? quest.rules.externalUrl : "") ||
    ""
  );
}

function getDiscordVerifyMessage(error?: string | null) {
  if (error === "DISCORD_NOT_CONNECTED") {
    return "Connect Discord first.";
  }

  if (error === "DISCORD_USER_NOT_IN_GUILD") {
    return "Join our Discord, then verify again.";
  }

  if (error === "DISCORD_RATE_LIMITED") {
    return "Verification is rate limited. Try again shortly.";
  }

  return "Discord verification is temporarily unavailable.";
}

function getDiscordConnectMessage(error?: string | null) {
  if (!error) {
    return "Discord connection failed. Please try again.";
  }

  if (error === "DISCORD_OAUTH_STATE_INVALID") {
    return "Discord connection expired. Please try again.";
  }

  if (error === "DISCORD_OAUTH_EXCHANGE_FAILED") {
    return "Discord connection failed. Check the Discord app secret and redirect URL in Railway.";
  }

  if (error === "DISCORD_NOT_CONFIGURED") {
    return "Discord is not configured on the API server.";
  }

  return getDiscordVerifyMessage(error);
}

function getPostRequirementHint(quest: QuestItem) {
  const ruleTokens = Array.isArray(quest.rules.requiredAnyOf)
    ? quest.rules.requiredAnyOf
    : [
        ...(Array.isArray(quest.rules.requiredMentionsAny)
          ? quest.rules.requiredMentionsAny
          : []),
        ...(Array.isArray(quest.rules.requiredHashtags)
          ? quest.rules.requiredHashtags
          : []),
        ...(quest.rules.requiredMention ? [quest.rules.requiredMention] : []),
      ];

  const cleaned = (
    ruleTokens.length > 0 || quest.actionType !== "share_referral_x"
      ? ruleTokens
      : ["@DustswapOnBase"]
  )
    .map((value) => String(value).trim())
    .filter(Boolean);

  if (cleaned.length === 0) {
    return null;
  }

  return `Add at least one: ${cleaned.join("  ")}`;
}

function formatWindowLabel(windowType: QuestItem["progressWindow"]) {
  if (windowType === "daily") {
    return "Daily";
  }

  if (windowType === "weekly") {
    return "Weekly";
  }

  return "Once";
}

function getCountdownLabel(nextVerificationAt?: string | null) {
  if (!nextVerificationAt) {
    return null;
  }

  const diff = new Date(nextVerificationAt).getTime() - Date.now();
  if (diff <= 0) {
    return "Verify";
  }

  return `Verify in ${Math.ceil(diff / 1000)}s`;
}

function getProgressPercent(progressValue: number, targetValue: number) {
  if (!targetValue) {
    return 0;
  }

  return Math.min(100, Math.round((progressValue / targetValue) * 100));
}

function normalizeQuestUrl(quest: QuestItem) {
  if (quest.ctaUrl) {
    return quest.ctaUrl;
  }

  if (typeof quest.rules.externalUrl === "string") {
    return quest.rules.externalUrl;
  }

  return null;
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isShareReferralXQuest(quest: QuestItem) {
  const rules = quest.rules as QuestItem["rules"] & Record<string, unknown>;
  return (
    quest.platform === "x" &&
    quest.verificationType === "x_post_link" &&
    (quest.actionType === "share_referral_x" ||
      quest.rules.requireUserReferralLink === true ||
      rules.require_user_referral_link === true)
  );
}

function replaceReferralLinkTemplate(input: {
  text: string;
  referralCode: string;
  referralLink: string;
}) {
  const { text, referralCode, referralLink } = input;
  const referralCodePattern = "[A-Za-z0-9-]+";
  const appReferralUrlPattern = new RegExp(
    `https?:\\/\\/app\\.dustswap\\.wtf\\/?\\?ref=${referralCodePattern}`,
    "gi"
  );
  const placeholderRefPattern = new RegExp(
    `ref=${escapeRegex(SHARE_REFERRAL_PLACEHOLDER_CODE)}`,
    "gi"
  );

  return text
    .replace(new RegExp(escapeRegex(SHARE_REFERRAL_PLACEHOLDER_LINK), "g"), referralLink)
    .replace(appReferralUrlPattern, referralLink)
    .replace(placeholderRefPattern, `ref=${referralCode}`);
}

function textContainsReferralCode(text: string, referralCode: string) {
  const escapedCode = escapeRegex(referralCode);
  return new RegExp(
    `(?:^|[?&#\\s])ref=${escapedCode}(?:$|[^a-z0-9-])`,
    "i"
  ).test(text);
}

function decodeIntentText(value: string) {
  let current = value;

  for (let index = 0; index < 2; index += 1) {
    try {
      const decoded = decodeURIComponent(current);
      if (decoded === current) {
        break;
      }
      current = decoded;
    } catch {
      break;
    }
  }

  return current;
}

function buildShareReferralXIntentUrl(
  configuredUrl: string | null,
  referralCode: string,
  referralLink: string
) {
  if (!configuredUrl || !referralCode || !referralLink) {
    return null;
  }

  try {
    const url = new URL(configuredUrl);
    const params = new URLSearchParams(url.search);
    const text = decodeIntentText(params.get("text") || "");
    if (!text) {
      return null;
    }

    const nextText = replaceReferralLinkTemplate({
      text,
      referralCode,
      referralLink,
    });

    if (!textContainsReferralCode(nextText, referralCode)) {
      return null;
    }

    params.set("text", nextText);
    url.search = params.toString();
    return url.toString();
  } catch {
    return null;
  }
}

function getNextResetTime(windowType: QuestItem["progressWindow"], now = new Date()) {
  if (windowType === "daily") {
    return new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
    );
  }

  if (windowType === "weekly") {
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    );
    const day = start.getUTCDay() || 7;
    start.setUTCDate(start.getUTCDate() - (day - 1));
    start.setUTCHours(0, 0, 0, 0);

    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 7);
    return end;
  }

  return null;
}

function formatResetCountdown(windowType: QuestItem["progressWindow"]) {
  const resetAt = getNextResetTime(windowType);
  if (!resetAt) {
    return "Open";
  }

  const diff = resetAt.getTime() - Date.now();
  if (diff <= 0) {
    return "Resetting";
  }

  const totalMinutes = Math.ceil(diff / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return `Reset in ${days}d ${hours}h`;
  }

  if (hours > 0) {
    return `Reset in ${hours}h ${minutes}m`;
  }

  return `Reset in ${minutes}m`;
}

function formatEndCountdown(endsAt: string) {
  const endMs = new Date(endsAt).getTime();
  if (Number.isNaN(endMs)) {
    return "Open";
  }

  const diff = endMs - Date.now();
  if (diff <= 0) {
    return "Ending";
  }

  const totalMinutes = Math.ceil(diff / 60000);
  if (!Number.isFinite(totalMinutes) || totalMinutes < 0) {
    return "Open";
  }
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return `Ending in ${days}d ${hours}h`;
  }

  if (hours > 0) {
    return `Ending in ${hours}h ${minutes}m`;
  }

  return `Ending in ${minutes}m`;
}

function isSweepQuest(quest: QuestItem) {
  return (
    quest.actionType === "sweep_volume" ||
    quest.actionType === "sweep_count" ||
    quest.actionType === "sweep_tokens_at_once" ||
    quest.actionType === "sweep_tokens_total"
  );
}

// Sweep quests track token counts for every metric except volume (USD).
function isCountStyleQuest(quest: QuestItem) {
  return (
    quest.actionType === "swap_count" ||
    quest.actionType === "sweep_count" ||
    quest.actionType === "sweep_tokens_at_once" ||
    quest.actionType === "sweep_tokens_total"
  );
}

function formatGoalValue(quest: QuestItem) {
  const targetValue = Number(quest.targetValue || 0);
  const formattedTarget = targetValue.toLocaleString(undefined, {
    maximumFractionDigits: Number.isInteger(targetValue) ? 0 : 6,
  });

  if (quest.actionType === "swap_volume" || quest.actionType === "sweep_volume") {
    return `$${formattedTarget}`;
  }

  if (quest.actionType === "swap_count") {
    return `${formattedTarget} swaps`;
  }

  if (quest.actionType === "sweep_count") {
    return `${formattedTarget} sweeps`;
  }

  if (quest.actionType === "sweep_tokens_at_once") {
    return `${formattedTarget} tokens in one sweep`;
  }

  if (quest.actionType === "sweep_tokens_total") {
    return `${formattedTarget} tokens`;
  }

  return "1 action";
}

function formatProgressValue(quest: QuestItem, value: number) {
  const numericValue = Number(value || 0);

  if (isCountStyleQuest(quest)) {
    return numericValue.toLocaleString();
  }

  return `$${numericValue.toLocaleString(undefined, {
    maximumFractionDigits: 2,
  })}`;
}

function StatusPill({ quest }: { quest: QuestItem }) {
  if (quest.progress?.completedAt) {
    return (
      <span className="quest-status-pill rounded-full border border-[#B6E2CA] bg-[#DFF2E8] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#157347] dark:border-[#157347]/40 dark:bg-[#157347]/20 dark:text-[#4ADE80]">
        Completed
      </span>
    );
  }

  if (quest.progress?.status === "retry_required") {
    return (
      <span className="quest-status-pill rounded-full border border-[#F5C2C7] bg-[#FFF5F5] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#B42318] dark:border-[#5C2329] dark:bg-[#2A1517] dark:text-[#F87171]">
        Retry
      </span>
    );
  }

  if (quest.progress?.status === "pending_review") {
    return (
      <span className="quest-status-pill rounded-full border border-[#C9D6FF] bg-[#E8EEFF] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#102A7A] dark:border-[#4F7BFF]/35 dark:bg-[#172554]/50 dark:text-[#BFD1FF]">
        Pending Review
      </span>
    );
  }

  if (quest.progressWindow === "daily" || quest.progressWindow === "weekly") {
    return (
      <span className="quest-status-pill rounded-full border border-[#C9D6FF] bg-[#E8EEFF] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#1B4BFF] dark:border-[#4F7BFF]/35 dark:bg-[#172554]/50 dark:text-[#7FA2FF]">
        {formatResetCountdown(quest.progressWindow)}
      </span>
    );
  }

  if (quest.endsAt) {
    return (
      <span className="quest-status-pill rounded-full border border-[#F5C2C7] bg-[#FFF5F5] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#B42318] dark:border-[#5C2329] dark:bg-[#2A1517] dark:text-[#F87171]">
        {formatEndCountdown(quest.endsAt)}
      </span>
    );
  }

  return (
    <span className="quest-status-pill rounded-full border border-[#DDD5C7] bg-[#EFE9DC] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#57524A] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]">
      Open
    </span>
  );
}

function WindowPill({ quest }: { quest: QuestItem }) {
  return (
    <span className="quest-window-pill rounded-full border border-[#DDD5C7] bg-[#FCFBF8] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#57524A] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]">
      {formatWindowLabel(quest.progressWindow)}
    </span>
  );
}

function CompletedStamp() {
  return (
    <div className="pointer-events-none absolute inset-x-[-8%] top-6 rotate-[-10deg] border-y border-[#B6E2CA] bg-[#DFF2E8]/95 py-1 text-center text-[9px] font-bold tracking-[0.44em] text-[#157347] dark:border-[#157347]/40 dark:bg-[#143726]/95 dark:text-[#4ADE80]">
      COMPLETED
    </div>
  );
}

function InfoChip({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="quest-info-chip rounded-[14px] border border-[#DDD5C7] bg-[#F4EFE6] px-3 py-2 dark:border-[#2E2A24] dark:bg-[#23201B]">
      <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#7C756B] dark:text-[#8D8579]">
        {label}
      </p>
      <p className="mt-1 truncate font-mono text-sm font-bold tabular-nums text-[#161513] dark:text-[#F4EFE6]">{value}</p>
    </div>
  );
}

function SectionBadge({ label, count }: { label: string; count: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="quest-section-badge rounded-full border border-[#C9D6FF] bg-[#E8EEFF] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.2em] text-[#1B4BFF] dark:border-[#4F7BFF]/35 dark:bg-[#172554]/50 dark:text-[#7FA2FF]">
        {label}
      </span>
      <span className="text-[11px] font-medium text-[#7C756B] dark:text-[#8D8579]">
        {count} quest{count === 1 ? "" : "s"}
      </span>
    </div>
  );
}

function CategorySectionIntro({
  title,
  badgeLabel,
  count,
}: {
  title: string;
  badgeLabel: string;
  count: number;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h3 className="font-editorial text-2xl font-medium tracking-[-0.02em] text-[#161513] sm:text-[1.75rem] dark:text-[#F4EFE6]">
          {title}
        </h3>
      </div>
      <SectionBadge label={badgeLabel} count={count} />
    </div>
  );
}

export function QuestBoard() {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("social");
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [board, setBoard] = useState<Awaited<ReturnType<typeof fetchQuestBoard>> | null>(null);
  const [pending, setPending] = useState<PendingState>({});
  const [postInputs, setPostInputs] = useState<PostInputState>({});
  const [questInlineErrors, setQuestInlineErrors] = useState<QuestInlineErrorState>({});
  const [postVerificationFailures, setPostVerificationFailures] =
    useState<PostVerificationFailureState>({});
  const [referralLinkState, setReferralLinkState] = useState<ReferralLinkState>({
    code: "",
    unlocked: false,
    isLoading: false,
    error: null,
  });
  const [isConnectingX, setIsConnectingX] = useState(false);
  const [isConnectingDiscord, setIsConnectingDiscord] = useState(false);
  const autoSyncedAddressRef = useRef<string | null>(null);

  const loadBoard = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;

      if (silent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      setError(null);

      try {
        const data = await fetchQuestBoard(address);
        if (!data.success) {
          throw new Error(data.error || "Failed to load quests");
        }

        setBoard(data);
      } catch (loadError) {
        setError(getDisplayError(loadError));
      } finally {
        if (silent) {
          setIsRefreshing(false);
        } else {
          setIsLoading(false);
        }
      }
    },
    [address]
  );

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  const loadReferralLinkState = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!address) {
        setReferralLinkState({
          code: "",
          unlocked: false,
          isLoading: false,
          error: null,
        });
        return;
      }

      const silent = options?.silent ?? false;
      if (!silent) {
        setReferralLinkState((current) => ({
          ...current,
          isLoading: true,
          error: null,
        }));
      }

      try {
        const summary = await fetchPointsSummary(address);
        if (!summary.success) {
          throw new Error(summary.error || "Failed to load referral link");
        }

        const code = summary.referral?.code || summary.balance?.referralCode || "";
        const unlocked =
          summary.referral?.unlocked === true ||
          Boolean(summary.balance?.lastCheckIn);

        setReferralLinkState({
          code,
          unlocked,
          isLoading: false,
          error: null,
        });
      } catch (referralError) {
        setReferralLinkState((current) => ({
          ...current,
          isLoading: false,
          error: getDisplayError(referralError),
        }));
      }
    },
    [address]
  );

  useEffect(() => {
    void loadReferralLinkState();
  }, [loadReferralLinkState]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setBoard((current) => (current ? { ...current } : current));
    }, 1000);

    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const handleFocus = () => {
      void loadBoard({ silent: true });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void loadBoard({ silent: true });
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [loadBoard]);

  useEffect(() => {
    return subscribeToDataInvalidation("quests", () => {
      startTransition(() => {
        void loadBoard({ silent: true });
      });
    });
  }, [loadBoard]);

  useEffect(() => {
    return subscribeToDataInvalidation("points", () => {
      startTransition(() => {
        void loadReferralLinkState({ silent: true });
      });
    });
  }, [loadReferralLinkState]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleDiscordOAuthMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) {
        return;
      }

      const payload = event.data as {
        type?: string;
        success?: boolean;
        error?: string | null;
        username?: string | null;
      };

      if (payload?.type !== "dustswap:discord-oauth") {
        return;
      }

      setIsConnectingDiscord(false);
      if (payload.success) {
        setMessage(
          payload.username
            ? `Discord connected as ${payload.username}.`
            : "Discord connected."
        );
        emitDataInvalidation(["quests", "profile"], "discord-connected");
        void loadBoard({ silent: true });
        return;
      }

      setError(getDiscordConnectMessage(payload.error));
      void loadBoard({ silent: true });
    };

    window.addEventListener("message", handleDiscordOAuthMessage);
    return () => window.removeEventListener("message", handleDiscordOAuthMessage);
  }, [loadBoard]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const linked = params.get("discord_linked");
    const errorParam = params.get("discord_error");
    const username = params.get("discord_username");
    if (!linked && !errorParam) {
      return;
    }

    if (linked === "1") {
      setMessage(username ? `Discord connected as ${username}.` : "Discord connected.");
      emitDataInvalidation(["quests", "profile"], "discord-connected");
      void loadBoard({ silent: true });
    } else {
      setError(getDiscordConnectMessage(errorParam));
    }

    params.delete("discord_linked");
    params.delete("discord_error");
    params.delete("discord_username");
    const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", nextUrl);
  }, [loadBoard]);

  const linkedXAccount = board?.linkedAccounts?.x;
  const isXConnected = linkedXAccount?.connected === true;
  const savedXUsername = formatXUsernameDisplay(linkedXAccount?.username);
  const linkedDiscordAccount = board?.linkedAccounts?.discord;
  const isDiscordConnected = linkedDiscordAccount?.connected === true;
  const isDiscordJoined = linkedDiscordAccount?.joined === true;
  const discordDisplayName = formatDiscordName(linkedDiscordAccount);

  const visibleQuests = useMemo(() => {
    return (board?.quests || []).filter(
      (quest) => quest.campaignKey === GENERAL_CAMPAIGN_KEY
    );
  }, [board?.quests]);

  const activeVisibleQuests = useMemo(() => {
    return visibleQuests.filter((quest) => {
      if (quest.progressWindow === "once" && quest.progress?.completedAt) {
        return false;
      }

      return true;
    });
  }, [visibleQuests]);

  const socialQuests = useMemo(() => {
    return activeVisibleQuests.filter((quest) => quest.category === "social");
  }, [activeVisibleQuests]);

  const onchainQuests = useMemo(() => {
    return activeVisibleQuests.filter((quest) => quest.category === "onchain");
  }, [activeVisibleQuests]);

  // Split onchain quests by their source app first — DustSweep (/dustsweep)
  // quests on top, Swap (/swap) quests below — then group each source by
  // window (once/daily/weekly). The Swap group matches "everything that is not
  // a sweep" so no onchain quest can ever be dropped from the board, even if a
  // new swap-style action type is added later.
  const onchainSourceSections = useMemo(() => {
    const sources = [
      {
        key: "sweep",
        label: "DustSweep",
        quests: onchainQuests.filter((quest) => isSweepQuest(quest)),
      },
      {
        key: "swap",
        label: "Swap",
        quests: onchainQuests.filter((quest) => !isSweepQuest(quest)),
      },
    ];

    return sources
      .map((source) => ({
        ...source,
        windows: ONCHAIN_WINDOWS.map((section) => ({
          ...section,
          quests: source.quests.filter(
            (quest) => quest.progressWindow === section.key
          ),
        })).filter((section) => section.quests.length > 0),
      }))
      .filter((source) => source.quests.length > 0);
  }, [onchainQuests]);

  const primaryQuests = categoryFilter === "social" ? socialQuests : onchainQuests;

  const completedCount = visibleQuests.filter(
    (quest) => quest.progress?.completedAt
  ).length;

  function refreshWithMessage(nextMessage?: string, reason = "quest-update") {
    if (nextMessage) {
      setMessage(nextMessage);
    }

    emitDataInvalidation("quests", reason);
  }

  function clearQuestInlineError(questId: string) {
    setQuestInlineErrors((current) => {
      if (!current[questId]) {
        return current;
      }

      const next = { ...current };
      delete next[questId];
      return next;
    });
    setPostVerificationFailures((current) => {
      if (!current[questId]) {
        return current;
      }

      const next = { ...current };
      delete next[questId];
      return next;
    });
  }

  function clearPostVerificationFailure(questId: string) {
    setPostVerificationFailures((current) => {
      if (!current[questId]) {
        return current;
      }

      const next = { ...current };
      delete next[questId];
      return next;
    });
  }

  function setQuestInlineError(questId: string, nextError: string) {
    setQuestInlineErrors((current) => ({
      ...current,
      [questId]: nextError,
    }));
  }

  const syncOnchainProgress = useCallback(
    async (options?: { force?: boolean; visible?: boolean }) => {
      if (!address) {
        if (options?.visible) {
          setError("Connect your wallet first");
        }
        return;
      }

      const visible = options?.visible ?? false;
      if (visible) {
        setIsRefreshing(true);
        setMessage("Checking your latest swap & sweep progress...");
        setError(null);
      }

      let syncIssue: string | null = null;

      try {
        // Swap and sweep quests read independent capture tables, so sync both.
        // Swap sync drives error/import state; a sweep sync hiccup must not
        // break the swap flow, so it is tolerated.
        const [response, sweepResponse] = await Promise.all([
          syncSwapQuestActivity(address, {
            force: options?.force ?? false,
          }),
          syncSweepQuestActivity(address).catch(() => null),
        ]);
        if (!response.success) {
          throw new Error(response.error || "Failed to sync recent swaps");
        }

        const importedCount = response.importedHashes?.length || 0;
        const completedCount =
          (response.completedQuests?.length || 0) +
          (sweepResponse?.completedQuests?.length || 0);

        if (importedCount > 0 || completedCount > 0) {
          clearPointsSummaryCache(address);
          emitDataInvalidation("quests", visible ? "quest-manual-sync" : "quest-auto-sync");
        } else if (visible) {
          emitDataInvalidation("quests", "quest-manual-sync");
        }

        if (importedCount > 0) {
          emitDataInvalidation(
            "profile",
            visible ? "quest-manual-sync:swap-imported" : "quest-auto-sync:swap-imported"
          );
          emitDataInvalidation(
            "leaderboard",
            visible ? "quest-manual-sync:swap-imported" : "quest-auto-sync:swap-imported"
          );
        }

        if (completedCount > 0) {
          emitDataInvalidation(
            ["leaderboard", "points"],
            visible ? "quest-manual-sync:quest-completed" : "quest-auto-sync:quest-completed"
          );
        }
      } catch (syncError) {
        syncIssue = getDisplayError(syncError);
      } finally {
        if (visible) {
          if (syncIssue) {
            setError(syncIssue);
          }
          setIsRefreshing(false);
        }
      }
    },
    [address]
  );

  useEffect(() => {
    if (!isConnected || !address) {
      autoSyncedAddressRef.current = null;
      return;
    }

    const normalizedAddress = address.toLowerCase();
    if (!board?.success || onchainQuests.length === 0) {
      return;
    }

    if (
      autoSyncedAddressRef.current === normalizedAddress ||
      wasAutoOnchainSyncRecentlyScheduled(normalizedAddress)
    ) {
      return;
    }

    autoSyncedAddressRef.current = normalizedAddress;
    markAutoOnchainSyncScheduled(normalizedAddress);
    const timerIds = AUTO_ONCHAIN_SYNC_RETRY_DELAYS_MS.map((delayMs) =>
      window.setTimeout(() => {
        void syncOnchainProgress({ force: false, visible: false });
      }, delayMs)
    );

    return () => {
      for (const timerId of timerIds) {
        window.clearTimeout(timerId);
      }
    };
  }, [address, board?.success, isConnected, onchainQuests.length, syncOnchainProgress]);

  async function handleOnchainRefresh() {
    if (!address) {
      setError("Connect your wallet first");
      return;
    }

    await syncOnchainProgress({ force: true, visible: true });
  }

  function openExternal(url: string) {
    if (typeof window === "undefined") {
      return;
    }

    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.click();
    }
  }

  async function handleConnectX(returnPath = "/quests") {
    if (!address) {
      setError("Connect your wallet first");
      return;
    }

    if (isConnectingX) {
      return;
    }

    setError(null);
    setMessage(null);
    setIsConnectingX(true);

    try {
      const returnTo =
        typeof window !== "undefined"
          ? new URL(returnPath, window.location.origin).toString()
          : returnPath;
      const messageToSign = buildXAccountMessage(address, "connect-x");
      const signature = (await signMessageAsync({
        message: messageToSign,
      })) as Hex;
      const response = await createXConnectUrl({
        address,
        message: messageToSign,
        signature,
        returnTo,
      });

      if (!response.success || !response.authUrl) {
        throw new Error(response.error || "Failed to start X connection");
      }

      window.location.assign(response.authUrl);
    } catch (connectError) {
      setError(getDisplayError(connectError));
      setIsConnectingX(false);
    }
  }

  async function handleConnectDiscord() {
    if (!address) {
      setError("Connect your wallet first");
      return;
    }

    if (isConnectingDiscord) {
      return;
    }

    setError(null);
    setMessage("Approve the wallet signature first. Discord will open automatically.");
    setIsConnectingDiscord(true);

    try {
      const returnTo =
        typeof window !== "undefined"
          ? new URL("/quests", window.location.origin).toString()
          : "/quests";
      const messageToSign = buildDiscordAccountMessage(address, "connect-discord");
      const signature = (await signMessageAsync({
        message: messageToSign,
      })) as Hex;

      const authUrl = getDiscordConnectUrl({
        address,
        message: messageToSign,
        signature,
        returnTo,
      });
      window.location.assign(authUrl);
    } catch (connectError) {
      setError(getDisplayError(connectError));
      setIsConnectingDiscord(false);
    }
  }

  async function handleVerifyDiscordJoin(quest: QuestItem) {
    if (!address) {
      setError("Connect your wallet first");
      return;
    }

    if (!isDiscordConnected) {
      await handleConnectDiscord();
      return;
    }

    setPending((current) => ({ ...current, [quest.id]: true }));
    setError(null);
    setMessage(null);

    try {
      const response = await verifyDiscordJoin({
        address,
        questId: quest.id,
      });

      if (!response.success) {
        throw new Error(response.message || getDiscordVerifyMessage(response.error));
      }

      clearPointsSummaryCache(address);
      refreshWithMessage(
        `Discord verified. You earned ${formatPoints(response.awardedPoints || 0)}.`,
        "discord-join-verified"
      );
      emitDataInvalidation(["leaderboard", "points", "profile"], "discord-join-verified");
    } catch (verifyError) {
      setError(getDisplayError(verifyError));
    } finally {
      setPending((current) => ({ ...current, [quest.id]: false }));
    }
  }

  async function handleDelayQuestStart(quest: QuestItem) {
    if (!address) {
      setError("Connect your wallet first");
      return;
    }

    const questUrl = normalizeQuestUrl(quest);
    if (!questUrl) {
      setError("This quest is missing a destination URL");
      return;
    }

    if (quest.platform === "x" && !isXConnected && quest.actionType !== "follow") {
      await handleConnectX("/quests");
      return;
    }

    setPending((current) => ({ ...current, [quest.id]: true }));
    openExternal(questUrl);

    if (quest.platform === "x" && !isXConnected && quest.actionType === "follow") {
      setMessage("Follow on X, then connect X here to verify.");
      setPending((current) => ({ ...current, [quest.id]: false }));
      return;
    }

    try {
      const response = await startQuest(quest.id, address);
      if (!response.success) {
        throw new Error(response.error || "Failed to start quest");
      }

      refreshWithMessage(
        response.status === "pending_review"
          ? "Task submitted for review."
          : "Quest opened. Come back when verify unlocks.",
        "quest-started"
      );
    } catch (startError) {
      setError(getDisplayError(startError));
    } finally {
      setPending((current) => ({ ...current, [quest.id]: false }));
    }
  }

  async function handleDelayVerify(quest: QuestItem) {
    if (!address) {
      setError("Connect your wallet first");
      return;
    }

    if (quest.platform === "x" && !isXConnected) {
      await handleConnectX("/quests");
      return;
    }

    setPending((current) => ({ ...current, [quest.id]: true }));

    try {
      const response = await verifyDelayQuest(quest.id, address);
      if (!response.success && response.status === "cooldown") {
        setMessage(`Give it ${response.remainingSeconds || 1}s more before verifying.`);
        return;
      }

      if (!response.success && response.status === "retry_required") {
        setMessage(response.message || "Revisit the task once more, then verify again.");
        emitDataInvalidation("quests", "quest-retry-required");
      } else if (!response.success) {
        throw new Error(response.error || "Verification failed");
      } else if (response.status === "pending_review") {
        setMessage(response.message || "Task submitted for review.");
        emitDataInvalidation("quests", "delay-quest-pending-review");
      } else {
        setMessage(`Quest completed. You earned ${formatPoints(response.awardedPoints || 0)}.`);
        clearPointsSummaryCache(address);
        emitDataInvalidation(["leaderboard", "points", "quests"], "delay-quest-verified");
      }
    } catch (verifyError) {
      setError(getDisplayError(verifyError));
    } finally {
      setPending((current) => ({ ...current, [quest.id]: false }));
    }
  }

  async function handleVerifyPost(quest: QuestItem) {
    setError(null);
    setMessage(null);
    clearQuestInlineError(quest.id);

    if (!address) {
      clearPostVerificationFailure(quest.id);
      setQuestInlineError(quest.id, "Connect your wallet first");
      return;
    }

    if (!isXConnected) {
      clearPostVerificationFailure(quest.id);
      await handleConnectX("/quests");
      return;
    }

    const postUrl = postInputs[quest.id]?.trim();
    if (!postUrl) {
      clearPostVerificationFailure(quest.id);
      setQuestInlineError(quest.id, "Paste your X post link first");
      return;
    }

    setPending((current) => ({ ...current, [quest.id]: true }));

    try {
      const response = await verifyXPost(quest.id, address, postUrl);
      if (!response.success) {
        throw new Error(response.error || "Post verification failed");
      }

      setPostInputs((current) => ({ ...current, [quest.id]: "" }));
      clearQuestInlineError(quest.id);
      clearPostVerificationFailure(quest.id);
      clearPointsSummaryCache(address);
      refreshWithMessage(
        `Post verified. You earned ${formatPoints(response.awardedPoints || 0)}.`,
        "x-post-verified"
      );
      emitDataInvalidation(["leaderboard", "points"], "x-post-verified");
    } catch (verifyError) {
      setPostVerificationFailures((current) => ({
        ...current,
        [quest.id]: true,
      }));
      setQuestInlineError(quest.id, getDisplayError(verifyError));
    } finally {
      setPending((current) => ({ ...current, [quest.id]: false }));
    }
  }

  function renderQuestCard(quest: QuestItem) {
    const configuredQuestUrl = normalizeQuestUrl(quest);
    const countdownLabel = getCountdownLabel(quest.progress?.nextVerificationAt);
    const progressValue = Number(quest.progress?.value || 0);
    const percent = getProgressPercent(progressValue, quest.targetValue);
    const isDone = Boolean(quest.progress?.completedAt);
    const isPendingReview = quest.progress?.status === "pending_review";
    const isPending = Boolean(pending[quest.id]);
    const inlineError = questInlineErrors[quest.id];
    const canVerifyDelay =
      quest.progress?.nextVerificationAt &&
      new Date(quest.progress.nextVerificationAt).getTime() <= Date.now();
    const isXQuest = quest.platform === "x";
    const isDiscordQuest =
      quest.platform === "discord" ||
      quest.actionType === "join_discord" ||
      quest.verificationType === "discord_guild_member";
    const xLocked = isXQuest && !isXConnected;
    const discordLocked = isDiscordQuest && !isDiscordConnected;
    const isReplyQuest = isXQuest && quest.actionType === "reply";
    const isPostLinkQuest = quest.verificationType === "x_post_link" || isReplyQuest;
    const isShareReferralQuest = isShareReferralXQuest(quest);
    const referralLink =
      isShareReferralQuest && referralLinkState.code
        ? buildReferralLink(referralLinkState.code)
        : "";
    const shareReferralUrl =
      isShareReferralQuest && referralLinkState.unlocked
        ? buildShareReferralXIntentUrl(
            configuredQuestUrl,
            referralLinkState.code,
            referralLink
          )
        : null;
    const questUrl = isShareReferralQuest ? shareReferralUrl : configuredQuestUrl;
    const shareReferralMessage = isShareReferralQuest
      ? referralLinkState.isLoading
        ? "Loading your referral link..."
        : referralLinkState.error
          ? "Could not load your referral link. Refresh and try again."
          : !referralLinkState.code || !referralLinkState.unlocked
            ? "Complete your first check-in or claim to unlock your referral link."
            : !shareReferralUrl
              ? "This quest needs an X intent URL template with a referral placeholder."
              : null
      : null;
    const discordInviteUrl = getDiscordInviteUrl(quest);
    const postRequirementHint = getPostRequirementHint(quest);
    const showPostRequirementHint =
      !xLocked &&
      Boolean(postInputs[quest.id]?.trim()) &&
      Boolean(postRequirementHint) &&
      Boolean(postVerificationFailures[quest.id]);
    const primaryLabel =
      xLocked && quest.actionType !== "follow"
        ? "Connect X"
        : discordLocked
          ? "Connect Discord"
        : quest.ctaLabel || (quest.category === "onchain" ? "Open Swap" : "Open Task");

    return (
      <article
        key={quest.id}
        className="quest-card relative flex flex-col gap-3 overflow-hidden rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] p-4 shadow-[0_2px_0_#DDD5C7,0_8px_22px_rgba(22,21,19,0.04)] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none"
      >
        {isDone ? <CompletedStamp /> : null}

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#7C756B] dark:text-[#8D8579]">
              {quest.category} / {quest.platform}
            </p>
            <h2 className="mt-1.5 text-[16px] font-bold tracking-[-0.01em] text-[#161513] dark:text-[#F4EFE6]">
              {quest.title}
            </h2>
          </div>

          <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
            <WindowPill quest={quest} />
            <StatusPill quest={quest} />
          </div>
        </div>

        {quest.description ? (
          <p className="text-[13px] leading-5 text-[#57524A] dark:text-[#BFB8AC]">{quest.description}</p>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          <InfoChip label="Reward" value={formatPoints(quest.rewardPoints)} />
          <InfoChip label="Goal" value={formatGoalValue(quest)} />
        </div>

        {quest.actionType === "swap_volume" ||
        quest.actionType === "swap_count" ||
        isSweepQuest(quest) ? (
          <div className="quest-action-panel rounded-[16px] border border-[#DDD5C7] bg-[#F4EFE6]/70 p-3 dark:border-[#2E2A24] dark:bg-[#23201B]">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-[#57524A] dark:text-[#BFB8AC]">
                {quest.actionType === "swap_count"
                  ? "Current swaps"
                  : quest.actionType === "sweep_count"
                    ? "Current sweeps"
                    : quest.actionType === "sweep_tokens_at_once"
                      ? "Most in one sweep"
                      : quest.actionType === "sweep_tokens_total"
                        ? "Tokens swept"
                        : "Current volume"}
              </span>
              <span className="font-mono font-bold tabular-nums text-[#161513] dark:text-[#F4EFE6]">
                {formatProgressValue(quest, progressValue)}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#DDD5C7] dark:bg-[#2E2A24]">
              <div
                className="h-full rounded-full bg-[#1B4BFF] dark:bg-[#4F7BFF]"
                style={{ width: `${percent}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-[#7C756B] dark:text-[#8D8579]">
              {isSweepQuest(quest)
                ? "Sweep progress updates moments after your sweep confirms."
                : "Volume tracking can take up to 10 minutes."}
            </p>
            <div className="mt-3 flex gap-2">
              <Link
                href={questUrl || (isSweepQuest(quest) ? "/dustsweep" : "/swap")}
                className="inline-flex flex-1 items-center justify-center rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
              >
                {isDone
                  ? isSweepQuest(quest)
                    ? "View Sweep"
                    : "View Swap"
                  : primaryLabel}
              </Link>
              <button
                type="button"
                onClick={() => void handleOnchainRefresh()}
                disabled={isRefreshing}
                className="quest-outline-action rounded-[12px] border border-[#DDD5C7] bg-[#FCFBF8] px-4 py-2.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[#161513] transition hover:border-[#1B4BFF] hover:text-[#1B4BFF] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[#433E35] dark:bg-[#1A1815] dark:text-[#F4EFE6]"
              >
                {isRefreshing ? "Checking" : "Verify"}
              </button>
            </div>
          </div>
        ) : isDiscordQuest ? (
          <div className="quest-action-panel rounded-[16px] border border-[#DDD5C7] bg-[#F4EFE6]/70 p-3 dark:border-[#2E2A24] dark:bg-[#23201B]">
            <div className="space-y-3">
              {isDiscordConnected ? (
                <div className="flex items-center gap-3 rounded-[12px] border border-[#DDD5C7] bg-[#FCFBF8] px-3 py-2.5 dark:border-[#2E2A24] dark:bg-[#1A1815]">
                  {linkedDiscordAccount?.profileImageUrl ? (
                    <img
                      src={linkedDiscordAccount.profileImageUrl}
                      alt="Connected Discord profile"
                      className="h-10 w-10 rounded-full border border-[#DDD5C7] object-cover dark:border-[#2E2A24]"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#DDD5C7] bg-[#EFE9DC] text-xs font-bold text-[#57524A] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]">
                      D
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-[#161513] dark:text-[#F4EFE6]">
                      {discordDisplayName}
                    </p>
                    <p className="text-[11px] font-medium text-[#57524A] dark:text-[#BFB8AC]">
                      {isDone || isDiscordJoined
                        ? "Joined Discord verified"
                        : "Not joined yet"}
                    </p>
                  </div>
                </div>
              ) : null}

              {!isDiscordConnected ? (
                <button
                  type="button"
                  onClick={() => void handleConnectDiscord()}
                  disabled={isConnectingDiscord}
                  className="w-full rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
                >
                  {isConnectingDiscord ? "Connecting..." : "Connect Discord"}
                </button>
              ) : (
                <div className="grid gap-2">
                  {!isDone && !isDiscordJoined ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (discordInviteUrl) {
                          openExternal(discordInviteUrl);
                        }
                      }}
                      disabled={!discordInviteUrl}
                    className="quest-outline-action w-full rounded-[12px] border border-[#DDD5C7] bg-[#FCFBF8] px-4 py-2.5 text-sm font-bold text-[#161513] transition hover:border-[#1B4BFF] hover:text-[#1B4BFF] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#433E35] dark:bg-[#1A1815] dark:text-[#F4EFE6]"
                    >
                      Join Discord
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void handleVerifyDiscordJoin(quest)}
                    disabled={isPending || isDone || isConnectingDiscord}
                    className="w-full rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
                  >
                    {isDone
                      ? "Verified"
                      : isPending
                        ? "Checking..."
                        : "Verify Join"}
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : isPostLinkQuest ? (
          <div className="quest-action-panel rounded-[16px] border border-[#DDD5C7] bg-[#F4EFE6]/70 p-3 dark:border-[#2E2A24] dark:bg-[#23201B]">
            <div className="space-y-2.5">
              {quest.rules.composeText ? (
                <p className="rounded-[12px] border border-[#DDD5C7] bg-[#FCFBF8] px-3 py-2.5 text-[12px] leading-5 text-[#57524A] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#BFB8AC]">
                  {quest.rules.composeText}
                </p>
              ) : null}
              {showPostRequirementHint ? (
                <p className="rounded-[12px] border border-[#F5C2C7] bg-[#FFF5F5] px-3 py-2 text-[12px] font-medium leading-5 text-[#B42318] dark:border-[#5C2329] dark:bg-[#2A1517] dark:text-[#F87171]">
                  {postRequirementHint}
                </p>
              ) : null}
              {shareReferralMessage && !xLocked ? (
                <p className="rounded-[12px] border border-[#C9D6FF] bg-[#E8EEFF] px-3 py-2 text-[12px] font-medium leading-5 text-[#102A7A] dark:border-[#4F7BFF]/35 dark:bg-[#172554]/50 dark:text-[#BFD1FF]">
                  {shareReferralMessage}
                </p>
              ) : null}
              {xLocked ? (
                <button
                  type="button"
                  onClick={() => void handleConnectX("/quests")}
                  disabled={isPending || isDone || isConnectingX}
                  className="w-full rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
                >
                  {isConnectingX ? "Connecting X..." : "Connect X"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      clearPostVerificationFailure(quest.id);
                      clearQuestInlineError(quest.id);
                      if (shareReferralMessage) {
                        setQuestInlineError(quest.id, shareReferralMessage);
                        return;
                      }
                      if (questUrl) {
                        openExternal(questUrl);
                      }
                    }}
                    disabled={!questUrl}
                    className="quest-outline-action w-full rounded-[12px] border border-[#C9D6FF] bg-[#FCFBF8] px-4 py-2.5 text-sm font-bold text-[#1B4BFF] transition hover:bg-[#E8EEFF] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[#4F7BFF]/40 dark:bg-[#1A1815] dark:text-[#7FA2FF]"
                  >
                    {quest.ctaLabel || (isReplyQuest ? "Open Post" : "Open Composer")}
                  </button>
                  <input
                    value={postInputs[quest.id] || ""}
                    onChange={(event) =>
                      {
                        clearQuestInlineError(quest.id);
                        clearPostVerificationFailure(quest.id);
                        setPostInputs((current) => ({
                          ...current,
                          [quest.id]: event.target.value,
                        }));
                      }
                    }
                    placeholder={isReplyQuest ? "Paste your X reply link" : "Paste your X post link"}
                    className="w-full rounded-[12px] border border-[#DDD5C7] bg-[#FCFBF8] px-3.5 py-2.5 text-sm text-[#161513] outline-none placeholder:text-[#7C756B] focus:border-[#1B4BFF] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#F4EFE6] dark:placeholder:text-[#8D8579]"
                  />
                  {inlineError ? (
                    <p className="rounded-[12px] border border-[#F5C2C7] bg-[#FFF5F5] px-3 py-2 text-[12px] font-medium leading-5 text-[#B42318] dark:border-[#5C2329] dark:bg-[#2A1517] dark:text-[#F87171]">
                      {inlineError}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void handleVerifyPost(quest)}
                    disabled={isPending || isDone}
                    className="w-full rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
                  >
                    {isDone
                      ? "Verified"
                      : isPending
                        ? "Verifying..."
                        : isReplyQuest
                          ? "Verify Reply"
                          : "Verify Post"}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="quest-action-panel rounded-[16px] border border-[#DDD5C7] bg-[#F4EFE6]/70 p-3 dark:border-[#2E2A24] dark:bg-[#23201B]">
            <div className="grid gap-2">
              {xLocked ? (
                <button
                  type="button"
                  onClick={() => void handleConnectX("/quests")}
                  disabled={isPending || isDone || isConnectingX || isPendingReview}
                  className="w-full rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
                >
                  {isConnectingX ? "Connecting X..." : "Connect X"}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleDelayQuestStart(quest)}
                    disabled={!questUrl || isPending || isDone || isPendingReview}
                    className="quest-outline-action w-full rounded-[12px] border border-[#DDD5C7] bg-[#FCFBF8] px-4 py-2.5 text-sm font-bold text-[#161513] transition hover:border-[#1B4BFF] hover:text-[#1B4BFF] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#433E35] dark:bg-[#1A1815] dark:text-[#F4EFE6]"
                  >
                    {isDone
                      ? "Task Completed"
                      : isPendingReview
                        ? "Pending Review"
                        : isPending
                          ? "Opening..."
                          : primaryLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelayVerify(quest)}
                    disabled={
                      !canVerifyDelay ||
                      isPending ||
                      isDone ||
                      isPendingReview
                    }
                    className="w-full rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
                  >
                    {isDone
                      ? "Verified"
                      : isPendingReview
                        ? "Pending Review"
                        : isPending
                          ? "Checking..."
                          : countdownLabel || "Verify"}
                  </button>
                </>
              )}
              {quest.progress?.status === "retry_required" ? (
                <p className="text-[11px] font-medium text-[#B42318] dark:text-[#F87171]">
                  One more revisit is needed before this quest clears.
                </p>
              ) : null}
            </div>
          </div>
        )}
      </article>
    );
  }

  function renderQuestGrid(quests: QuestItem[]) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {quests.map((quest) => renderQuestCard(quest))}
      </div>
    );
  }

  function renderOnchainQuestSections() {
    return (
      <div className="space-y-6">
        {onchainSourceSections.map((source) => (
          <section key={source.key} className="space-y-3">
            <CategorySectionIntro
              title={`${source.label} quests`}
              badgeLabel={source.label}
              count={source.quests.length}
            />
            <div className="space-y-4">
              {source.windows.map((section) => (
                <section key={section.key} className="space-y-2.5">
                  <SectionBadge label={section.label} count={section.quests.length} />
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                    {section.quests.map((quest) => renderQuestCard(quest))}
                  </div>
                </section>
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div
      className="theme-page relative isolate overflow-hidden"
      style={{ minHeight: "calc(100dvh - 74px)" }}
    >
      <PremiumQuestBackground />

      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-col gap-4 px-3 py-4 pb-24 sm:px-5 sm:py-6 xl:max-w-6xl 2xl:max-w-[1360px]">
        <section className="quest-hero-surface overflow-hidden rounded-[24px] border border-[#DDD5C7] bg-[#FCFBF8] shadow-[0_2px_0_#DDD5C7,0_10px_28px_rgba(22,21,19,0.04)] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
          <div className="flex flex-col gap-4 p-5 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="max-w-2xl">
                <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#1B4BFF] dark:text-[#7FA2FF]">
                  Quests &amp; Rewards
                </p>
                <h1 className="font-editorial mt-1 text-[30px] font-medium tracking-[-0.02em] text-[#161513] sm:text-[38px] dark:text-[#F4EFE6]">
                  Social and onchain quests.
                </h1>
                <p className="mt-2 max-w-xl text-sm leading-6 text-[#57524A] dark:text-[#BFB8AC]">
                  Start completing quests and earn Particle Points PP from every action. PP reflects your contribution to dustswap.
                </p>
              </div>

              <div className="w-full max-w-sm">
                {!isConnected ? (
                  <div className="quest-connect-card rounded-[18px] border border-[#DDD5C7] bg-[#F4EFE6] p-3 dark:border-[#2E2A24] dark:bg-[#23201B]">
                    <WalletConnectButton
                      fullWidth
                      showDisconnect
                      connectLabel="Connect Wallet"
                      description="Connect your wallet to start quests and connect your X account."
                      className="min-h-[44px] rounded-[12px] border-transparent bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] hover:bg-[#153ED9] hover:text-white"
                    />
                  </div>
                ) : !isXConnected ? (
                  <div className="quest-connect-card rounded-[18px] border border-[#DDD5C7] bg-[#F4EFE6] p-3 dark:border-[#2E2A24] dark:bg-[#23201B]">
                    <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#7C756B] dark:text-[#8D8579]">
                      X Account
                    </p>
                    {savedXUsername ? (
                      <p className="mb-2 truncate text-xs font-medium text-[#57524A] dark:text-[#BFB8AC]">
                        Legacy saved: {savedXUsername}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void handleConnectX("/quests")}
                      disabled={isConnectingX}
                      className="inline-flex w-full shrink-0 items-center justify-center rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
                    >
                      {isConnectingX ? "Connecting..." : "Connect X"}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <InfoChip label="Completed" value={completedCount.toLocaleString()} />
                    <InfoChip label="X Account" value={savedXUsername} />
                    <InfoChip
                      label="Discord"
                      value={isDiscordConnected ? discordDisplayName : "Not connected"}
                    />
                  </div>
                )}
              </div>
            </div>

            {!isXConnected ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <InfoChip label="Completed" value={completedCount.toLocaleString()} />
              <InfoChip
                label="X Account"
                value={savedXUsername ? `${savedXUsername} (legacy)` : "Not connected"}
              />
              <InfoChip
                label="Discord"
                value={isDiscordConnected ? discordDisplayName : "Not connected"}
              />
            </div>
            ) : null}
          </div>
        </section>

        {message ? (
          <div className="rounded-[16px] border border-[#B6E2CA] bg-[#DFF2E8] px-4 py-3 text-sm font-medium text-[#157347] dark:border-[#157347]/40 dark:bg-[#157347]/20 dark:text-[#4ADE80]">
            {message}
          </div>
        ) : null}

        {error ? (
          <div className="rounded-[16px] border border-[#F5C2C7] bg-[#FFF5F5] px-4 py-3 text-sm font-medium text-[#B42318] dark:border-[#5C2329] dark:bg-[#2A1517] dark:text-[#F87171]">
            {error}
          </div>
        ) : null}

        <section className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-2">
            <div
              role="tablist"
              aria-label="Quest categories"
              className="quest-tabs-surface inline-flex w-full rounded-full border border-[#DDD5C7] bg-[#EFE9DC] p-1 sm:w-auto dark:border-[#2E2A24] dark:bg-[#23201B]"
            >
              {CATEGORY_TABS.map((category) => {
                const count =
                  category.key === "social" ? socialQuests.length : onchainQuests.length;
                const active = categoryFilter === category.key;
                return (
                  <button
                    key={category.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCategoryFilter(category.key)}
                    className={`inline-flex flex-1 items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-bold transition sm:flex-initial ${
                      active
                        ? "bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] dark:bg-[#4F7BFF]"
                        : "text-[#57524A] hover:text-[#161513] dark:text-[#BFB8AC] dark:hover:text-[#F4EFE6]"
                    }`}
                  >
                    <span>{category.label}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums ${
                        active
                          ? "bg-white/20 text-white"
                          : "bg-[#DDD5C7]/80 text-[#57524A] dark:bg-[#2E2A24] dark:text-[#BFB8AC]"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={index}
                  className="animate-pulse rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] p-4 dark:border-[#2E2A24] dark:bg-[#1A1815]"
                >
                  <div className="h-3 w-24 rounded bg-[#EFE9DC] dark:bg-[#23201B]" />
                  <div className="mt-3 h-5 w-2/3 rounded bg-[#EFE9DC] dark:bg-[#23201B]" />
                  <div className="mt-3 h-3.5 w-full rounded bg-[#F4EFE6] dark:bg-[#23201B]" />
                  <div className="mt-2 h-3.5 w-4/5 rounded bg-[#F4EFE6] dark:bg-[#23201B]" />
                  <div className="mt-4 h-20 rounded-[14px] bg-[#EFE9DC] dark:bg-[#23201B]" />
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-6">
              {primaryQuests.length === 0 ? (
                <div className="quest-empty-state rounded-[20px] border border-dashed border-[#C5BBAE] bg-[#FCFBF8] p-7 text-center text-sm text-[#57524A] dark:border-[#433E35] dark:bg-[#1A1815] dark:text-[#BFB8AC]">
                  {categoryFilter === "onchain"
                    ? "No active onchain quests are waiting for this wallet right now."
                    : "No active social quests are waiting for this wallet right now."}
                </div>
              ) : categoryFilter === "onchain" ? (
                renderOnchainQuestSections()
              ) : (
                renderQuestGrid(socialQuests)
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
