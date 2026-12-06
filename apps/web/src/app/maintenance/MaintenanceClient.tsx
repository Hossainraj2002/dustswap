"use client";

import { useEffect, useMemo, useState } from "react";
import {
  MAINTENANCE_BYPASS_SESSION_KEY,
} from "@/lib/maintenanceBypassToken";

const DEFAULT_MESSAGE =
  "We are upgrading our system. We expect to be back in approximately four hours. Thank you for your patience.";

function formatRemaining(ms: number): string {
  if (ms <= 0) return "0:00:00";
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export function MaintenanceClient() {
  const endAtMs = useMemo(() => {
    const raw = process.env.NEXT_PUBLIC_MAINTENANCE_END_AT?.trim();
    if (!raw) return null;
    const t = Date.parse(raw);
    return Number.isFinite(t) ? t : null;
  }, []);

  const message =
    process.env.NEXT_PUBLIC_MAINTENANCE_MESSAGE?.trim() || DEFAULT_MESSAGE;

  const [now, setNow] = useState(() => Date.now());
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (endAtMs === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [endAtMs]);

  const remainingMs = endAtMs !== null ? endAtMs - now : null;
  const showCountdown = endAtMs !== null && remainingMs !== null && remainingMs > 0;
  const countdownDone = endAtMs !== null && remainingMs !== null && remainingMs <= 0;

  async function onUnlock(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/maintenance/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        apiToken?: string;
      };
      if (!res.ok || !data.ok || typeof data.apiToken !== "string") {
        setError("Could not unlock. Check your password or try again later.");
        return;
      }
      try {
        sessionStorage.setItem(MAINTENANCE_BYPASS_SESSION_KEY, data.apiToken);
      } catch {
        setError("Storage blocked; allow site data and retry.");
        return;
      }
      window.location.href = "/";
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="theme-page flex min-h-screen items-center justify-center bg-[#F4EFE6] px-6 py-16 dark:bg-[#12110F]">
      <div className="w-full max-w-2xl rounded-[24px] border border-[#DDD5C7] bg-[#FCFBF8] px-6 py-10 shadow-[0_2px_0_#DDD5C7,0_16px_42px_rgba(22,21,19,0.06)] sm:px-10 sm:py-14 dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
        <div className="mb-6 inline-flex rounded-full border border-[#C9D6FF] bg-[#E8EEFF] px-3 py-1 text-xs font-bold uppercase tracking-[0.16em] text-[#1B4BFF] dark:border-[#4F7BFF]/35 dark:bg-[#172554]/50 dark:text-[#7FA2FF]">
          Scheduled maintenance
        </div>

        <div className="space-y-4">
          <h1 className="font-editorial text-balance text-3xl font-medium tracking-[-0.02em] text-[#161513] sm:text-4xl dark:text-[#F4EFE6]">
            We&apos;re upgrading DustSwap
          </h1>
          <p className="max-w-xl text-base leading-7 text-[#57524A] sm:text-lg dark:text-[#BFB8AC]">
            {message}
          </p>
        </div>

        {showCountdown ? (
          <div className="mt-8 rounded-[18px] border border-[#DDD5C7] bg-[#F4EFE6] px-4 py-5 text-center sm:px-5 dark:border-[#2E2A24] dark:bg-[#23201B]">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#7C756B] dark:text-[#8D8579]">
              Estimated time remaining
            </p>
            <p className="mt-2 font-mono text-3xl font-bold tabular-nums text-[#161513] dark:text-[#F4EFE6]">
              {formatRemaining(remainingMs!)}
            </p>
          </div>
        ) : null}

        {countdownDone ? (
          <div className="mt-8 rounded-[18px] border border-[#C9D6FF] bg-[#E8EEFF] px-4 py-4 text-sm leading-6 text-[#102A7A] sm:px-5 dark:border-[#4F7BFF]/35 dark:bg-[#172554]/50 dark:text-[#E8EEFF]">
            We&apos;re finishing the upgrade. The site may come back online shortly.
          </div>
        ) : null}

        <div className="mt-10 rounded-[18px] border border-[#DDD5C7] bg-[#EFE9DC]/70 px-4 py-4 text-sm leading-6 text-[#57524A] sm:px-5 dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]">
          Normal access returns automatically when maintenance mode is turned off
          in our deployment settings.
        </div>

        <form onSubmit={onUnlock} className="mt-10 space-y-4 border-t border-[#DDD5C7] pt-10 dark:border-[#2E2A24]">
          <p className="text-sm font-bold text-[#161513] dark:text-[#F4EFE6]">Operator access</p>
          <p className="text-sm text-[#57524A] dark:text-[#BFB8AC]">
            If your team configured a maintenance password, enter it to continue testing.
          </p>
          <label className="block">
            <span className="sr-only">Password</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-[12px] border border-[#DDD5C7] bg-[#FCFBF8] px-4 py-3 text-[#161513] outline-none placeholder:text-[#7C756B] focus:border-[#1B4BFF] focus:ring-2 focus:ring-[#1B4BFF]/15 dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#F4EFE6]"
              placeholder="Maintenance password"
              disabled={busy}
            />
          </label>
          {error ? (
            <p className="text-sm text-[#B42318] dark:text-[#F87171]" role="alert">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy || !password.trim()}
            className="w-full rounded-[12px] bg-[#1B4BFF] px-4 py-3 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
          >
            {busy ? "Checking…" : "Unlock app"}
          </button>
        </form>
      </div>
    </main>
  );
}
