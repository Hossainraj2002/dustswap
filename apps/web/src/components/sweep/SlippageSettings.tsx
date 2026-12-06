"use client";

import { type ReactNode, useEffect, useState } from "react";
import { SweepModal } from "@/components/sweep/SweepModal";

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function Toggle({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="grid h-10 w-[150px] grid-cols-2 rounded-[12px] border border-[#DDD5C7] bg-[#EFE9DC] p-1 dark:border-[#2E2A24] dark:bg-[#23201B]">
      <button
        type="button"
        onClick={() => onChange(false)}
        className={cx(
          "min-h-0 rounded-[9px] text-sm font-semibold transition",
          !value
            ? "bg-[#FCFBF8] text-[#161513] shadow-[0_1px_2px_rgba(22,21,19,0.08)] dark:bg-[#1A1815] dark:text-[#F4EFE6]"
            : "text-[#57524A] hover:text-[#161513] dark:text-[#BFB8AC]",
        )}
      >
        Off
      </button>
      <button
        type="button"
        onClick={() => onChange(true)}
        className={cx(
          "min-h-0 rounded-[9px] text-sm font-semibold transition",
          value
            ? "bg-[#1B4BFF] text-white dark:bg-[#4F7BFF]"
            : "text-[#57524A] hover:text-[#161513] dark:text-[#BFB8AC]",
        )}
      >
        On
      </button>
    </div>
  );
}

function InfoIcon({ title }: { title: string }) {
  return (
    <span
      title={title}
      className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full text-[11px] font-semibold text-slate-400 ring-1 ring-slate-300 dark:ring-white/20"
    >
      i
    </span>
  );
}

function SettingRow({
  label,
  info,
  children,
}: {
  label: string;
  info: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-[15px] font-medium text-slate-900 dark:text-white">{label}</span>
        <InfoIcon title={info} />
      </div>
      {children}
    </div>
  );
}

export function SlippageSettings({
  isOpen,
  slippageBps,
  onChange,
  batchMode,
  onBatchModeChange,
  smartRouting,
  onSmartRoutingChange,
  autoSelectionUsd,
  onAutoSelectionUsdChange,
  removeFailedTokens,
  onRemoveFailedTokensChange,
  onClose,
}: {
  isOpen: boolean;
  slippageBps: number;
  onChange: (value: number) => void;
  batchMode: boolean;
  onBatchModeChange: (value: boolean) => void;
  smartRouting: boolean;
  onSmartRoutingChange: (value: boolean) => void;
  /** null = no ceiling; the field renders blank until the user types an amount. */
  autoSelectionUsd: number | null;
  onAutoSelectionUsdChange: (value: number | null) => void;
  removeFailedTokens: boolean;
  onRemoveFailedTokensChange: (value: boolean) => void;
  onClose: () => void;
}) {
  const [customValue, setCustomValue] = useState((slippageBps / 100).toString());
  const [autoValue, setAutoValue] = useState(
    autoSelectionUsd === null ? "" : `$${autoSelectionUsd}`,
  );

  useEffect(() => {
    setCustomValue((slippageBps / 100).toString());
  }, [slippageBps]);

  useEffect(() => {
    setAutoValue(autoSelectionUsd === null ? "" : `$${autoSelectionUsd}`);
  }, [autoSelectionUsd]);

  if (!isOpen) return null;

  return (
    <SweepModal onClose={onClose} label="Sweep settings" layer={95}>
      <div className="max-h-[86dvh] w-full max-w-[400px] overflow-y-auto overscroll-contain rounded-[24px] border border-[#DDD5C7] bg-[#FCFBF8] p-5 shadow-[0_3px_0_#DDD5C7,0_26px_70px_rgba(22,21,19,0.22)] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-[0_30px_90px_rgba(0,0,0,0.5)]">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="font-editorial text-2xl font-medium tracking-[-0.02em] text-[#161513] dark:text-[#F4EFE6]">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-[11px] text-[#7C756B] transition hover:bg-[#EFE9DC] hover:text-[#161513] dark:hover:bg-[#23201B] dark:hover:text-[#F4EFE6]"
            aria-label="Close settings"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <div className="space-y-3.5">
          <SettingRow label="Slippage" info="Maximum accepted price movement before the sweep reverts.">
            <div className="flex h-10 w-[150px] items-center rounded-[12px] border border-[#DDD5C7] bg-[#EFE9DC] p-1 dark:border-[#2E2A24] dark:bg-[#23201B]">
              <button
                type="button"
                onClick={() => onChange(50)}
                className={cx(
                  "min-h-0 h-8 rounded-[9px] px-3 text-sm font-semibold transition",
                  slippageBps === 50
                    ? "bg-[#1B4BFF] text-white dark:bg-[#4F7BFF]"
                    : "text-[#57524A] dark:text-[#BFB8AC]",
                )}
              >
                Auto
              </button>
              <input
                value={customValue}
                onChange={(event) => {
                  const next = event.target.value.replace(/[^\d.]/g, "");
                  const parsed = Number(next);
                  if (Number.isFinite(parsed) && parsed > 50) {
                    setCustomValue("50");
                    onChange(5000);
                    return;
                  }
                  setCustomValue(next);
                  if (Number.isFinite(parsed) && parsed >= 0) {
                    onChange(Math.min(5000, Math.round(parsed * 100)));
                  }
                }}
                inputMode="decimal"
                aria-label="Custom slippage percentage"
                className="h-8 min-w-0 flex-1 bg-transparent px-2 text-center text-sm font-semibold text-[#161513] outline-none dark:text-[#F4EFE6]"
              />
              <span className="px-1 text-sm text-[#7C756B] dark:text-[#8D8579]">%</span>
            </div>
          </SettingRow>
          {slippageBps > 500 ? (
            <p className="rounded-[12px] border border-[#E6C775] bg-[#FBF3DC] px-3 py-2 text-xs font-medium text-[#8A5A00] dark:border-[#D99B00]/35 dark:bg-[#D99B00]/15 dark:text-[#FCD34D]">
              High slippage ({(slippageBps / 100).toFixed(2)}%) may result in an unfavorable swap rate.
            </p>
          ) : null}

          <SettingRow label="Batch mode" info="When available, approvals and the sweep are sent together through wallet batch calls.">
            <Toggle value={batchMode} onChange={onBatchModeChange} />
          </SettingRow>

          <SettingRow label="Smart routing" info="Quote every selected asset through the best available Base route.">
            <Toggle value={smartRouting} onChange={onSmartRoutingChange} />
          </SettingRow>

          <SettingRow
            label="Auto selection"
            info="Auto adds assets with a wallet value at or below this amount. Leave blank for no limit."
          >
            <input
              value={autoValue}
              placeholder="No limit"
              inputMode="decimal"
              onChange={(event) => {
                const next = event.target.value;
                setAutoValue(next);
                const digits = next.replace(/[^\d.]/g, "");
                // Empty (or just "$") clears the ceiling instead of collapsing to 0, which would
                // otherwise make Auto select nothing.
                if (digits === "") {
                  onAutoSelectionUsdChange(null);
                  return;
                }
                const parsed = Number(digits);
                if (Number.isFinite(parsed) && parsed >= 0) {
                  onAutoSelectionUsdChange(parsed);
                }
              }}
              className="h-10 w-[150px] rounded-[12px] border border-[#DDD5C7] bg-[#EFE9DC] px-3 text-center text-sm font-semibold text-[#161513] outline-none transition placeholder:text-[#7C756B] focus:border-[#1B4BFF] focus:bg-[#FCFBF8] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#F4EFE6] dark:placeholder:text-[#8D8579] dark:focus:border-[#4F7BFF] dark:focus:bg-[#1A1815]"
            />
          </SettingRow>

          <SettingRow label="Remove failed tokens" info="When on, tokens without a route are removed from From after quoting.">
            <Toggle value={removeFailedTokens} onChange={onRemoveFailedTokensChange} />
          </SettingRow>
        </div>
      </div>
    </SweepModal>
  );
}
