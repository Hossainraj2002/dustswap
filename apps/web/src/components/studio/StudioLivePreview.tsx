"use client";

import { useEffect, useRef, useState } from "react";
import { BUILDER_CODE } from "@/lib/builderCode";
import {
  buildStudioDeploymentSummary,
  getNativeCurrencySymbol,
  parseSafeTokenSupply,
  sanitizeOnchainSvgText,
  STUDIO_THEMES,
  type StudioFormState,
  type StudioModuleType,
} from "@/lib/studio/config";

interface StudioLivePreviewProps {
  moduleType: StudioModuleType;
  form: StudioFormState;
  chainId: number;
  chainLabel: string;
  creatorAddress?: string;
}

export function StudioLivePreview({
  moduleType,
  form,
  chainId,
  chainLabel,
  creatorAddress,
}: StudioLivePreviewProps) {
  const palette = STUDIO_THEMES[form.theme];
  const nativeSym = getNativeCurrencySymbol(chainId);
  const isDark = form.theme === "obsidian";

  const [previewTab, setPreviewTab] = useState<"app" | "xcard">("app");
  const [debouncedOgUrl, setDebouncedOgUrl] = useState<string>("");
  const [cardLoaded, setCardLoaded] = useState(false);
  const [cardError, setCardError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const cardImgRef = useRef<HTMLImageElement | null>(null);

  // Debounce live X Share Card PNG URL so typing stays buttery smooth
  useEffect(() => {
    if (previewTab !== "xcard") return;
    const summary = buildStudioDeploymentSummary(moduleType, form, chainId);
    const qs = new URLSearchParams({
      module: moduleType,
      title: summary.title,
      subtitle: summary.subtitle,
      chain: chainLabel,
      address: "0x54c177426033d50686ba7d36b690d1a2d7e34625",
      creator: creatorAddress || "0xF113b1dBd848F44684f8543CcDf63C90f9535F57",
      s1l: summary.statLabel,
      s1v: summary.statValue,
      theme: form.theme,
      builder: BUILDER_CODE,
    });
    if (retryTick > 0) qs.set("t", String(retryTick));
    const nextUrl = `/api/og/studio.png?${qs.toString()}`;
    const timer = window.setTimeout(() => {
      if (nextUrl !== debouncedOgUrl) {
        setCardLoaded(false);
        setCardError(false);
        setDebouncedOgUrl(nextUrl);
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [previewTab, moduleType, form, chainId, chainLabel, creatorAddress, debouncedOgUrl, retryTick]);

  useEffect(() => {
    if (previewTab === "xcard" && cardImgRef.current?.complete && cardImgRef.current.naturalWidth > 0) {
      setCardLoaded(true);
      setCardError(false);
    }
  }, [previewTab, debouncedOgUrl]);

  return (
    <div
      className="relative overflow-hidden rounded-[22px] border shadow-[var(--ds-shadow-card)] transition-colors duration-300"
      style={{
        backgroundColor: palette.bg,
        borderColor: palette.border,
        color: palette.ink,
      }}
    >
      {/* Top theme accent bar */}
      <div className="h-1.5 w-full transition-colors duration-300" style={{ backgroundColor: palette.accent }} />

      {/* Preview Chrome Header with Live App <-> X Card Toggle */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
        style={{ borderColor: palette.border, backgroundColor: palette.card }}
      >
        <div className="inline-flex items-center rounded-full border p-0.5" style={{ borderColor: palette.border, backgroundColor: palette.bg }}>
          <button
            type="button"
            onClick={() => setPreviewTab("app")}
            className="min-h-0 min-w-0 rounded-full px-3 py-1 font-mono text-[11px] font-semibold transition-all"
            style={
              previewTab === "app"
                ? { backgroundColor: palette.accent, color: "#FCFBF8" }
                : { color: palette.muted }
            }
          >
            Live Mini-App
          </button>
          <button
            type="button"
            onClick={() => setPreviewTab("xcard")}
            className="min-h-0 min-w-0 rounded-full px-3 py-1 font-mono text-[11px] font-semibold transition-all"
            style={
              previewTab === "xcard"
                ? { backgroundColor: palette.accent, color: "#FCFBF8" }
                : { color: palette.muted }
            }
          >
            X Share Card
          </button>
        </div>

        <span
          className="rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase"
          style={{ backgroundColor: palette.soft, color: palette.accent }}
        >
          {chainLabel}
        </span>
      </div>

      {previewTab === "xcard" ? (
        <div className="p-4">
          <div
            className="relative aspect-[1200/630] w-full overflow-hidden rounded-[16px] border"
            style={{ borderColor: palette.border, backgroundColor: palette.card }}
          >
            {!cardLoaded && !cardError && (
              <div className="ds-shimmer-bar absolute inset-0 flex items-center justify-center">
                <span className="font-mono text-[11px]" style={{ color: palette.muted }}>
                  Rendering live 1200×630 X card…
                </span>
              </div>
            )}
            {cardError ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
                <span className="font-mono text-[11px]" style={{ color: palette.muted }}>
                  Live X card preview paused — click retry to render.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCardError(false);
                    setCardLoaded(false);
                    setRetryTick((n) => n + 1);
                  }}
                  className="rounded-full border px-3 py-1 font-mono text-[11px] font-semibold"
                  style={{ borderColor: palette.accent, color: palette.accent }}
                >
                  Retry Card Preview
                </button>
              </div>
            ) : (
              debouncedOgUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  ref={cardImgRef}
                  src={debouncedOgUrl}
                  alt="Live X Share Card preview"
                  onLoad={() => {
                    setCardLoaded(true);
                    setCardError(false);
                  }}
                  onError={() => {
                    setCardLoaded(false);
                    setCardError(true);
                  }}
                  className={`h-full w-full object-cover transition-opacity duration-300 ${
                    cardLoaded ? "opacity-100" : "opacity-0"
                  }`}
                />
              )
            )}
          </div>
          <p className="mt-2.5 text-center font-mono text-[11px]" style={{ color: palette.muted }}>
            Auto-generated 1200×630 PNG · Embeds natively when shared on X
          </p>
        </div>
      ) : (
        <div className="p-5">
          {moduleType === "guestbook" && (
            <div className="space-y-4">
              <div>
                <span
                  className="inline-block rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider"
                  style={{ backgroundColor: palette.soft, color: palette.accent }}
                >
                  Onchain Guestbook
                </span>
                <h3 className="editorial-heading mt-2 text-[26px] font-semibold leading-tight">
                  {form.gbTitle.trim() || "Onchain Guestbook"}
                </h3>
                <p className="mt-1 text-[13px]" style={{ color: palette.muted }}>
                  {form.gbGreeting.trim() || "Leave your permanent GM signature onchain."}
                </p>
              </div>

              <div
                className="rounded-[16px] border p-3.5"
                style={{ backgroundColor: palette.card, borderColor: palette.border }}
              >
                <div className="font-mono text-[11px]" style={{ color: palette.muted }}>
                  SAMPLE ENTRY #1
                </div>
                <div className="editorial-heading mt-1 text-[18px]">
                  &ldquo;GM builders! Signed forever on {chainLabel}.&rdquo;
                </div>
                <div className="mt-2 flex items-center justify-between font-mono text-[11px]" style={{ color: palette.muted }}>
                  <span>0xF113…5F57</span>
                  <span style={{ color: palette.accent }}>
                    {Number(form.gbSignFee || 0) > 0 ? `+${form.gbSignFee} ${nativeSym} fee` : "Free GM"}
                  </span>
                </div>
              </div>

              <div
                className="flex items-center justify-between rounded-[14px] px-4 py-3 text-[13px] font-semibold text-white"
                style={{ backgroundColor: palette.accent }}
              >
                <span>Sign Guestbook Onchain</span>
                <span className="font-mono text-[11px] opacity-90">
                  {Number(form.gbSignFee || 0) > 0 ? `${form.gbSignFee} ${nativeSym}` : "Gas Only"}
                </span>
              </div>
            </div>
          )}

          {moduleType === "tipjar" && (
            <div className="space-y-4">
              <div className="flex items-center gap-3.5">
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-[22px] font-semibold text-white"
                  style={{ backgroundColor: palette.accent, fontFamily: "var(--font-editorial), Georgia, serif" }}
                >
                  $
                </div>
                <div>
                  <h3 className="editorial-heading text-[24px] font-semibold leading-tight">
                    {form.tipCreatorName.trim() || "Personal Tip Jar"}
                  </h3>
                  <p className="text-[12px]" style={{ color: palette.muted }}>
                    {form.tipBio.trim() || "Non-custodial creator pay link."}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(chainId === 5042 ? ["1 USDC", "5 USDC", "20 USDC"] : [`0.001 ${nativeSym}`, `0.005 ${nativeSym}`, `0.02 ${nativeSym}`]).map(
                  (preset, idx) => (
                    <div
                      key={preset}
                      className="rounded-[12px] border py-2 text-center font-mono text-[12px] font-semibold"
                      style={{
                        backgroundColor: idx === 1 ? palette.soft : palette.card,
                        borderColor: idx === 1 ? palette.accent : palette.border,
                        color: idx === 1 ? palette.accent : palette.ink,
                      }}
                    >
                      {preset}
                    </div>
                  ),
                )}
              </div>

              <div
                className="rounded-[12px] border px-3.5 py-2.5 text-[12px]"
                style={{ backgroundColor: palette.card, borderColor: palette.border, color: palette.muted }}
              >
                &ldquo;Loved your Base guide — coffee on me!&rdquo;
              </div>

              <div
                className="rounded-[14px] py-3 text-center text-[13px] font-semibold text-white"
                style={{ backgroundColor: palette.accent }}
              >
                Send Native Tip Onchain
              </div>
            </div>
          )}

          {moduleType === "token" && (
            <div className="space-y-4">
              <div
                className="flex items-center justify-between rounded-[18px] border p-4"
                style={{ backgroundColor: palette.card, borderColor: palette.border }}
              >
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider" style={{ color: palette.muted }}>
                    OPENZEPPELIN ERC-20
                  </div>
                  <h3 className="editorial-heading mt-1 text-[26px] font-semibold leading-tight">
                    {form.tokenName.trim() || "Dust Studio Coin"}
                  </h3>
                  <div className="mt-1 font-mono text-[13px] font-semibold" style={{ color: palette.accent }}>
                    ${(form.tokenSymbol.trim() || "STUDIO").toUpperCase().slice(0, 12)}
                  </div>
                </div>
                {(() => {
                  const badgeSym = (form.tokenSymbol.trim() || "STUDIO").toUpperCase().slice(0, 6);
                  const badgeTextClass =
                    badgeSym.length >= 6 ? "text-[10px]" : badgeSym.length === 5 ? "text-[11px]" : "text-[13px]";
                  return (
                    <div
                      className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-2 px-1 text-center font-mono font-bold text-white ${badgeTextClass}`}
                      style={{ backgroundColor: palette.accent, borderColor: palette.soft }}
                    >
                      {badgeSym}
                    </div>
                  );
                })()}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-[14px] border p-3" style={{ backgroundColor: palette.card, borderColor: palette.border }}>
                  <div className="font-mono text-[10px]" style={{ color: palette.muted }}>INITIAL SUPPLY</div>
                  <div className="mt-0.5 truncate font-mono text-[14px] font-semibold">
                    {parseSafeTokenSupply(form.tokenSupply).toLocaleString("en-US")}
                  </div>
                </div>
                <div className="rounded-[14px] border p-3" style={{ backgroundColor: palette.card, borderColor: palette.border }}>
                  <div className="font-mono text-[10px]" style={{ color: palette.muted }}>DECIMALS</div>
                  <div className="mt-0.5 font-mono text-[14px] font-semibold">{form.tokenDecimals}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-full px-2.5 py-1 font-mono text-[11px]" style={{ backgroundColor: palette.soft, color: palette.accent }}>
                  0% Hidden Tax
                </span>
                <span className="rounded-full px-2.5 py-1 font-mono text-[11px]" style={{ backgroundColor: palette.card, border: `1px solid ${palette.border}` }}>
                  {form.tokenMintable ? "Owner Mintable (Lockable)" : "Fixed Supply"}
                </span>
                <span className="rounded-full px-2.5 py-1 font-mono text-[11px]" style={{ backgroundColor: palette.card, border: `1px solid ${palette.border}` }}>
                  {form.tokenBurnable ? "Burnable" : "Non-Burnable"}
                </span>
              </div>
            </div>
          )}

          {moduleType === "edition" && (
            <div className="space-y-4">
              {/* Exact Onchain SVG Preview matching DustEditionNFT._renderSvg */}
              <div className="mx-auto max-w-[270px] overflow-hidden rounded-[18px] border shadow-sm" style={{ borderColor: palette.border }}>
                <svg viewBox="0 0 600 600" className="h-auto w-full" aria-label="Live onchain SVG edition artwork preview">
                  <rect width="600" height="600" fill={palette.bg} />
                  <rect
                    x="28"
                    y="28"
                    width="544"
                    height="544"
                    rx="28"
                    fill="none"
                    stroke={palette.accent}
                    strokeWidth="2.5"
                    opacity="0.4"
                  />
                  <circle cx="300" cy="255" r="118" fill="none" stroke={palette.accent} strokeWidth="3.5" />
                  <circle cx="300" cy="255" r="82" fill={palette.accent} opacity="0.16" />
                  <circle cx="300" cy="255" r="44" fill={palette.accent} />
                  {(() => {
                    const cleanTitle = sanitizeOnchainSvgText(form.edName, 40) || "Genesis Studio Print";
                    const titleSize = cleanTitle.length > 28 ? "19px" : cleanTitle.length > 20 ? "24px" : "30px";
                    return (
                      <text
                        x="300"
                        y="438"
                        textAnchor="middle"
                        style={{ fontFamily: "var(--font-editorial), Georgia, serif", fontSize: titleSize, fontWeight: 600 }}
                        fill={palette.ink}
                      >
                        {cleanTitle}
                      </text>
                    );
                  })()}
                  <text x="300" y="482" textAnchor="middle" fontFamily="monospace" fontSize="18" fill={palette.accent}>
                    EDITION #1 / {Math.max(1, Number(form.edMaxSupply) || 500)}
                  </text>
                  <text x="300" y="534" textAnchor="middle" fontFamily="monospace" fontSize="13" fill={palette.ink} opacity="0.6">
                    DUSTSWAP ONCHAIN STUDIO
                  </text>
                </svg>
              </div>

              <div className="flex items-center justify-between text-[12px]">
                <span style={{ color: palette.muted }}>
                  Max {form.edMaxPerWallet || "5"} / wallet · 100% Onchain SVG
                </span>
                <span className="font-mono font-semibold" style={{ color: palette.accent }}>
                  {Number(form.edMintPrice || 0) > 0 ? `${form.edMintPrice} ${nativeSym}` : "FREE MINT"}
                </span>
              </div>
            </div>
          )}

          {moduleType === "poll" && (
            <div className="space-y-3.5">
              <div>
                <span
                  className="inline-block rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase"
                  style={{ backgroundColor: palette.soft, color: palette.accent }}
                >
                  1 Wallet = 1 Vote · {form.pollDurationDays}d Window
                </span>
                <h3 className="editorial-heading mt-2 text-[23px] font-semibold leading-tight">
                  {form.pollQuestion.trim() || "Onchain Community Poll"}
                </h3>
              </div>

              <div className="space-y-2">
                {form.pollOptions
                  .map((o) => o.trim())
                  .filter(Boolean)
                  .slice(0, 4)
                  .map((opt, idx) => {
                    const mockPct = idx === 0 ? 54 : idx === 1 ? 28 : idx === 2 ? 12 : 6;
                    return (
                      <div
                        key={`${opt}-${idx}`}
                        className="relative overflow-hidden rounded-[12px] border px-3.5 py-2.5"
                        style={{
                          backgroundColor: palette.card,
                          borderColor: idx === 0 ? palette.accent : palette.border,
                        }}
                      >
                        <div
                          className="pointer-events-none absolute inset-y-0 left-0 transition-all duration-500"
                          style={{
                            width: `${mockPct}%`,
                            backgroundColor: palette.accent,
                            opacity: isDark ? 0.22 : 0.14,
                          }}
                        />
                        <div className="relative flex items-center justify-between gap-2 text-[13px] font-medium">
                          <span className="truncate">{opt}</span>
                          <span className="font-mono text-[11px]" style={{ color: palette.accent }}>
                            {mockPct}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
