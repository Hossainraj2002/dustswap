"use client";

import { useState, useEffect } from "react";
import { useAccount } from "wagmi";
import { fetchPointHistory, type PointHistoryEntry } from "@/lib/points";

function HistoryIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l4 2" />
    </svg>
  );
}

function XIcon({ className }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

export function LeaderboardHistory() {
  const { address, isConnected } = useAccount();
  const [isOpen, setIsOpen] = useState(false);
  const [history, setHistory] = useState<PointHistoryEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && address) {
      setIsLoading(true);
      setError(null);
      fetchPointHistory(address)
        .then((data) => {
          if (data.success) {
            setHistory(data.history);
          } else {
            setError(data.error || "Failed to load history");
          }
        })
        .catch((err) => {
          setError((err as Error).message);
        })
        .finally(() => {
          setIsLoading(false);
        });
    }
  }, [isOpen, address]);

  if (!isConnected) {
    return null;
  }

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#DDD5C7] bg-[#EFE9DC] text-[#57524A] transition hover:border-[#1B4BFF] hover:bg-[#E8EEFF] hover:text-[#1B4BFF] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]"
        title="View PP History"
      >
        <HistoryIcon className="h-3.5 w-3.5" />
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#161513]/45 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-md overflow-hidden rounded-[22px] border border-[#DDD5C7] bg-[#FCFBF8] shadow-[0_3px_0_#DDD5C7,0_24px_60px_rgba(22,21,19,0.22)] dark:border-[#2E2A24] dark:bg-[#1A1815]">
            <div className="flex items-center justify-between border-b border-[#DDD5C7] p-5 dark:border-[#2E2A24]">
              <h2 className="font-editorial text-xl font-medium text-[#161513] dark:text-[#F4EFE6]">PP Earning History</h2>
              <button
                onClick={() => setIsOpen(false)}
                className="rounded-full p-1.5 text-[#7C756B] transition hover:bg-[#EFE9DC] hover:text-[#161513] dark:hover:bg-[#23201B] dark:hover:text-[#F4EFE6]"
              >
                <XIcon className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-5">
              {isLoading ? (
                <div className="flex flex-col items-center justify-center py-10">
                  <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#E8EEFF] border-t-[#1B4BFF]"></div>
                  <p className="mt-3 text-sm text-[#57524A] dark:text-[#BFB8AC]">Loading history...</p>
                </div>
              ) : error ? (
                <div className="rounded-[14px] border border-[#F5C2C7] bg-[#FFF5F5] p-4 text-center">
                  <p className="text-sm text-[#B42318]">{error}</p>
                </div>
              ) : history.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <HistoryIcon className="mb-3 h-10 w-10 text-[#C5BBAE]" />
                  <p className="text-sm font-semibold text-[#161513] dark:text-[#F4EFE6]">No history found</p>
                  <p className="mt-1 text-xs text-[#7C756B]">
                    Complete quests or spin to earn PP.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {history.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between rounded-[14px] border border-[#DDD5C7] bg-[#F4EFE6] p-3 dark:border-[#2E2A24] dark:bg-[#23201B]"
                    >
                      <div>
                        <p className="text-sm font-semibold text-[#161513] dark:text-[#F4EFE6]">
                          {entry.label}
                        </p>
                        <p className="text-[11px] text-[#7C756B] dark:text-[#8D8579]">
                          {entry.createdAt
                            ? new Date(entry.createdAt).toLocaleString(undefined, {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })
                            : "Recent"}
                        </p>
                      </div>
                      <div className="font-mono font-bold tabular-nums text-[#157347] dark:text-[#4ADE80]">
                        +{entry.points.toLocaleString()} PP
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
