import { useEffect, useMemo, useRef } from "react";
import type {
  ProfileCompletionGuide as ProfileCompletionGuideState,
  ProfileCompletionStepKey,
} from "@/lib/profileCompletion";

type ProfileCompletionModalProps = {
  open: boolean;
  guide: ProfileCompletionGuideState | null;
  isBusy?: boolean;
  onContinue: (
    step: ProfileCompletionStepKey | "claim_reward"
  ) => void;
  onDismiss: () => void;
};

function StepStatusIcon({ complete }: { complete: boolean }) {
  return complete ? (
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
  ) : (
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

function getPrimaryAction(
  guide: ProfileCompletionGuideState | null
): {
  step: ProfileCompletionStepKey | "claim_reward" | null;
  label: string;
} {
  switch (guide?.nextStep) {
    case "add_referral":
      return { step: "add_referral", label: "Add referral" };
    case "connect_x":
      return { step: "connect_x", label: "Connect X" };
    case "connect_discord":
      return { step: "connect_discord", label: "Connect Discord" };
    case "claim_reward":
      return { step: "claim_reward", label: "Claim 1,000 PP" };
    default:
      return { step: null, label: "Profile complete" };
  }
}

export function ProfileCompletionModal({
  open,
  guide,
  isBusy = false,
  onContinue,
  onDismiss,
}: ProfileCompletionModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const primaryButtonRef = useRef<HTMLButtonElement>(null);
  const action = useMemo(() => getPrimaryAction(guide), [guide]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const focusTimer = window.setTimeout(() => {
      primaryButtonRef.current?.focus();
    }, 50);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onDismiss();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const dialog = dialogRef.current;
      if (!dialog) {
        return;
      }

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => !element.hasAttribute("disabled"));

      if (focusable.length === 0) {
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement as HTMLElement | null;

      if (event.shiftKey && current === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onDismiss, open]);

  if (!open || !guide) {
    return null;
  }

  return (
    <div className="fixed left-0 right-0 top-0 z-[90] flex items-end justify-center bg-[#161513]/45 px-3 pt-[calc(0.75rem+env(safe-area-inset-top))] backdrop-blur-sm bottom-[calc(var(--ds-mobile-fixed-bottom-offset)+10px)] sm:bottom-0 sm:items-center sm:py-6">
      <button
        type="button"
        aria-label="Close profile completion"
        className="absolute inset-0 cursor-default"
        onClick={onDismiss}
      />

      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-completion-modal-title"
        className="relative w-full max-w-sm overflow-hidden rounded-[22px] border border-[#DDD5C7] bg-[#FCFBF8] shadow-[0_3px_0_#DDD5C7,0_24px_64px_rgba(22,21,19,0.2)] sm:max-w-md sm:rounded-[24px] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-[0_28px_80px_rgba(0,0,0,0.5)]"
      >
        <div className="h-[3px] bg-[#1B4BFF] dark:bg-[#4F7BFF]" />

        <div className="px-4 py-4 sm:px-5 sm:py-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[9px] font-bold uppercase tracking-[0.24em] text-[#1B4BFF] dark:text-[#7FA2FF]">
                Profile completion
              </p>
              <h2
                id="profile-completion-modal-title"
                className="font-editorial mt-1.5 text-xl font-medium tracking-[-0.02em] text-[#161513] sm:text-2xl dark:text-[#F4EFE6]"
              >
                Complete your profile
              </h2>
              <p className="mt-1 text-xs leading-5 text-[#57524A] sm:text-sm dark:text-[#BFB8AC]">
                Finish 3 quick steps to unlock your profile and claim 1,000 PP.
              </p>
            </div>

            <div className="shrink-0 rounded-[14px] border border-[#DDD5C7] bg-[#EFE9DC] px-2.5 py-2 text-right dark:border-[#2E2A24] dark:bg-[#23201B]">
              <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-[#7C756B] dark:text-[#8D8579]">
                Progress
              </p>
              <p className="mt-0.5 font-mono text-base font-bold tracking-tight tabular-nums text-[#161513] sm:text-lg dark:text-[#F4EFE6]">
                {guide.completionPercent}%
              </p>
            </div>
          </div>

          <div className="mt-3 h-2 rounded-full bg-[#EFE9DC] dark:bg-[#23201B]">
            <div
              className="h-full rounded-full bg-[#1B4BFF] transition-[width] duration-300 dark:bg-[#4F7BFF]"
              style={{ width: `${guide.completionPercent}%` }}
            />
          </div>

          <div className="mt-3 grid grid-cols-3 gap-1.5">
            {guide.steps.map((step) => {
              const complete = step.status === "complete";
              const active = guide.nextStep === step.key;

              return (
                <div
                  key={step.key}
                  className={`flex min-h-[60px] flex-col items-start justify-center gap-1 rounded-[14px] border px-2.5 py-2 ${
                    complete
                      ? "border-[#B6E2CA] bg-[#DFF2E8] text-[#157347] dark:border-[#157347]/40 dark:bg-[#157347]/20 dark:text-[#4ADE80]"
                      : active
                        ? "border-[#1B4BFF] bg-[#E8EEFF]/70 text-[#161513] dark:border-[#4F7BFF] dark:bg-[#172554]/50 dark:text-[#F4EFE6]"
                        : "border-[#DDD5C7] bg-[#F4EFE6] text-[#57524A] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${
                      complete
                        ? "border-[#B6E2CA] bg-[#FCFBF8] text-[#157347] dark:border-[#157347]/40 dark:bg-[#1A1815] dark:text-[#4ADE80]"
                        : active
                          ? "border-[#C9D6FF] bg-[#FCFBF8] text-[#1B4BFF] dark:border-[#4F7BFF]/40 dark:bg-[#1A1815] dark:text-[#7FA2FF]"
                          : "border-[#DDD5C7] bg-[#FCFBF8] text-[#7C756B] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#8D8579]"
                    }`}
                  >
                    <StepStatusIcon complete={complete} />
                  </span>
                  <p className="text-[12px] font-bold leading-4 tracking-tight">
                    {step.label}
                  </p>
                </div>
              );
            })}
          </div>

          <p className="mt-2.5 text-[11px] leading-4 text-[#7C756B] sm:text-xs dark:text-[#8D8579]">
            You can continue anytime from your profile.
          </p>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[40px] rounded-[12px] border border-[#DDD5C7] bg-[#EFE9DC] px-3 py-2 text-[13px] font-bold text-[#57524A] transition hover:border-[#C5BBAE] hover:text-[#161513] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]"
            >
              Not now
            </button>
            <button
              ref={primaryButtonRef}
              type="button"
              onClick={() => {
                if (action.step) {
                  onContinue(action.step);
                }
              }}
              disabled={!action.step || isBusy}
              className={`min-h-[40px] rounded-[12px] px-3 py-2 text-[13px] font-bold transition ${
                !action.step || isBusy
                  ? "cursor-not-allowed border border-[#DDD5C7] bg-[#EFE9DC] text-[#7C756B] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#8D8579]"
                  : "bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] hover:bg-[#153ED9] dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
              }`}
            >
              {isBusy && action.step === "claim_reward" ? "Claiming..." : action.label}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
