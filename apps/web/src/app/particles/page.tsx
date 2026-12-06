'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAccount } from 'wagmi';
import { buildPublicApiUrl, publicApiFetch } from '@/lib/apiBase';

interface Balance {
  totalPoints:   number;
  rank:          number;
  streak:        number;
  longestStreak: number;
  referralCode:  string;
}

interface LeaderboardEntry {
  rank:    number;
  address: string;
  points:  number;
}

export default function ParticlesPage() {
  const { address } = useAccount();
  const [balance, setBalance] = useState<Balance | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  const fetchBalance = useCallback(async () => {
    if (!address) return;
    try {
      const res = await fetch(buildPublicApiUrl(`/api/points/${address}`));
      if (!res.ok) return;
      const data = await res.json();
      if (data.success) {
        const b = data.balance ?? data;
        setBalance({
          totalPoints: Number(b.totalPoints ?? 0),
          rank: Number(b.rank ?? 0),
          streak: Number(b.streak ?? 0),
          longestStreak: Number(b.longestStreak ?? 0),
          referralCode: String(b.referralCode ?? ''),
        });
      }
    } catch {
      // Keep page resilient if balance fetch fails
    }
  }, [address]);

  const fetchLeaderboard = useCallback(async () => {
    try {
      const res = await publicApiFetch(
        buildPublicApiUrl('/api/points/leaderboards?type=particle_points&limit=25')
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && Array.isArray(data.entries)) {
        setLeaderboard(
          data.entries.map((entry: { rank?: number; address?: string; totalPoints?: number }) => ({
            rank: Number(entry.rank ?? 0),
            address: String(entry.address ?? ''),
            points: Number(entry.totalPoints ?? 0),
          }))
        );
      }
    } catch {
      // Keep page resilient if leaderboard fetch fails
    }
  }, []);

  useEffect(() => {
    fetchBalance();
    fetchLeaderboard();
  }, [fetchBalance, fetchLeaderboard]);

  return (
    <div
      className="theme-page bg-[#F4EFE6] px-4 py-8 text-[#161513] dark:bg-[#12110F] dark:text-[#F4EFE6]"
      style={{ minHeight: '100dvh' }}
    >
      <div className="mx-auto max-w-xl space-y-6">
        <div className="text-center">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#1B4BFF] dark:text-[#7FA2FF]">
            Particle Points
          </p>
          <h1 className="font-editorial mt-1 text-3xl font-medium tracking-[-0.02em]">
            Dust Particles Leaderboard
          </h1>
        </div>
        {balance ? (
          <div className="rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] p-6 shadow-[0_2px_0_#DDD5C7] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
            <h3 className="font-semibold mb-2">Your Balance</h3>
            <p className="text-sm text-[#57524A] dark:text-[#BFB8AC]">Total Points: <span className="font-mono font-bold text-[#161513] dark:text-[#F4EFE6]">{balance.totalPoints}</span></p>
            <p className="text-sm text-[#57524A] dark:text-[#BFB8AC]">Rank: <span className="font-mono font-bold text-[#161513] dark:text-[#F4EFE6]">{balance.rank}</span></p>
            <p className="text-sm text-[#57524A] dark:text-[#BFB8AC]">Current Streak: <span className="font-mono font-bold text-[#161513] dark:text-[#F4EFE6]">{balance.streak}</span></p>
            <p className="text-sm text-[#57524A] dark:text-[#BFB8AC]">Longest Streak: <span className="font-mono font-bold text-[#161513] dark:text-[#F4EFE6]">{balance.longestStreak}</span></p>
            <p className="text-sm text-[#57524A] dark:text-[#BFB8AC]">Your Referral Code: <span className="font-mono font-bold text-[#1B4BFF] dark:text-[#7FA2FF]">{balance.referralCode}</span></p>
          </div>
        ) : (
          <p className="text-center text-sm text-[#57524A] dark:text-[#BFB8AC]">Connect your wallet to view your balance.</p>
        )}
        <div className="rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] p-6 shadow-[0_2px_0_#DDD5C7] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
          <h2 className="font-editorial text-2xl font-medium mb-4">Top Earners</h2>
          <ol className="space-y-2 list-none font-mono text-sm text-[#57524A] dark:text-[#BFB8AC]">
            {leaderboard.map((entry) => (
              <li
                key={entry.address}
                className="flex items-center justify-between gap-3 rounded-[10px] border border-[#EFE9DC] bg-[#F4EFE6]/60 px-3 py-2 dark:border-[#2E2A24] dark:bg-[#23201B]"
              >
                <span className="min-w-0 truncate">
                  <span className="font-bold text-[#1B4BFF] dark:text-[#7FA2FF]">#{entry.rank}</span>{' '}
                  <span className="text-[#161513] dark:text-[#F4EFE6]">
                    {entry.address.length > 12
                      ? `${entry.address.slice(0, 6)}...${entry.address.slice(-4)}`
                      : entry.address}
                  </span>
                </span>
                <span className="shrink-0 font-bold tabular-nums text-[#161513] dark:text-[#F4EFE6]">
                  {entry.points.toLocaleString()} PP
                </span>
              </li>
            ))}
          </ol>
        </div>

        {/* $DUST info */}
        <div className="rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] p-6 shadow-[0_2px_0_#DDD5C7] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
          <h3 className="font-semibold mb-2">$DUST Token</h3>
          <p className="text-sm leading-6 text-[#57524A] dark:text-[#BFB8AC]">
            Dust Particles track your activity across DustSweep, Swap, Daily Check-Ins, and Quests on Base.
          </p>
        </div>
      </div>
    </div>
  );
}
