"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAccount } from "wagmi";
import { useEffect, useMemo, useState } from "react";
import { WalletConnectButton } from "@/components/wallet/WalletConnectButton";
import {
  normalizeReferralCode,
  storePendingReferralCode,
} from "@/lib/referrals";

type ReferralPageClientProps = {
  params: Promise<{
    code: string;
  }>;
};

type ApplyState = "idle" | "saved";

export function ReferralPageClient({ params }: ReferralPageClientProps) {
  const router = useRouter();
  const { address, isConnected } = useAccount();
  const [referralCode, setReferralCode] = useState("");
  const [state, setState] = useState<ApplyState>("idle");
  const [message, setMessage] = useState(
    "Connect your wallet to save this referral code."
  );

  useEffect(() => {
    let active = true;

    params.then((resolved) => {
      if (!active) {
        return;
      }

      const normalized = normalizeReferralCode(decodeURIComponent(resolved.code));
      setReferralCode(normalized);
      storePendingReferralCode(normalized);
    });

    return () => {
      active = false;
    };
  }, [params]);

  useEffect(() => {
    if (!isConnected || !address || !referralCode) {
      return;
    }

    setState("saved");
    setMessage(
      "Invite code saved. Complete your first onchain check-in or PP claim to activate it."
    );

    const redirectTimer = window.setTimeout(() => {
      router.replace("/profile");
    }, 1200);

    return () => {
      window.clearTimeout(redirectTimer);
    };
  }, [address, isConnected, referralCode, router]);

  const toneClasses = useMemo(() => {
    return state === "saved"
      ? "border-[#B6E2CA] bg-[#DFF2E8] text-[#157347] dark:border-[#157347]/40 dark:bg-[#157347]/20 dark:text-[#4ADE80]"
      : "border-[#C9D6FF] bg-[#E8EEFF] text-[#102A7A] dark:border-[#4F7BFF]/35 dark:bg-[#172554]/50 dark:text-[#E8EEFF]";
  }, [state]);

  return (
    <div
      className="theme-page bg-[#F4EFE6] px-3 py-6 pb-20 sm:px-6 sm:py-10 dark:bg-[#12110F]"
      style={{ minHeight: "calc(100dvh - 4rem)" }}
    >
      <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
        <section className="rounded-[24px] border border-[#DDD5C7] bg-[#FCFBF8] p-6 shadow-[0_2px_0_#DDD5C7,0_12px_30px_rgba(22,21,19,0.05)] dark:border-[#2E2A24] dark:bg-[#1A1815] dark:shadow-none">
          <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-[#1B4BFF] dark:text-[#7FA2FF]">
            REFERRAL UNLOCK
          </p>
          <h1 className="font-editorial mt-2 text-3xl font-medium tracking-[-0.02em] text-[#161513] dark:text-[#F4EFE6]">
            You&apos;ve been invited to join DustSwap
          </h1>
          <p className="mt-2 text-sm leading-6 text-[#57524A] dark:text-[#BFB8AC]">
            Connect your wallet to save this referral code.
          </p>
          <p className="mt-2 text-sm leading-6 text-[#57524A] dark:text-[#BFB8AC]">
            After your first onchain check-in or PP claim, this invite can activate
            and both you and the person who referred you can receive 500 PP.
          </p>

          <div className="mt-4 rounded-[18px] border border-[#DDD5C7] bg-[#F4EFE6] p-4 dark:border-[#2E2A24] dark:bg-[#23201B]">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7C756B] dark:text-[#8D8579]">
              INVITE CODE
            </p>
            <p className="mt-2 break-all font-mono text-lg font-bold tracking-[0.16em] text-[#1B4BFF] dark:text-[#7FA2FF]">
              {referralCode || "LOADING..."}
            </p>
          </div>

          <div className={`mt-4 rounded-[16px] border px-4 py-3 text-sm font-medium ${toneClasses}`}>
            {message}
          </div>

          <div className="mt-5 flex flex-col gap-3">
            {!isConnected ? (
              <div className="rounded-[18px] border border-[#DDD5C7] bg-[#F4EFE6] p-4 text-center dark:border-[#2E2A24] dark:bg-[#23201B]">
                <div className="flex justify-center">
                  <WalletConnectButton
                    showDisconnect
                    className="border-transparent bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] hover:bg-[#153ED9] hover:text-white"
                    description="Connect your wallet to save this referral code."
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-[18px] border border-[#DDD5C7] bg-[#F4EFE6] p-4 dark:border-[#2E2A24] dark:bg-[#23201B]">
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#7C756B] dark:text-[#8D8579]">
                  Connected Wallet
                </p>
                <p className="mt-2 break-all font-mono text-sm font-semibold text-[#161513] dark:text-[#F4EFE6]">{address}</p>
              </div>
            )}

            <Link
              href="/profile"
              className="rounded-[14px] border border-[#DDD5C7] bg-[#EFE9DC] px-4 py-3 text-center text-sm font-bold text-[#161513] transition hover:border-[#1B4BFF] hover:text-[#1B4BFF] dark:border-[#2E2A24] dark:bg-[#23201B] dark:text-[#F4EFE6]"
            >
              Open Profile
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
