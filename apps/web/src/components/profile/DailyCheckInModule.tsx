"use client";

import { useEffect, useState } from "react";
import type { PointsBalance } from "@/lib/points";

type CelebrationState =
  | {
      kind: "checkin" | "save";
      id: number;
    }
  | null;

type FlowStage = "idle" | "wallet" | "verifying";

type DailyCheckInModuleProps = {
  balance: PointsBalance | null;
  isCheckingIn: boolean;
  isSaving: boolean;
  isResetting: boolean;
  checkInStage: FlowStage;
  recoveryStage: FlowStage;
  celebration: CelebrationState;
  walletReady: boolean;
  onCheckIn: () => void;
  onSave: () => void;
  onReset: () => void;
};

function formatTimer(target: string | null, now: number) {
  if (!target) {
    return "--h --m --s";
  }

  const diff = new Date(target).getTime() - now;
  if (diff <= 0) {
    return "00h 00m 00s";
  }

  const totalSeconds = Math.floor(diff / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
}

function formatCompactAddress(address: string) {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function getDisplayDay(balance: PointsBalance) {
  if (balance.streakStatus === "broken") {
    return balance.recoverableStreak;
  }

  if (balance.checkedInToday) {
    return Math.max(balance.streak, 1);
  }

  return Math.max(balance.streak + 1, 1);
}

function getFilledCount(balance: PointsBalance) {
  if (balance.streakStatus === "broken") {
    return Math.min(balance.recoverableStreak, balance.streakLength);
  }

  return Math.min(balance.streak, balance.streakLength);
}

function getHighlightIndex(balance: PointsBalance) {
  if (balance.streakStatus === "broken") {
    return Math.max(Math.min(balance.recoverableStreak, balance.streakLength) - 1, 0);
  }

  if (balance.checkedInToday) {
    return Math.max(Math.min(balance.streak, balance.streakLength) - 1, 0);
  }

  return Math.min(balance.streak, balance.streakLength - 1);
}

function CompactProgress({ balance }: { balance: PointsBalance }) {
  const filledCount = getFilledCount(balance);
  const highlightIndex = getHighlightIndex(balance);
  const inInfiniteMode =
    (balance.streakStatus === "broken"
      ? balance.recoverableStreak
      : balance.rawStreak) >= balance.streakLength;

  return (
    <div className="profile-checkin-progress rounded-[18px] border border-[#DDD5C7] bg-[#F4EFE6]/70 p-2.5 sm:rounded-[20px] sm:p-3 dark:border-[#2E2A24] dark:bg-[#23201B]">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7C756B] dark:text-[#8D8579]">
          30 Day Track
        </p>
        <p className="font-mono text-xs font-semibold tabular-nums text-[#57524A] dark:text-[#BFB8AC]">
          {balance.streakStatus === "broken"
            ? `Frozen at Day ${balance.recoverableStreak}`
            : inInfiniteMode
              ? "Infinite mode"
              : `${filledCount}/${balance.streakLength}`}
        </p>
      </div>

      <div className="grid grid-cols-10 gap-1 sm:hidden">
        {Array.from({ length: balance.streakLength }).map((_, index) => {
          const isFilled = index < filledCount;
          const isHighlight = index === highlightIndex;

          return (
            <span
              key={index}
              className={`profile-checkin-dot relative h-2.5 rounded-full ${
                balance.streakStatus === "broken"
                  ? isFilled
                    ? "bg-[#B42318] dark:bg-[#EF4444]"
                    : "bg-[#F5C2C7] dark:bg-[#5C2329]"
                  : inInfiniteMode
                    ? isFilled
                      ? "bg-[#102A7A] dark:bg-[#648BFF]"
                      : "bg-[#DCE5FF] dark:bg-[#172554]"
                    : isFilled
                      ? "bg-[#1B4BFF] dark:bg-[#4F7BFF]"
                      : "bg-[#DDD5C7] dark:bg-[#2E2A24]"
              } ${isFilled ? "profile-checkin-dot-filled" : "profile-checkin-dot-empty"} ${isHighlight ? "profile-checkin-dot-highlight ring-2 ring-[#FCFBF8] shadow-[0_0_0_2px_rgba(27,75,255,0.3)] dark:ring-[#1A1815]" : ""}`}
            />
          );
        })}
      </div>

      <div className="hidden grid-cols-6 gap-2 sm:grid">
        {Array.from({ length: balance.streakLength }).map((_, index) => {
          const day = index + 1;
          const isFilled = index < filledCount;
          const isHighlight = index === highlightIndex;

          return (
            <div
              key={day}
              className={`profile-checkin-day relative rounded-[14px] border px-2 py-2 text-center transition ${
                balance.streakStatus === "broken"
                  ? isFilled
                    ? "border-[#B42318] bg-[#B42318] text-white dark:border-[#EF4444] dark:bg-[#7F1D1D]"
                    : "border-[#F5C2C7] bg-[#FFF5F5] text-[#B42318]/60 dark:border-[#5C2329] dark:bg-[#2A1517] dark:text-[#F87171]/60"
                  : inInfiniteMode
                    ? isFilled
                      ? "border-[#102A7A] bg-[#102A7A] text-white dark:border-[#4F7BFF] dark:bg-[#172554]"
                      : "border-[#C9D6FF] bg-[#E8EEFF] text-[#102A7A]/60 dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#8D8579]"
                    : isFilled
                      ? "border-[#1B4BFF] bg-[#1B4BFF] text-white dark:border-[#4F7BFF] dark:bg-[#4F7BFF]"
                      : "border-[#DDD5C7] bg-[#FCFBF8] text-[#7C756B] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#8D8579]"
              } ${isFilled ? "profile-checkin-day-filled" : "profile-checkin-day-empty"} ${isHighlight ? "profile-checkin-day-highlight ring-2 ring-[#1B4BFF]/35 dark:ring-[#4F7BFF]/45" : ""}`}
            >
              <p className="text-[9px] font-semibold uppercase tracking-[0.2em] opacity-80">Day</p>
              <p className="mt-0.5 font-mono text-sm font-bold tabular-nums">{day}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MiniInfo({
  label,
  value,
  subtext,
  tone,
}: {
  label: string;
  value: string;
  subtext: string;
  tone: "cobalt" | "forest" | "crimson";
}) {
  const tones = {
    cobalt: "text-[#1B4BFF] dark:text-[#7FA2FF]",
    forest: "text-[#157347] dark:text-[#4ADE80]",
    crimson: "text-[#B42318] dark:text-[#F87171]",
  };

  return (
    <div className="profile-checkin-info rounded-[16px] border border-[#DDD5C7] bg-[#F4EFE6]/70 p-2.5 sm:rounded-[18px] sm:p-3 dark:border-[#2E2A24] dark:bg-[#23201B]">
      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#7C756B] dark:text-[#8D8579]">
        {label}
      </p>
      <p className={`mt-1.5 font-mono text-[1.55rem] font-bold tracking-tight tabular-nums sm:mt-2 sm:text-2xl ${tones[tone]}`}>
        {value}
      </p>
      <p className="mt-1 text-[11px] leading-4 text-[#57524A] sm:text-xs sm:leading-5 dark:text-[#BFB8AC]">
        {subtext}
      </p>
    </div>
  );
}

export function DailyCheckInModule({
  balance,
  isCheckingIn,
  isSaving,
  isResetting,
  checkInStage,
  recoveryStage,
  celebration,
  walletReady,
  onCheckIn,
  onSave,
  onReset,
}: DailyCheckInModuleProps) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(interval);
  }, []);

  if (!balance) {
    return (
      <section className="rounded-[24px] border border-[#DDD5C7] bg-[#FCFBF8] p-4 shadow-[0_2px_0_#DDD5C7] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
        <div className="animate-pulse space-y-3">
          <div className="h-4 w-28 rounded-full bg-[#EFE9DC] dark:bg-[#23201B]" />
          <div className="h-10 w-40 rounded-2xl bg-[#EFE9DC] dark:bg-[#23201B]" />
          <div className="h-16 rounded-[18px] bg-[#F4EFE6] dark:bg-[#23201B]" />
          <div className="h-24 rounded-[18px] bg-[#F4EFE6] dark:bg-[#23201B]" />
        </div>
      </section>
    );
  }

  const isBrokenStreak = balance.streakStatus === "broken";
  const canRecoverStreak = isBrokenStreak && balance.streakRecoveryEnabled;
  const displayDay = canRecoverStreak
    ? getDisplayDay(balance)
    : isBrokenStreak
      ? 1
      : getDisplayDay(balance);
  const displayBoost = canRecoverStreak
    ? balance.recoverableBoostPercent
    : balance.boostPercent;
  const nextTargetBoost = canRecoverStreak
    ? balance.recoverableBoostPercent
    : balance.nextBoostPercent;
  const timerTarget =
    isBrokenStreak
      ? balance.dayEndsAt
      : balance.checkedInToday
        ? balance.nextCheckInAt
        : balance.dayEndsAt;
  const timerLabel = formatTimer(timerTarget, now);
  const isVerifying = checkInStage === "verifying" || recoveryStage === "verifying";
  const verifyingCopy =
    recoveryStage === "verifying"
      ? "Verifying streak save on-chain..."
      : "Verifying daily check-in on-chain...";

  return (
    <section
      className={`profile-checkin-card relative overflow-hidden rounded-[22px] border p-4 shadow-[0_2px_0_#DDD5C7,0_10px_28px_rgba(22,21,19,0.04)] sm:rounded-[24px] sm:p-6 dark:shadow-none ${
        isBrokenStreak
          ? "profile-checkin-card-broken border-[#F5C2C7] bg-[#FFF8F8] dark:border-[#5C2329] dark:bg-[#1F1416]"
          : "border-[#DDD5C7] bg-[#FCFBF8] dark:border-[#2E2A24] dark:bg-[#1A1815]"
      }`}
    >
      {celebration ? (
        <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
          {Array.from({ length: 10 }).map((_, index) => (
            <span
              key={`${celebration.id}-${index}`}
              className="absolute top-10 h-2.5 w-2.5 animate-checkin-burst rounded-full"
              style={{
                left: `${10 + index * 8}%`,
                background:
                  celebration.kind === "save"
                    ? index % 2 === 0
                      ? "#102A7A"
                      : "#1B4BFF"
                    : index % 2 === 0
                      ? "#157347"
                      : "#1B4BFF",
                animationDelay: `${index * 35}ms`,
              }}
            />
          ))}

          <div className="absolute inset-x-0 top-10 text-center">
            <div className="inline-flex animate-float-up items-center gap-2 rounded-full border border-[#DDD5C7] bg-[#FCFBF8] px-4 py-2 shadow-[0_2px_0_#DDD5C7,0_12px_24px_rgba(22,21,19,0.1)] dark:border-[#433E35] dark:bg-[#23201B]">
              <span className="text-base">{celebration.kind === "save" ? "🔓" : "✨"}</span>
              <span className="text-xs font-bold uppercase tracking-[0.2em] text-[#161513] dark:text-[#F4EFE6]">
                {celebration.kind === "save" ? "Streak Saved!" : "+10% Boost"}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {isVerifying ? (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#F4EFE6]/95 backdrop-blur-sm dark:bg-[#12110F]/95">
          <div className="rounded-[22px] border border-[#DDD5C7] bg-[#FCFBF8] p-6 text-center shadow-[0_2px_0_#DDD5C7,0_16px_36px_rgba(22,21,19,0.08)] dark:border-[#2E2A24] dark:bg-[#1A1815]">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-[#C9D6FF] bg-[#E8EEFF] dark:border-[#4F7BFF]/35 dark:bg-[#172554]">
              <div className="relative h-11 w-11">
                <div className="absolute inset-0 rounded-full border border-[#1B4BFF]/50 animate-radar-ring" />
                <div className="absolute inset-1.5 rounded-full border border-[#102A7A]/50 animate-radar-ring [animation-delay:220ms]" />
                <div className="absolute inset-0 animate-radar-spin bg-[conic-gradient(from_0deg,transparent_0_290deg,#1B4BFF_290deg_360deg)] opacity-85 [mask-image:radial-gradient(circle,transparent_0_34%,black_34%_100%)]" />
              </div>
            </div>
            <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.26em] text-[#1B4BFF] dark:text-[#7FA2FF]">
              Onchain Verify
            </p>
            <p className="font-editorial mt-1.5 text-xl font-medium text-[#161513] dark:text-[#F4EFE6]">{verifyingCopy}</p>
          </div>
        </div>
      ) : null}

      <div className="relative z-10">
        <div className="flex items-start justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#7C756B] dark:text-[#8D8579]">
              Daily Check-In
            </p>
            <h2 className="font-editorial mt-1.5 text-[2rem] font-medium leading-none tracking-[-0.02em] text-[#161513] sm:mt-2 sm:text-[2.25rem] dark:text-[#F4EFE6]">
              {isBrokenStreak
                ? "Missed the streak"
                : `Day ${displayDay}`}
            </h2>
            <p className="mt-1.5 text-[13px] leading-5 text-[#57524A] sm:text-sm sm:leading-6 dark:text-[#BFB8AC]">
              {isBrokenStreak
                ? canRecoverStreak
                  ? "Pay to continue from here or reset to zero."
                  : "Your streak resets to zero. Start again with today's check-in."
                : balance.checkedInToday
                  ? "Locked for today. Come back tomorrow."
                  : "Check in daily to unlock your boost."}
            </p>
          </div>

          <div className="min-w-[98px] rounded-[14px] border border-[#DDD5C7] bg-[#EFE9DC] px-3 py-2 text-right sm:min-w-[116px] dark:border-[#2E2A24] dark:bg-[#23201B]">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#7C756B] dark:text-[#8D8579]">
              Timer
            </p>
            <p className="mt-1 font-mono text-xs font-bold tabular-nums text-[#161513] sm:text-sm dark:text-[#F4EFE6]">{timerLabel}</p>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <MiniInfo
            label="Current Boost"
            value={`+${displayBoost}%`}
            subtext="Referral points excluded"
            tone={isBrokenStreak ? "crimson" : "cobalt"}
          />
          <MiniInfo
            label="Daily Reward"
            value={`${balance.checkInRewardPoints} PP`}
            subtext={`Next target: +${nextTargetBoost}%`}
            tone="forest"
          />
        </div>

        <div className="mt-3">
          <CompactProgress balance={balance} />
        </div>

        {isBrokenStreak && canRecoverStreak ? (
          <div className="mt-3 rounded-[18px] border border-[#F5C2C7] bg-[#FCFBF8] p-3.5 sm:p-4 dark:border-[#5C2329] dark:bg-[#23181A]">
            <div className="flex items-start justify-between gap-2.5 sm:gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#B42318] dark:text-[#F87171]">
                  Restore Flow
                </p>
                <h3 className="font-editorial mt-1 text-xl font-medium text-[#161513] dark:text-[#F4EFE6]">
                  Continue from Day {balance.recoverableStreak}
                </h3>
                <p className="mt-1 hidden font-mono text-xs leading-5 text-[#7C756B] sm:block dark:text-[#8D8579]">
                  Receiver: {formatCompactAddress(balance.saveConfig.recipient)}
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-[14px] border border-[#F5C2C7] bg-[#FFF5F5] text-lg text-[#B42318] sm:h-11 sm:w-11 dark:border-[#5C2329] dark:bg-[#2E1619] dark:text-[#F87171]">
                ⛓
              </div>
            </div>

            <button
              type="button"
              onClick={onSave}
              disabled={!walletReady || isSaving || recoveryStage !== "idle"}
              className="group relative mt-3.5 flex w-full items-center justify-center overflow-hidden rounded-[14px] border border-transparent bg-[#102A7A] px-4 py-3.5 text-sm font-bold text-white shadow-[0_2px_0_#091847] transition duration-150 hover:-translate-y-0.5 hover:bg-[#1B4BFF] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0 sm:mt-4 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
            >
              <span className="relative">
                {recoveryStage === "wallet"
                  ? "Confirm Save in Wallet..."
                  : isSaving
                    ? "Saving Streak..."
                    : "Pay $1 (ETH/USDC) & Continue from Here"}
              </span>
            </button>

            <button
              type="button"
              onClick={onReset}
              disabled={isResetting || isSaving}
              className="daily-reset-streak-button mt-2.5 w-full rounded-[14px] border border-[#DDD5C7] bg-[#EFE9DC] px-4 py-2.5 text-sm font-semibold text-[#57524A] transition hover:border-[#C5BBAE] hover:text-[#161513] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC] dark:hover:text-[#F4EFE6]"
            >
              {isResetting ? "Resetting..." : "Reset Streak to 0"}
            </button>
          </div>
        ) : isBrokenStreak ? (
          <div className="mt-3 rounded-[18px] border border-[#F5C2C7] bg-[#FCFBF8] p-3.5 sm:p-4 dark:border-[#5C2329] dark:bg-[#23181A]">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#B42318] dark:text-[#F87171]">
                Reset Flow
              </p>
              <h3 className="font-editorial mt-1 text-xl font-medium text-[#161513] dark:text-[#F4EFE6]">
                Start again from Day 0
              </h3>
              <p className="mt-1 text-xs leading-5 text-[#57524A] dark:text-[#BFB8AC]">
                Streak recovery is currently turned off.
              </p>
            </div>

            <button
              type="button"
              onClick={onReset}
              disabled={isResetting || isSaving}
              className="daily-reset-streak-button mt-3.5 w-full rounded-[14px] border border-[#DDD5C7] bg-[#EFE9DC] px-4 py-3 text-sm font-semibold text-[#57524A] transition hover:border-[#C5BBAE] hover:text-[#161513] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]"
            >
              {isResetting ? "Resetting..." : "Reset Streak to 0"}
            </button>
          </div>
        ) : (
          <div className="profile-checkin-action mt-3 rounded-[18px] border border-[#DDD5C7] bg-[#F4EFE6]/70 p-3.5 sm:p-4 dark:border-[#2E2A24] dark:bg-[#23201B]">
            <div className="flex items-start justify-between gap-2.5 sm:gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7C756B] dark:text-[#8D8579]">
                  Check-In
                </p>
                <h3 className="font-editorial mt-1 text-xl font-medium text-[#161513] dark:text-[#F4EFE6]">
                  {balance.checkedInToday ? "Already checked today" : "Onchain check-in"}
                </h3>
              </div>
            </div>

            <button
              type="button"
              onClick={onCheckIn}
              disabled={balance.checkedInToday || isCheckingIn || !walletReady}
              className={`profile-checkin-button group relative mt-3.5 flex w-full items-center justify-center overflow-hidden rounded-[14px] border px-4 py-3.5 text-sm font-bold transition duration-150 sm:mt-4 sm:py-4 sm:text-base ${
                balance.checkedInToday
                  ? "cursor-default border-[#B6E2CA] bg-[#DFF2E8] text-[#157347] dark:border-[#157347]/40 dark:bg-[#157347]/20 dark:text-[#4ADE80]"
                  : "border-transparent bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] hover:-translate-y-0.5 hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
              }`}
            >
              <span className="relative">
                {checkInStage === "wallet"
                  ? "Confirm Check-In in Wallet..."
                  : isCheckingIn
                    ? "Checking In..."
                    : balance.checkedInToday
                      ? "Checked In Today"
                      : "Check in"}
              </span>
            </button>

          </div>
        )}
      </div>
    </section>
  );
}
