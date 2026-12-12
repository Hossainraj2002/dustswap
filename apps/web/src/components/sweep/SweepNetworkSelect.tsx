"use client";

import { useEffect, useId, useRef, useState } from "react";
import { type SweepChain } from "@/config/sweepChainConfig";
import { SweepNetworkIcon } from "@/components/sweep/SweepNetworkIcon";

export function SweepNetworkSelect({
  chains,
  chainId,
  onChainChange,
  disabled,
}: {
  chains: SweepChain[];
  chainId: number;
  onChainChange: (chainId: number) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(0, chains.findIndex((chain) => chain.id === chainId));
  const activeChain = chains[activeIndex];

  useEffect(() => {
    if (!open) return;
    itemRefs.current[activeIndex]?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, activeIndex]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  if (chains.length === 0 || !activeChain) return null;
  const canSwitch = chains.length > 1;

  const closeAndFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div
      ref={rootRef}
      className="relative inline-flex flex-col items-center"
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget as Node)
        ) {
          setOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          closeAndFocus();
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        title={activeChain.label}
        aria-label={`Select network, current network: ${activeChain.label}`}
        aria-haspopup={canSwitch ? "menu" : undefined}
        aria-expanded={canSwitch ? open : undefined}
        aria-controls={open ? menuId : undefined}
        disabled={disabled || !canSwitch}
        onClick={() => {
          if (canSwitch) setOpen((current) => !current);
        }}
        onKeyDown={(event) => {
          if (canSwitch && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={`inline-flex min-h-[44px] min-w-[200px] items-center justify-between gap-3 rounded-[16px] border px-3.5 py-2 text-[14px] font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4BFF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-[#12110F] ${
          open
            ? "border-[#1B4BFF] bg-[#FCFBF8] text-[#161513] shadow-[0_2px_0_#1B4BFF] dark:border-[#4F7BFF] dark:bg-[#1A1815] dark:text-[#F4EFE6] dark:shadow-[0_2px_0_#4F7BFF]"
            : "border-[#DDD5C7] bg-[#FCFBF8] text-[#161513] shadow-[0_2px_0_#DDD5C7] hover:border-[#1B4BFF] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:text-[#F4EFE6] dark:shadow-[0_2px_0_#2E2A24] dark:hover:border-[#4F7BFF]"
        }`}
      >
        <span className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EFE9DC] p-1 dark:bg-[#FCFBF8]">
            <SweepNetworkIcon chainId={activeChain.id} className="h-5 w-5 rounded-full" decorative />
          </span>
          <span className="whitespace-nowrap">{activeChain.label}</span>
        </span>
        {canSwitch ? (
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`h-4 w-4 shrink-0 text-[#7C756B] transition-transform duration-150 dark:text-[#8D8579] ${
              open ? "rotate-180 text-[#1B4BFF] dark:text-[#7FA2FF]" : ""
            }`}
          >
            <path d="m5 7.5 5 5 5-5" />
          </svg>
        ) : null}
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Select sweep network"
          className="animate-fade-in absolute left-1/2 top-[calc(100%+0.5rem)] z-[40] flex max-h-[60dvh] w-[236px] -translate-x-1/2 flex-col gap-1 overflow-y-auto rounded-[18px] border border-[#DDD5C7] bg-[#FCFBF8] p-1.5 shadow-[0_3px_0_#DDD5C7,0_18px_40px_rgba(22,21,19,0.14)] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-[0_3px_0_#2E2A24,0_18px_48px_rgba(0,0,0,0.48)]"
        >
          {chains.map((chain, index) => {
            const active = chain.id === chainId;
            return (
              <button
                ref={(element) => { itemRefs.current[index] = element; }}
                key={chain.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                tabIndex={-1}
                onKeyDown={(event) => {
                  let nextIndex: number | undefined;
                  if (event.key === "ArrowDown") nextIndex = (index + 1) % chains.length;
                  if (event.key === "ArrowUp") nextIndex = (index - 1 + chains.length) % chains.length;
                  if (event.key === "Home") nextIndex = 0;
                  if (event.key === "End") nextIndex = chains.length - 1;
                  if (nextIndex !== undefined) {
                    event.preventDefault();
                    itemRefs.current[nextIndex]?.focus();
                  }
                  if (event.key === "Tab") closeAndFocus();
                }}
                onClick={() => {
                  if (!active) onChainChange(chain.id);
                  closeAndFocus();
                }}
                className={`flex min-h-[42px] w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[13.5px] font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1B4BFF] ${
                  active
                    ? "bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] dark:bg-[#4F7BFF] dark:text-white"
                    : "text-[#57524A] hover:bg-[#EFE9DC] hover:text-[#161513] dark:text-[#BFB8AC] dark:hover:bg-[#23201B] dark:hover:text-[#F4EFE6]"
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full p-0.5 ${
                    active
                      ? "bg-[#FCFBF8] shadow-[0_1px_2px_rgba(16,42,122,0.22)]"
                      : "bg-[#EFE9DC] dark:bg-[#FCFBF8]"
                  }`}
                >
                  <SweepNetworkIcon chainId={chain.id} className="h-4 w-4 rounded-full" decorative />
                </span>
                <span className="flex-1 whitespace-nowrap">{chain.label}</span>
                {active ? (
                  <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m5 12 4 4L19 6" />
                  </svg>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
