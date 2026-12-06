import type {
  ProfileCompletionGuide as ProfileCompletionGuideState,
  ProfileCompletionNextStep,
  ProfileCompletionStepKey,
} from "@/lib/profileCompletion";

type ProfileCompletionTrackerProps = {
  guide: ProfileCompletionGuideState | null;
  isLoading?: boolean;
  isClaimingReward?: boolean;
  onContinue: (
    step: ProfileCompletionStepKey | "claim_reward"
  ) => void;
};

function CheckIcon() {
  return (
    <svg
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2.4}
        d="M5 13l4 4L19 7"
      />
    </svg>
  );
}

function CircleIcon() {
  return (
    <svg
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8" strokeWidth={2.2} />
    </svg>
  );
}

function SparkIcon() {
  return (
    <svg
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2.2}
        d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"
      />
    </svg>
  );
}

function getPrimaryAction(
  guide: ProfileCompletionGuideState | null
): {
  step: ProfileCompletionStepKey | "claim_reward" | null;
  label: string;
  disabled: boolean;
} {
  if (!guide) {
    return {
      step: null,
      label: "Loading...",
      disabled: true,
    };
  }

  switch (guide.nextStep) {
    case "add_referral":
      return { step: "add_referral", label: "Add referral", disabled: false };
    case "connect_x":
      return { step: "connect_x", label: "Connect X", disabled: false };
    case "connect_discord":
      return {
        step: "connect_discord",
        label: "Connect Discord",
        disabled: false,
      };
    case "claim_reward":
      return {
        step: "claim_reward",
        label: "Claim 1,000 PP",
        disabled: false,
      };
    default:
      return {
        step: null,
        label: guide.rewardClaimed ? "1,000 PP claimed" : "Profile complete",
        disabled: true,
      };
  }
}

function getActiveStepKey(nextStep: ProfileCompletionNextStep) {
  return nextStep === "claim_reward" ? null : nextStep;
}

function getHelperCopy(guide: ProfileCompletionGuideState | null) {
  if (!guide) {
    return "Complete your profile to unlock your 1,000 PP bonus.";
  }

  if (guide.canClaimReward) {
    return "You've linked your referral, X, and Discord. Claim your 1,000 PP completion bonus.";
  }

  if (guide.rewardClaimed && guide.completedSteps < guide.totalSteps) {
    return "1,000 PP claimed. Reconnect the missing step to keep your profile complete.";
  }

  if (guide.rewardClaimed) {
    return "1,000 PP claimed.";
  }

  const activeStep = guide.steps.find((step) => step.key === guide.nextStep);
  if (activeStep) {
    return `Next: ${activeStep.label} to finish your profile.`;
  }

  return "Complete your profile to unlock your 1,000 PP bonus.";
}

function getRewardCopy(guide: ProfileCompletionGuideState | null) {
  if (guide?.canClaimReward) {
    return "You're eligible for the profile completion bonus.";
  }

  if (guide?.rewardClaimed) {
    return guide.completedSteps < guide.totalSteps
      ? "Bonus claimed. Reconnect the missing step to keep your profile complete."
      : "1,000 PP claimed.";
  }

  return "Unlock your 1,000 PP profile bonus.";
}

export function ProfileCompletionTracker({
  guide,
  isLoading = false,
  isClaimingReward = false,
  onContinue,
}: ProfileCompletionTrackerProps) {
  const activeStepKey = getActiveStepKey(guide?.nextStep ?? null);
  const primaryAction = getPrimaryAction(guide);
  const progressValue = guide?.completionPercent ?? 0;

  return (
    <section className="profile-completion-card overflow-hidden rounded-[22px] border border-[#DDD5C7] bg-[#FCFBF8] p-4 shadow-[0_2px_0_#DDD5C7,0_10px_28px_rgba(22,21,19,0.04)] sm:rounded-[24px] sm:p-5 dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#1B4BFF] dark:text-[#7FA2FF]">
            Profile completion
          </p>
          <h2 className="font-editorial mt-1 text-xl font-medium tracking-[-0.02em] text-[#161513] sm:text-2xl dark:text-[#F4EFE6]">
            {guide?.canClaimReward ? "Profile complete" : "Complete your profile"}
          </h2>
          <p className="mt-1 text-xs leading-5 text-[#57524A] sm:text-sm dark:text-[#BFB8AC]">
            {getHelperCopy(guide)}
          </p>
        </div>

        <div className="profile-completion-progress-card shrink-0 rounded-[14px] border border-[#DDD5C7] bg-[#EFE9DC] px-3 py-2 text-right dark:border-[#2E2A24] dark:bg-[#23201B]">
          <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#7C756B] dark:text-[#8D8579]">
            Progress
          </p>
          <p className="mt-0.5 font-mono text-lg font-bold tracking-tight tabular-nums text-[#161513] sm:text-xl dark:text-[#F4EFE6]">
            {isLoading ? (
              <span className="animate-pulse opacity-50">--</span>
            ) : (
              `${progressValue}%`
            )}
          </p>
        </div>
      </div>

      <div className="profile-completion-track mt-3 h-2 rounded-full bg-[#EFE9DC] dark:bg-[#23201B]">
        <div
          className="h-full rounded-full bg-[#1B4BFF] transition-[width] duration-300 dark:bg-[#4F7BFF]"
          style={{ width: `${progressValue}%` }}
        />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {(guide?.steps || [
          { key: "add_referral", label: "Add referral", status: "incomplete" as const },
          { key: "connect_x", label: "Connect X", status: "incomplete" as const },
          {
            key: "connect_discord",
            label: "Connect Discord",
            status: "incomplete" as const,
          },
        ]).map((step) => {
          const complete = step.status === "complete";
          const active = activeStepKey === step.key;

          return (
            <button
              key={step.key}
              type="button"
              onClick={() => {
                if (!complete) {
                  onContinue(step.key);
                }
              }}
              disabled={complete}
              className={`profile-completion-step flex min-h-[60px] flex-col items-start justify-center gap-1 rounded-[14px] border px-2.5 py-2 text-left transition ${
                complete
                  ? "profile-completion-step-complete cursor-default border-[#B6E2CA] bg-[#DFF2E8] text-[#157347] dark:border-[#157347]/40 dark:bg-[#157347]/20 dark:text-[#4ADE80]"
                  : active
                    ? "profile-completion-step-active border-[#1B4BFF] bg-[#E8EEFF]/70 text-[#161513] dark:border-[#4F7BFF] dark:bg-[#172554]/50 dark:text-[#F4EFE6]"
                    : "profile-completion-step-incomplete border-[#DDD5C7] bg-[#F4EFE6] text-[#57524A] hover:border-[#1B4BFF] hover:text-[#161513] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]"
              }`}
            >
              <span
                className={`profile-completion-step-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${
                  complete
                    ? "profile-completion-step-icon-complete border-[#B6E2CA] bg-[#FCFBF8] text-[#157347] dark:border-[#157347]/40 dark:bg-[#1A1815] dark:text-[#4ADE80]"
                    : active
                      ? "profile-completion-step-icon-active border-[#C9D6FF] bg-[#FCFBF8] text-[#1B4BFF] dark:border-[#4F7BFF]/40 dark:bg-[#1A1815] dark:text-[#7FA2FF]"
                      : "profile-completion-step-icon-incomplete border-[#DDD5C7] bg-[#FCFBF8] text-[#7C756B] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#8D8579]"
                }`}
              >
                {complete ? <CheckIcon /> : <CircleIcon />}
              </span>

              <span className="block min-w-0 text-[12px] font-bold leading-4 tracking-tight">
                {step.label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="profile-completion-reward mt-3 flex items-center gap-2.5 rounded-[16px] border border-[#DDD5C7] bg-[#F4EFE6] p-2.5 dark:border-[#2E2A24] dark:bg-[#23201B]">
        <span className="profile-completion-reward-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#C9D6FF] bg-[#E8EEFF] text-[#1B4BFF] dark:border-[#4F7BFF]/40 dark:bg-[#172554] dark:text-[#7FA2FF]">
          <SparkIcon />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold leading-4 text-[#57524A] sm:text-xs dark:text-[#BFB8AC]">
            {getRewardCopy(guide)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (primaryAction.step) {
              onContinue(primaryAction.step);
            }
          }}
          disabled={primaryAction.disabled || isLoading || isClaimingReward}
          className={`inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-[12px] px-3.5 text-[13px] font-bold transition ${
            primaryAction.disabled || isLoading || isClaimingReward
              ? "cursor-not-allowed border border-[#DDD5C7] bg-[#EFE9DC] text-[#7C756B] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#8D8579]"
              : "bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] hover:bg-[#153ED9] dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
          }`}
        >
          {isClaimingReward && primaryAction.step === "claim_reward"
            ? "Claiming..."
            : primaryAction.label}
        </button>
      </div>
    </section>
  );
}
