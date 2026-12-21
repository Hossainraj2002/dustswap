"use client";

import { useEffect, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { fetchPointsSummary } from "@/lib/points";
import { BUILDER_CODE } from "@/lib/builderCode";

export interface ShareXCardModalProps {
  open: boolean;
  onClose: () => void;
  eyebrow: string;
  heading: string;
  subline?: string;
  ogImagePath: string; // e.g. /api/og/revoke.png?...
  shareUrl: string; // full canonical URL with OG metadata
  defaultTweetText: string;
  downloadFilename: string;
}

function appendRefParam(urlStr: string, refCode: string | null): string {
  if (!refCode) return urlStr;
  try {
    const parsed = new URL(urlStr);
    if (!parsed.searchParams.get("ref")) {
      parsed.searchParams.set("ref", refCode);
    }
    return parsed.toString();
  } catch {
    return urlStr;
  }
}

function appendOgMetaParams(ogPath: string, refCode: string | null): string {
  let out = ogPath;
  if (!out.includes("builder=")) {
    out += `${out.includes("?") ? "&" : "?"}builder=${encodeURIComponent(BUILDER_CODE)}`;
  }
  if (refCode && !out.includes("ref=")) {
    out += `&ref=${encodeURIComponent(refCode)}`;
  }
  return out;
}

export function ShareXCardModal({
  open,
  onClose,
  eyebrow,
  heading,
  subline,
  ogImagePath,
  shareUrl,
  defaultTweetText,
  downloadFilename,
}: ShareXCardModalProps) {
  const { address } = useAccount();
  const [refCode, setRefCode] = useState<string | null>(null);
  const [tweetText, setTweetText] = useState(defaultTweetText);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setTweetText(defaultTweetText);
  }, [defaultTweetText, open]);

  useEffect(() => {
    if (!open || !address) return;
    let cancelled = false;
    void fetchPointsSummary(address)
      .then((res) => {
        const code = res?.referral?.code || res?.balance?.referralCode || null;
        if (!cancelled && typeof code === "string" && code.trim()) {
          setRefCode(code.trim().toUpperCase());
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, address]);

  useEffect(() => {
    if (!open) return;
    setImageLoaded(false);
    setImageError(false);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const baseOgSrc = appendOgMetaParams(ogImagePath, refCode);
  const finalOgSrc = retryTick > 0 ? `${baseOgSrc}${baseOgSrc.includes("?") ? "&" : "?"}t=${retryTick}` : baseOgSrc;
  const finalShareUrl = appendRefParam(shareUrl, refCode);
  const xIntentUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(tweetText)}&url=${encodeURIComponent(finalShareUrl)}`;

  useEffect(() => {
    if (!open) return;
    setImageError(false);
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setImageLoaded(true);
    }
  }, [open, finalOgSrc]);

  if (!open) return null;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(finalShareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback ignored.
    }
  };

  const handleDownloadPng = async () => {
    setDownloading(true);
    try {
      const resp = await fetch(finalOgSrc);
      if (!resp.ok) throw new Error("Failed to render card PNG");
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = downloadFilename.endsWith(".png") ? downloadFilename : `${downloadFilename}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch {
      window.open(finalOgSrc, "_blank", "noopener,noreferrer");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#12110F]/65 p-4 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ds-card-rise relative flex max-h-[92dvh] w-full max-w-[680px] flex-col overflow-hidden rounded-[26px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] shadow-[0_4px_0_var(--ds-border-soft),0_28px_64px_rgba(22,21,19,0.28)]">
        {/* Top Cobalt Rule */}
        <div className="h-1.5 w-full shrink-0 bg-gradient-to-r from-[#1B4BFF] to-[#4F7BFF]" />

        <div className="overflow-y-auto p-5 sm:p-6">
          {/* Header */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-soft)] px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--ds-accent)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--ds-accent)]" />
                {eyebrow}
              </div>
              <h2 className="editorial-heading mt-2 text-[26px] font-semibold leading-tight text-[var(--ds-text-primary)] sm:text-[30px]">
                {heading}
              </h2>
              {subline ? (
                <p className="mt-1 text-[13px] text-[var(--ds-text-secondary)]">{subline}</p>
              ) : null}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close share dialog"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] text-[var(--ds-text-secondary)] transition-colors hover:border-[var(--ds-border-strong)] hover:text-[var(--ds-text-primary)]"
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M5 5l10 10M15 5 5 15" />
              </svg>
            </button>
          </div>

          {/* Live Rendered 1200x630 OG PNG Preview */}
          <div className="mt-4 overflow-hidden rounded-[18px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] shadow-[0_2px_0_var(--ds-border-soft)]">
            <div className="relative aspect-[1200/630] w-full">
              {!imageLoaded && !imageError && (
                <div className="ds-shimmer-bar absolute inset-0 flex items-center justify-center bg-[var(--ds-bg-muted)]">
                  <span className="font-mono text-[12px] text-[var(--ds-text-muted)]">
                    Rendering 1200×630 editorial card…
                  </span>
                </div>
              )}
              {imageError ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--ds-bg-muted)] p-4 text-center">
                  <span className="text-[13px] font-medium text-[var(--ds-text-secondary)]">
                    Card preview is warming up — your X link still embeds the live OG image.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setImageError(false);
                      setImageLoaded(false);
                      setRetryTick((n) => n + 1);
                    }}
                    className="rounded-full border border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] px-3.5 py-1 text-[12px] font-semibold text-[var(--ds-text-primary)]"
                  >
                    Retry Preview
                  </button>
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  ref={imgRef}
                  src={finalOgSrc}
                  alt="Shareable X OpenGraph card preview"
                  onLoad={() => setImageLoaded(true)}
                  onError={() => setImageError(true)}
                  className={`h-full w-full object-cover transition-opacity duration-300 ${
                    imageLoaded ? "opacity-100" : "opacity-0"
                  }`}
                />
              )}
            </div>
          </div>

          {/* Editable Post Copy */}
          <div className="mt-4">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
              <label
                htmlFor="share-x-copy"
                className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--ds-text-muted)]"
              >
                Post caption for X
              </label>
              <span className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                {refCode ? `Referral attached: ${refCode}` : `Base Builder · ${BUILDER_CODE}`}
              </span>
            </div>
            <textarea
              id="share-x-copy"
              rows={3}
              value={tweetText}
              onChange={(e) => setTweetText(e.target.value)}
              className="w-full resize-none rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
            />
          </div>

          {/* Action Row */}
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <a
              href={xIntentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] border border-[#161513] bg-[#161513] px-4 py-2.5 text-[13px] font-semibold text-[#FCFBF8] shadow-[0_2px_0_#000000] transition-transform hover:-translate-y-[1px] active:translate-y-0 dark:border-[#F4EFE6] dark:bg-[#F4EFE6] dark:text-[#12110F]"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
              <span>Share on X</span>
            </a>

            <button
              type="button"
              onClick={() => void handleDownloadPng()}
              disabled={downloading}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] border border-[var(--ds-accent)] bg-[var(--ds-accent)] px-4 py-2.5 text-[13px] font-semibold text-white shadow-[0_2px_0_var(--ds-indigo-deep)] transition-transform hover:-translate-y-[1px] active:translate-y-0 disabled:opacity-60"
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 15.5h12" />
              </svg>
              <span>{downloading ? "Saving…" : "Download PNG"}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-muted)] px-4 py-2.5 text-[13px] font-semibold text-[var(--ds-text-primary)] shadow-[0_2px_0_var(--ds-border-soft)] transition-colors hover:border-[var(--ds-accent)]"
            >
              {copied ? (
                <>
                  <svg viewBox="0 0 20 20" className="h-4 w-4 text-[var(--ds-success-text)]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m4.5 10.5 3.5 3.5 7.5-8" />
                  </svg>
                  <span className="text-[var(--ds-success-text)]">Link Copied</span>
                </>
              ) : (
                <>
                  <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="7" y="7" width="9" height="9" rx="2" />
                    <path d="M5 13H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v1" />
                  </svg>
                  <span>Copy OG Link</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
