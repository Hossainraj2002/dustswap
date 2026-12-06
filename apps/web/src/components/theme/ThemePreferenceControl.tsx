"use client";

import { useTheme, type ThemePreference } from "@/components/theme/ThemeProvider";

const THEME_OPTIONS: Array<{
  label: string;
  value: ThemePreference;
  description: string;
}> = [
  {
    label: "Light",
    value: "light",
    description: "Warm Paper & Cobalt",
  },
  {
    label: "Dark",
    value: "dark",
    description: "Warm Obsidian & Cobalt",
  },
  {
    label: "System",
    value: "system",
    description: "Match device setting",
  },
];

type ThemePreferenceControlProps = {
  variant?: "card" | "compact";
  className?: string;
};

export function ThemePreferenceControl({
  variant = "card",
  className = "",
}: ThemePreferenceControlProps) {
  const { preference, resolvedTheme, setPreference } = useTheme();
  const compact = variant === "compact";

  return (
    <section
      className={`${
        compact
          ? "rounded-2xl border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3.5 py-3 shadow-[var(--ds-shadow-card)]"
          : "rounded-2xl border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-4 py-4 shadow-[var(--ds-shadow-card)] sm:px-5"
      } ${className}`}
    >
      <div className={compact ? "flex items-center justify-between gap-3" : "flex flex-col gap-1"}>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--ds-text-muted)]">
            Appearance
          </p>
          <h2
            className={`${compact ? "mt-0.5 text-sm" : "mt-0.5 text-lg"} font-editorial font-semibold text-[var(--ds-text-primary)]`}
          >
            {compact ? "Theme" : "Interface appearance"}
          </h2>
        </div>
        <p className="text-xs font-medium text-[var(--ds-text-secondary)]">
          Active: {resolvedTheme === "dark" ? "Warm Obsidian" : "Warm Paper"}
        </p>
      </div>

      <div className={compact ? "mt-2.5 grid grid-cols-3 gap-1.5" : "mt-3.5 grid gap-2 sm:grid-cols-3"}>
        {THEME_OPTIONS.map((option) => {
          const active = option.value === preference;

          return (
            <button
              key={option.value}
              type="button"
              onClick={() => setPreference(option.value)}
              className={`${
                compact ? "rounded-xl px-2.5 py-2 text-center" : "rounded-xl px-3.5 py-3 text-left"
              } border transition-all duration-150 ${
                active
                  ? "border-[#1B4BFF] bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] dark:border-[#4F7BFF] dark:bg-[#4F7BFF]"
                  : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] text-[var(--ds-text-secondary)] hover:border-[var(--ds-border-strong)] hover:text-[var(--ds-text-primary)]"
              }`}
              aria-pressed={active}
            >
              <span className={`${compact ? "text-xs" : "text-sm"} block font-semibold`}>
                {option.label}
              </span>
              {compact ? null : (
                <span className={`mt-0.5 block text-[11px] leading-4 ${active ? "text-white/85" : "text-[var(--ds-text-muted)]"}`}>
                  {option.description}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
