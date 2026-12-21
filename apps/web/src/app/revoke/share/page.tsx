import type { Metadata } from "next";
import Link from "next/link";
import { BUILDER_CODE } from "@/lib/builderCode";

const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://app.dustswap.wtf").replace(/\/+$/, "");

type ShareSearchParams = {
  wallet?: string;
  address?: string;
  grade?: string;
  before?: string;
  score?: string;
  revoked?: string;
  active?: string;
  protectedUsd?: string;
  protected?: string;
  chain?: string;
  ref?: string;
};

const VALID_GRADES = new Set(["A+", "A", "B", "C", "D", "F"]);

function sanitizeShareParams(sp: ShareSearchParams) {
  const rawGrade = String(sp.grade || "A+").toUpperCase();
  const grade = VALID_GRADES.has(rawGrade) ? rawGrade : "A+";
  const rawBefore = String(sp.before || "").toUpperCase();
  const before = VALID_GRADES.has(rawBefore) ? rawBefore : "";
  const scoreNum = Number(sp.score ?? "98");
  const score = Number.isFinite(scoreNum) ? Math.max(0, Math.min(100, Math.round(scoreNum))) : 98;
  const revokedNum = Number.parseInt(String(sp.revoked || "0"), 10);
  const revoked = Number.isFinite(revokedNum) ? Math.max(0, Math.min(999, revokedNum)) : 0;
  const chain =
    String(sp.chain || "Base")
      .replace(/[^a-zA-Z0-9 .\-]/g, "")
      .trim()
      .slice(0, 24) || "Base";
  return { grade, before, score, revoked, chain };
}

function buildOgQuery(sp: ShareSearchParams) {
  const safe = sanitizeShareParams(sp);
  const qs = new URLSearchParams();
  if (sp.wallet || sp.address) qs.set("wallet", (sp.wallet || sp.address)!.slice(0, 42));
  qs.set("grade", safe.grade);
  if (safe.before) qs.set("before", safe.before);
  qs.set("score", String(safe.score));
  qs.set("revoked", String(safe.revoked));
  if (sp.active !== undefined && sp.active !== "") {
    const activeNum = Number.parseInt(String(sp.active), 10);
    if (Number.isFinite(activeNum)) qs.set("active", String(Math.max(0, Math.min(999, activeNum))));
  }
  if (sp.protectedUsd || sp.protected) qs.set("protectedUsd", (sp.protectedUsd || sp.protected)!.slice(0, 16));
  qs.set("chain", safe.chain);
  if (sp.ref) qs.set("ref", sp.ref.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20));
  qs.set("builder", BUILDER_CODE);
  return qs.toString();
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<ShareSearchParams>;
}): Promise<Metadata> {
  const sp = await searchParams;
  const { grade, score, chain, revoked } = sanitizeShareParams(sp);
  const qs = buildOgQuery(sp);
  const ogUrl = `${siteUrl}/api/og/revoke.png?${qs}`;

  const title =
    revoked > 0
      ? `Cleared ${revoked} Risky Approval${revoked === 1 ? "" : "s"} on ${chain} (Grade ${grade}) | DustSwap`
      : `Wallet Shield Grade ${grade} (${score}/100) on ${chain} | DustSwap`;
  const description =
    "Check your live ERC-20 & Permit2 exposure and revoke risky approvals in 1 tap with DustSwap Wallet Shield.";

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `${siteUrl}/revoke/share?${qs}`,
      images: [{ url: ogUrl, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogUrl],
    },
  };
}

export default async function RevokeSharePage({
  searchParams,
}: {
  searchParams: Promise<ShareSearchParams>;
}) {
  const sp = await searchParams;
  const qs = buildOgQuery(sp);
  const { grade, chain } = sanitizeShareParams(sp);
  const cleanRef = sp.ref ? sp.ref.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 20) : "";
  const refParam = cleanRef ? `?ref=${encodeURIComponent(cleanRef)}` : "";

  return (
    <div className="mx-auto flex w-full max-w-[820px] flex-col items-center px-4 py-10 sm:px-6">
      <div className="w-full overflow-hidden rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] shadow-[var(--ds-shadow-soft)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/api/og/revoke.png?${qs}`}
          alt={`DustSwap Wallet Shield Grade ${grade} on ${chain}`}
          className="aspect-[1200/630] w-full object-cover"
        />
      </div>

      <h1 className="editorial-heading mt-6 text-center text-[32px] font-semibold text-[var(--ds-text-primary)]">
        Audit your own wallet in 5 seconds.
      </h1>
      <p className="mt-2 max-w-[520px] text-center text-[14px] text-[var(--ds-text-secondary)]">
        Scan live ERC-20 and Permit2 allowances across Base, Arc, Optimism, Arbitrum, BSC, Ethereum, and Robinhood — and revoke risky spenders in a single batch.
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          href={`/revoke${refParam}`}
          className="inline-flex min-h-[48px] items-center justify-center rounded-[14px] bg-[var(--ds-accent)] px-6 py-2.5 text-[14px] font-semibold text-white shadow-[0_2px_0_var(--ds-indigo-deep)] transition-transform hover:-translate-y-[1px]"
        >
          Check My Wallet Shield Grade →
        </Link>
        <Link
          href={`/dustsweep${refParam}`}
          className="inline-flex min-h-[48px] items-center justify-center rounded-[14px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] px-5 py-2.5 text-[14px] font-semibold text-[var(--ds-text-primary)]"
        >
          Sweep Dust Tokens
        </Link>
      </div>
    </div>
  );
}
