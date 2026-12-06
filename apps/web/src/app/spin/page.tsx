"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { encodeFunctionData } from "viem";
import { HistoryIcon } from "@/components/NavIcons";
import { SpinWheel } from "@/components/spin/SpinWheel";
import { WalletConnectButton } from "@/components/wallet/WalletConnectButton";
import { useBaseChainSwitch } from "@/hooks/useBaseChainSwitch";
import { useWalletConnection } from "@/hooks/useWalletConnection";
import { emitDataInvalidation, subscribeToDataInvalidation } from "@/lib/clientEvents";
import { explorerTxUrl } from "@/lib/contracts";
import {
  clearPointsSummaryCache,
  fetchPointsSummary,
  fetchSpinHistory,
  performSpin,
  type PointsBalance,
  type SpinHistoryEntry,
  type SpinReward,
} from "@/lib/points";
import { DATA_SUFFIX } from "@/lib/builderCode";
import {
  buildBasePaymasterCapabilities,
  isPaymasterEnabled,
  isUserRejectedRequest,
} from "@/lib/paymaster";
import {
  SPIN_CONTRACT_ADDRESS,
  SPIN_TRIGGER_ABI,
  SPIN_WHEEL_DURATION_MS,
  formatTicketLabel,
  getSpinTargetRotation,
  shortTxHash,
} from "@/lib/spin";
import { BASE_CHAIN_ID } from "@/lib/tokens";

type ToastState =
  | {
      kind: "success" | "error";
      message: string;
    }
  | null;

type FlowStage = "idle" | "wallet" | "verifying" | "spinning";

function getErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return String(error ?? "Unknown error");
}

function isTxHash(value: unknown): value is `0x${string}` {
  return typeof value === "string" && /^0x[a-fA-F0-9]{64}$/.test(value);
}

function toHexChainId(chainId: number) {
  return `0x${chainId.toString(16)}`;
}

function resolveSendCallsId(result: unknown) {
  if (typeof result === "string" && result.trim()) {
    return result;
  }

  if (result && typeof result === "object" && "id" in result) {
    const value = (result as { id?: unknown }).id;
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }

  if (result && typeof result === "object" && "batchId" in result) {
    const value = (result as { batchId?: unknown }).batchId;
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }

  return "";
}

function getTicketMessage(isConnected: boolean, ticketCount: number) {
  if (!isConnected) {
    return "Connect your wallet to view tickets and unlock the spin wheel.";
  }

  if (ticketCount <= 0) {
    return "You didn't have any Ticket, get 3 Ticket daily by check in.";
  }

  return `You have "${ticketCount}" Ticket${ticketCount === 1 ? "" : "s"}, you can spin "${ticketCount}" times for free.`;
}

function getRewardToastMessage(reward: SpinReward) {
  if (reward.type === "usdc") {
    return `You won ${reward.amount} USDC.`;
  }

  return `You won ${reward.pointsAwarded} PP.`;
}

function getInlineRewardTitle(reward: SpinReward) {
  if (reward.type === "usdc") {
    return `You won ${reward.amount} USDC`;
  }

  return `You won ${reward.pointsAwarded} PP`;
}

function getInlineRewardDescription(reward: SpinReward) {
  if (reward.type === "usdc") {
    return "Reward confirmed onchain.";
  }

  return "Added to your DustSwap balance.";
}

function SpinHistoryDrawer({
  open,
  onClose,
  history,
  isLoading,
}: {
  open: boolean;
  onClose: () => void;
  history: SpinHistoryEntry[];
  isLoading: boolean;
}) {
  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-[#161513]/40 backdrop-blur-sm">
      <button
        type="button"
        aria-label="Close history"
        className="absolute inset-0"
        onClick={onClose}
      />

      <aside className="relative flex h-full w-full max-w-md flex-col border-l border-[#DDD5C7] bg-[#F4EFE6] shadow-[-20px_0_48px_rgba(22,21,19,0.14)] dark:border-[#2E2A24] dark:bg-[#12110F]">
        <div className="flex items-center justify-between border-b border-[#DDD5C7] bg-[#FCFBF8] px-5 py-4 dark:border-[#2E2A24] dark:bg-[#1A1815]">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#1B4BFF] dark:text-[#7FA2FF]">
              Spin History
            </p>
            <h2 className="font-editorial mt-1 text-2xl font-medium tracking-[-0.02em] text-[#161513] dark:text-[#F4EFE6]">
              Your spin earnings
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[#DDD5C7] bg-[#EFE9DC] px-3.5 py-1.5 text-sm font-semibold text-[#57524A] transition hover:border-[#C5BBAE] hover:text-[#161513] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC] dark:hover:text-[#F4EFE6]"
          >
            Close
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={index}
                  className="h-24 animate-pulse rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] dark:border-[#2E2A24] dark:bg-[#1A1815]"
                />
              ))}
            </div>
          ) : history.length ? (
            <div className="space-y-3">
              {history.map((entry) => (
                <article
                  key={entry.id}
                  className="rounded-[20px] border border-[#DDD5C7] bg-[#FCFBF8] p-4 shadow-[0_2px_0_#DDD5C7] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#1B4BFF] dark:text-[#7FA2FF]">
                        {entry.reward.type === "usdc" ? "USDC Reward" : "PP Reward"}
                      </p>
                      <h3 className="mt-1 font-mono text-lg font-bold tracking-tight tabular-nums text-[#161513] dark:text-[#F4EFE6]">
                        {entry.reward.label}
                      </h3>
                    </div>

                    <div className="rounded-full border border-[#C9D6FF] bg-[#E8EEFF] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#102A7A] dark:border-[#4F7BFF]/35 dark:bg-[#4F7BFF]/15 dark:text-[#BFD1FF]">
                      {entry.executionType === "smart_wallet" ? "Smart Wallet" : "Wallet"}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-3 text-xs text-[#7C756B] dark:text-[#8D8579]">
                    <span>{entry.createdAt ? new Date(entry.createdAt).toLocaleString() : "--"}</span>
                    <span className="font-mono">{shortTxHash(entry.txHash)}</span>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3">
                    <span className="rounded-full border border-[#DDD5C7] bg-[#EFE9DC] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#57524A] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]">
                      {entry.ticketCost} Ticket
                    </span>

                    <a
                      href={explorerTxUrl(entry.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full border border-[#DDD5C7] bg-[#FCFBF8] px-3 py-1.5 text-xs font-semibold text-[#1B4BFF] transition hover:border-[#1B4BFF] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#7FA2FF]"
                    >
                      View tx
                    </a>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="rounded-[22px] border border-dashed border-[#C5BBAE] bg-[#FCFBF8] px-5 py-8 text-center dark:border-[#433E35] dark:bg-[#1A1815]">
              <p className="font-editorial text-xl font-medium text-[#161513] dark:text-[#F4EFE6]">No spin history yet</p>
              <p className="mt-2 text-sm leading-6 text-[#57524A] dark:text-[#BFB8AC]">
                Your confirmed wheel rewards will appear here after each successful spin.
              </p>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

export default function SpinPage() {
  const { address, isConnected } = useAccount();
  const { data: walletClient } = useWalletClient();
  const { supportsBaseAccountFeatures } = useWalletConnection();
  const { isOnBase, isSwitching: isSwitchingToBase, switchToBase } = useBaseChainSwitch();
  const publicClient = usePublicClient();

  const [isMounted, setIsMounted] = useState(false);
  const [balance, setBalance] = useState<PointsBalance | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [toast, setToast] = useState<ToastState>(null);
  const [flowStage, setFlowStage] = useState<FlowStage>("idle");
  const [wheelRotation, setWheelRotation] = useState(0);
  const [latestReward, setLatestReward] = useState<SpinReward | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [history, setHistory] = useState<SpinHistoryEntry[]>([]);

  const ticketCount = balance?.spinTickets ?? 0;
  const hasTicket = ticketCount > 0;
  const isBusy = flowStage !== "idle";
  const spinDisabled =
    !isConnected ||
    !hasTicket ||
    !SPIN_CONTRACT_ADDRESS ||
    !walletClient ||
    !publicClient ||
    isSwitchingToBase ||
    isBusy;

  const loadBalance = useCallback(
    async (options?: { force?: boolean; silent?: boolean }) => {
      if (!address) {
        setBalance(null);
        setIsLoading(false);
        return;
      }

      if (!options?.silent) {
        setIsLoading(true);
      }

      try {
        const summary = await fetchPointsSummary(address, {
          force: options?.force,
        });

        if (!summary.success) {
          throw new Error(summary.error || "Failed to load spin balance");
        }

        setBalance(summary.balance);
      } catch (error) {
        setToast({
          kind: "error",
          message: getErrorMessage(error) || "Failed to load spin balance.",
        });
      } finally {
        if (!options?.silent) {
          setIsLoading(false);
        }
      }
    },
    [address]
  );

  const loadHistory = useCallback(async () => {
    if (!address) {
      setHistory([]);
      return;
    }

    setHistoryLoading(true);
    try {
      const response = await fetchSpinHistory(address);
      if (!response.success) {
        throw new Error(response.error || "Failed to load spin history");
      }

      setHistory(response.history || []);
    } catch (error) {
      setToast({
        kind: "error",
        message: getErrorMessage(error) || "Failed to load spin history.",
      });
    } finally {
      setHistoryLoading(false);
    }
  }, [address]);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (!isConnected) {
      setBalance(null);
      setIsLoading(false);
      return;
    }

    void loadBalance();
  }, [isConnected, loadBalance]);

  useEffect(() => {
    if (!address) {
      return;
    }

    const unsubscribe = subscribeToDataInvalidation("points", () => {
      void loadBalance({ force: true, silent: true });
      if (historyOpen) {
        void loadHistory();
      }
    });

    return () => {
      unsubscribe();
    };
  }, [address, historyOpen, loadBalance, loadHistory]);

  useEffect(() => {
    if (!toast) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setToast(null);
    }, 4200);

    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (historyOpen) {
      void loadHistory();
    }
  }, [historyOpen, loadHistory]);

  const promptSwitchToBase = useCallback(async (successMessage: string) => {
    try {
      const switched = await switchToBase();

      if (switched) {
        setToast({
          kind: "success",
          message: successMessage,
        });
      }

      return switched;
    } catch (error) {
      setToast({
        kind: "error",
        message: getErrorMessage(error) || "Please switch your wallet to Base to continue.",
      });
      return false;
    }
  }, [switchToBase]);

  const sendSpinTransaction = useCallback(async () => {
    if (!walletClient || !publicClient || !SPIN_CONTRACT_ADDRESS) {
      throw new Error("Spin contract is not ready yet");
    }

    if (!isOnBase) {
      throw new Error("Switch your wallet to Base before spinning");
    }

    const txData = encodeFunctionData({
      abi: SPIN_TRIGGER_ABI,
      functionName: "spin",
    });
    const requestClient = walletClient as typeof walletClient & {
      account?: { address?: `0x${string}` };
      request?: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
    const requiresSponsoredSmartWallet =
      isPaymasterEnabled() && supportsBaseAccountFeatures;

    if (isPaymasterEnabled()) {
      try {
        const smartWalletAddress =
          requestClient.account?.address ?? (address as `0x${string}` | undefined);
        const request = requestClient.request;
        const capabilitiesResult =
          smartWalletAddress && request
            ? ((await request({
                method: "wallet_getCapabilities",
                params: [smartWalletAddress],
              })) as Record<
                string,
                {
                  paymasterService?: {
                    supported?: boolean;
                  };
                }
              > | null)
            : null;
        const chainCapabilities = capabilitiesResult
          ? Object.entries(capabilitiesResult).find(
              ([candidate]) => candidate.toLowerCase() === toHexChainId(BASE_CHAIN_ID).toLowerCase()
            )?.[1]
          : null;

        if (!chainCapabilities?.paymasterService?.supported) {
          throw new Error("wallet paymasterService capability is unavailable");
        }

        const sendCallsResult = await walletClient.sendCalls({
          calls: [
            {
              to: SPIN_CONTRACT_ADDRESS,
              data: txData,
              value: 0n,
              dataSuffix: DATA_SUFFIX,
            },
          ],
          capabilities: buildBasePaymasterCapabilities(),
        } as any);

        const callId = resolveSendCallsId(sendCallsResult);
        if (!callId) {
          throw new Error("wallet_sendCalls did not return an id");
        }

        const status = await walletClient.waitForCallsStatus({
          id: callId,
          throwOnFailure: true,
          timeout: 120_000,
        });
        const hash = status.receipts?.find((receipt) => isTxHash(receipt?.transactionHash))
          ?.transactionHash;

        if (!hash) {
          throw new Error("Sponsored spin finished without a transaction hash");
        }

        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") {
          throw new Error("Transaction reverted");
        }

        return hash;
      } catch (error) {
        if (isUserRejectedRequest(error)) {
          throw error;
        }

        if (requiresSponsoredSmartWallet) {
          throw new Error(
            "Smart wallet sponsorship is unavailable on this connection. Disconnect and reconnect using Base Account, then try the spin again."
          );
        }

        console.warn("Paymaster sendCalls failed for spin, falling back to direct sendTransaction.", error);
      }
    }

    const hash = await walletClient.sendTransaction({
      to: SPIN_CONTRACT_ADDRESS,
      data: txData,
      dataSuffix: DATA_SUFFIX,
      value: 0n,
    } as any);

    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
      throw new Error("Transaction reverted");
    }

    return hash;
  }, [address, isOnBase, publicClient, supportsBaseAccountFeatures, walletClient]);

  const handleSpin = useCallback(async () => {
    if (!address || !balance) {
      setToast({ kind: "error", message: "Connect your wallet first." });
      return;
    }

    if (balance.spinTickets <= 0) {
      setToast({ kind: "error", message: "You don't have any ticket to spin right now." });
      return;
    }

    if (isSwitchingToBase) {
      return;
    }

    if (!isOnBase) {
      await promptSwitchToBase("Wallet switched to Base. Tap spin again to continue.");
      return;
    }

    // Pre-send guard: re-confirm a ticket exists on the server before sending an
    // on-chain spin. This stops gas-wasting spins from a stale ticket count or a
    // page manipulated by a browser extension (the backend rejects them anyway,
    // but this avoids the wasted gas). Fail-open on any network error so a
    // transient API hiccup never blocks a legitimate spin.
    try {
      const fresh = await fetchPointsSummary(address, { force: true });
      if (fresh.success && fresh.balance) {
        setBalance(fresh.balance);
        if ((fresh.balance.spinTickets ?? 0) <= 0) {
          setToast({
            kind: "error",
            message: "You don't have any ticket to spin right now.",
          });
          return;
        }
      }
    } catch {
      // Ignore — proceed; the backend still enforces the ticket on /spin.
    }

    setFlowStage("wallet");

    try {
      const hash = await sendSpinTransaction();
      setFlowStage("verifying");

      const result = await performSpin({
        address,
        txHash: hash,
      });

      if (!result.success) {
        throw new Error(result.error || "Spin verification failed");
      }

      clearPointsSummaryCache(address);
      setBalance(result);
      setLatestReward(result.reward);
      setWheelRotation((currentRotation) =>
        getSpinTargetRotation(currentRotation, result.reward.key)
      );
      setFlowStage("spinning");
      emitDataInvalidation(["leaderboard", "points"], "spin");

      window.setTimeout(() => {
        setFlowStage("idle");
        setToast({
          kind: "success",
          message: getRewardToastMessage(result.reward),
        });

        if (historyOpen) {
          void loadHistory();
        }
      }, SPIN_WHEEL_DURATION_MS);
    } catch (error) {
      console.error(error);
      setFlowStage("idle");
      // Reconcile the on-screen ticket count with the server after any failure so
      // it can never look "stuck" (which is what made users think spins were free).
      void loadBalance({ force: true, silent: true });
      setToast({
        kind: "error",
        message: getErrorMessage(error) || "Spin transaction failed. Try again.",
      });
    }
  }, [
    address,
    balance,
    historyOpen,
    isOnBase,
    isSwitchingToBase,
    loadBalance,
    loadHistory,
    promptSwitchToBase,
    sendSpinTransaction,
  ]);

  if (!isMounted) {
    return null;
  }

  const messageTone = hasTicket
    ? "border-[#C9D6FF] bg-[#E8EEFF]/70 text-[#161513] dark:border-[#4F7BFF]/35 dark:bg-[#4F7BFF]/10 dark:text-[#F4EFE6]"
    : "border-[#DDD5C7] bg-[#EFE9DC]/70 text-[#57524A] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]";

  const actionButtonClass =
    "flex w-full items-center justify-center rounded-[16px] border px-5 py-3.5 text-base font-bold tracking-tight transition duration-150";
  const showInlineReward = latestReward && flowStage === "idle";

  const renderActionButton = () =>
    hasTicket ? (
      <button
        type="button"
        onClick={() => void handleSpin()}
        disabled={spinDisabled}
        className={`${actionButtonClass} border-transparent bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] hover:-translate-y-0.5 hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]`}
      >
        {flowStage === "wallet"
          ? "Confirm Spin in Wallet..."
          : flowStage === "verifying"
            ? "Verifying Spin Onchain..."
            : flowStage === "spinning"
              ? "Wheel Spinning..."
              : "Spin"}
      </button>
    ) : (
      <Link
        href="/profile"
        className={`${actionButtonClass} border-[#DDD5C7] bg-[#FCFBF8] text-[#1B4BFF] shadow-[0_2px_0_#DDD5C7] hover:-translate-y-0.5 hover:border-[#1B4BFF] dark:border-[#433E35] dark:bg-[#23201B] dark:text-[#7FA2FF] dark:shadow-none`}
      >
        Get ticket by check in
      </Link>
    );

  return (
    <>
      <div
        className="theme-page bg-[#F4EFE6] px-3 py-4 pb-24 sm:px-6 sm:py-8 sm:pb-28 dark:bg-[#12110F]"
        style={{ minHeight: "calc(100dvh - 4rem)" }}
      >
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 sm:gap-5">
          {toast ? (
            <div
              className={`rounded-[16px] border px-4 py-3 text-sm font-medium ${
                toast.kind === "success"
                  ? "border-[#B6E2CA] bg-[#DFF2E8] text-[#157347] dark:border-[#157347]/40 dark:bg-[#157347]/20 dark:text-[#4ADE80]"
                  : "border-[#F5C2C7] bg-[#FFF5F5] text-[#B42318] dark:border-[#5C2329] dark:bg-[#2A1517] dark:text-[#F87171]"
              }`}
            >
              {toast.message}
            </div>
          ) : null}

          {isConnected && !isOnBase ? (
            <section className="rounded-[20px] border border-[#C9D6FF] bg-[#E8EEFF] px-4 py-3.5 dark:border-[#4F7BFF]/35 dark:bg-[#172554]/50">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#1B4BFF] dark:text-[#7FA2FF]">
                    Base Network Required
                  </p>
                  <p className="mt-1 text-sm leading-6 text-[#102A7A] dark:text-[#E8EEFF]">
                    Spinning only works on Base. Switch your wallet to Base before using the wheel on this page.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void promptSwitchToBase("Wallet switched to Base. You can continue now.")
                  }
                  disabled={isSwitchingToBase}
                  className="inline-flex shrink-0 items-center justify-center rounded-[12px] bg-[#1B4BFF] px-4 py-2.5 text-sm font-bold text-white shadow-[0_2px_0_#102A7A] transition hover:bg-[#153ED9] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#4F7BFF] dark:hover:bg-[#648BFF]"
                >
                  {isSwitchingToBase ? "Switching..." : "Switch to Base"}
                </button>
              </div>
            </section>
          ) : null}

          <section className="spin-page-panel overflow-hidden rounded-[24px] border border-[#DDD5C7] bg-[#FCFBF8] px-4 py-4 shadow-[0_2px_0_#DDD5C7,0_10px_28px_rgba(22,21,19,0.04)] sm:px-6 sm:py-6 dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#1B4BFF] dark:text-[#7FA2FF]">
                  Daily Ticket Flow
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  aria-label="Open spin history"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#DDD5C7] bg-[#EFE9DC] text-[#161513] transition hover:border-[#1B4BFF] hover:text-[#1B4BFF] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#F4EFE6] dark:hover:border-[#4F7BFF] dark:hover:text-[#7FA2FF]"
                >
                  <HistoryIcon className="h-4 w-4" />
                </button>

                <div className="spin-ticket-pill rounded-full border border-[#102A7A] bg-[#102A7A] px-4 py-2 text-right dark:border-[#4F7BFF]/40 dark:bg-[#172554]">
                  <p className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#BFD1FF]">
                    Tickets
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-bold tracking-tight tabular-nums text-white">
                    {isLoading ? "Loading..." : formatTicketLabel(ticketCount)}
                  </p>
                </div>
              </div>
            </div>

            <div className={`spin-message-panel mt-5 rounded-[20px] border px-4 py-4 sm:px-5 sm:py-5 ${messageTone}`}>
              <h1 className="font-editorial text-[2rem] font-medium leading-tight tracking-[-0.02em] text-[#161513] sm:text-[2.5rem] dark:text-[#F4EFE6]">
                Spin the reward wheel
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#57524A] sm:text-base dark:text-[#BFB8AC]">
                {getTicketMessage(isConnected, ticketCount)}
              </p>

              {!SPIN_CONTRACT_ADDRESS && isConnected ? (
                <div className="mt-4 rounded-[14px] border border-[#DDD5C7] bg-[#EFE9DC] px-4 py-3 text-sm text-[#57524A] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#BFB8AC]">
                  Spin contract address is not configured yet. Add it to the env to enable spins.
                </div>
              ) : null}

              {!isConnected ? (
                <div className="mt-5 rounded-[18px] border border-dashed border-[#C5BBAE] bg-[#FCFBF8] px-4 py-5 text-center dark:border-[#433E35] dark:bg-[#1A1815]">
                  <p className="text-sm font-medium text-[#57524A] dark:text-[#BFB8AC]">
                    Connect your wallet to see your tickets and start spinning.
                  </p>
                  <div className="mt-4 flex justify-center">
                    <WalletConnectButton
                      showDisconnect
                      className="border-transparent bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] hover:bg-[#153ED9] hover:text-white"
                      description="Connect your wallet to view tickets and spin."
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          <section className="spin-page-panel rounded-[24px] border border-[#DDD5C7] bg-[#FCFBF8] px-4 py-6 shadow-[0_2px_0_#DDD5C7,0_10px_28px_rgba(22,21,19,0.04)] sm:px-6 sm:py-8 dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
            <div className="mx-auto max-w-[480px]">
              <SpinWheel
                rotation={wheelRotation}
                activeRewardKey={latestReward?.key || null}
                isSpinning={flowStage === "spinning"}
              />

              {showInlineReward ? (
                <div className="mx-auto mt-6 max-w-sm rounded-[20px] border border-[#B6E2CA] bg-[#DFF2E8] px-4 py-4 text-center dark:border-[#157347]/40 dark:bg-[#157347]/20">
                  <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#157347] dark:text-[#4ADE80]">
                    Reward confirmed
                  </p>
                  <p className="font-editorial mt-1.5 text-2xl font-medium tracking-[-0.02em] text-[#161513] dark:text-[#F4EFE6]">
                    {getInlineRewardTitle(latestReward)}
                  </p>
                  <p className="mt-1 text-sm font-medium leading-5 text-[#157347] dark:text-[#86EFAC]">
                    {getInlineRewardDescription(latestReward)}
                  </p>
                </div>
              ) : null}

              <div className="mx-auto mt-6 max-w-sm">
                {renderActionButton()}
              </div>

              {flowStage === "wallet" || flowStage === "verifying" || flowStage === "spinning" ? (
                <p className="mt-4 text-center text-sm font-semibold text-[#1B4BFF] dark:text-[#7FA2FF]">
                  {flowStage === "wallet"
                    ? "Confirm spin in wallet."
                    : flowStage === "verifying"
                      ? "Verifying spin transaction onchain."
                      : "Wheel is spinning."}
                </p>
              ) : null}
            </div>
          </section>
        </div>
      </div>

      <SpinHistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        history={history}
        isLoading={historyLoading}
      />
    </>
  );
}
