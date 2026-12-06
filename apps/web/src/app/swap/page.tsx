"use client";

import dynamic from "next/dynamic";

function SwapPageFallback() {
  return (
    <div
      className="flex flex-col items-center justify-center overflow-x-hidden bg-[var(--ds-bg-app)] px-3 py-6 sm:px-6 sm:py-10"
      style={{ minHeight: "calc(100dvh - 100px)" }}
    >
      <div className="mb-6 text-center">
        <h1 className="font-editorial text-[34px] font-semibold leading-[1.08] tracking-[-0.025em] text-[var(--ds-text-primary)] sm:text-[42px]">
          Swap &amp; Bridge
        </h1>
        <p className="mt-1.5 text-sm text-[var(--ds-text-secondary)]">
          Best-route swaps across Base and supported chains with OpenOcean routing.
        </p>
      </div>
      <div className="mx-auto flex w-full max-w-[432px] justify-center">
        <div className="w-full rounded-[18px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-6 shadow-[var(--ds-shadow-card)]">
          <div className="mb-8 h-8 w-24 animate-pulse rounded-xl bg-[var(--ds-bg-muted)]" />
          <div className="space-y-5">
            <div className="h-28 animate-pulse rounded-2xl bg-[var(--ds-bg-muted)]" />
            <div className="mx-auto h-11 w-11 animate-pulse rounded-full bg-[var(--ds-bg-muted)]" />
            <div className="h-28 animate-pulse rounded-2xl bg-[var(--ds-bg-muted)]" />
            <div className="h-14 animate-pulse rounded-2xl bg-[var(--ds-bg-soft)]" />
          </div>
          <div className="mx-auto mt-8 h-4 w-40 animate-pulse rounded-full bg-[var(--ds-bg-muted)]" />
        </div>
      </div>
    </div>
  );
}

const SwapPageClient = dynamic(() => import("@/components/swap/SwapPageClient"), {
  ssr: false,
  loading: () => <SwapPageFallback />,
});

export default function SwapPage() {
  return <SwapPageClient />;
}
