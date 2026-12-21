"use client";

import { useEffect, useState } from "react";

interface ShieldRadarGaugeProps {
  score: number;
  grade: "A+" | "A" | "B" | "C" | "D" | "F";
  scanning: boolean;
  idle?: boolean;
  error?: boolean;
  beforeGrade?: string | null;
}

function getGradePalette(grade: string) {
  if (grade === "A+" || grade === "A") {
    return { stroke: "var(--ds-success-text)", badgeBg: "var(--ds-success-bg)", badgeText: "var(--ds-success-text)" };
  }
  if (grade === "B") {
    return { stroke: "var(--ds-accent)", badgeBg: "var(--ds-bg-soft)", badgeText: "var(--ds-accent)" };
  }
  if (grade === "C") {
    return { stroke: "var(--ds-warning-text)", badgeBg: "var(--ds-warning-bg)", badgeText: "var(--ds-warning-text)" };
  }
  return { stroke: "var(--ds-danger-text)", badgeBg: "var(--ds-danger-bg)", badgeText: "var(--ds-danger-text)" };
}

export function ShieldRadarGauge({ score, grade, scanning, idle = false, error = false, beforeGrade }: ShieldRadarGaugeProps) {
  const [displayScore, setDisplayScore] = useState(score);

  useEffect(() => {
    if (scanning || idle || error) return;
    let frameId = 0;
    const startVal = displayScore;
    const delta = score - startVal;
    if (delta === 0) return;
    const startTime = performance.now();
    const duration = 620;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayScore(Math.round(startVal + delta * eased));
      if (t < 1) frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [score, scanning, idle, error]);

  const palette = getGradePalette(grade);
  const clamped = idle || error ? 0 : Math.max(0, Math.min(100, scanning ? 22 : score));
  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const crestStroke = scanning
    ? "var(--ds-accent)"
    : error
      ? "var(--ds-danger-text)"
      : idle
        ? "var(--ds-border-strong)"
        : palette.stroke;

  return (
    <div className="relative flex flex-col items-center justify-center">
      <div className="relative h-[216px] w-[216px] sm:h-[232px] sm:w-[232px]">
        {/* Subtle breathing outer ring */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-2 rounded-full border border-[var(--ds-border-strong)] ${
            scanning ? "ds-shield-pulse" : "opacity-50"
          }`}
        />

        <svg viewBox="0 0 220 220" className="h-full w-full" aria-label={`Wallet Shield Score ${score} out of 100, Grade ${grade}`}>
          {/* Warm Paper dial base */}
          <circle cx="110" cy="110" r="102" fill="var(--ds-bg-app)" stroke="var(--ds-border-soft)" strokeWidth="1.5" />
          {/* Precision tick ring */}
          <circle cx="110" cy="110" r="94" fill="none" stroke="var(--ds-border-strong)" strokeWidth="1" strokeDasharray="2 7" opacity="0.7" />
          {/* Track */}
          <circle cx="110" cy="110" r={radius} fill="none" stroke="var(--ds-border-soft)" strokeWidth="10" />

          {/* Scanning Cobalt Sweep Arc */}
          {scanning ? (
            <g className="origin-center ds-shield-scan" style={{ transformOrigin: "110px 110px" }}>
              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                stroke="var(--ds-accent)"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={`${(circumference * 0.28).toFixed(1)} ${circumference.toFixed(1)}`}
              />
              <line x1="110" y1="110" x2="110" y2="26" stroke="var(--ds-accent)" strokeWidth="1.5" opacity="0.55" />
            </g>
          ) : (
            <circle
              cx="110"
              cy="110"
              r={radius}
              fill="none"
              stroke={palette.stroke}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference.toFixed(1)}
              strokeDashoffset={dashOffset.toFixed(1)}
              transform="rotate(-90 110 110)"
              style={{ transition: "stroke-dashoffset 820ms cubic-bezier(0.22, 1, 0.36, 1), stroke 350ms ease" }}
            />
          )}

          {/* Architectural Inner Shield Crest */}
          <path
            d="M 110 58 L 148 73 V 111 C 148 139 129 156 110 165 C 91 156 72 139 72 111 V 73 Z"
            fill="var(--ds-bg-elevated)"
            stroke={crestStroke}
            strokeWidth="2.2"
            style={{ transition: "stroke 350ms ease" }}
          />

          {scanning ? (
            <>
              <text
                x="110"
                y="112"
                textAnchor="middle"
                className="font-mono text-[12px] font-semibold uppercase tracking-widest"
                fill="var(--ds-accent)"
              >
                SCAN
              </text>
              <text
                x="110"
                y="130"
                textAnchor="middle"
                className="font-mono text-[10px]"
                fill="var(--ds-text-muted)"
              >
                MULTICALL
              </text>
            </>
          ) : error ? (
            <>
              <text
                x="110"
                y="112"
                textAnchor="middle"
                className="font-mono text-[12px] font-semibold uppercase tracking-widest"
                fill="var(--ds-danger-text)"
              >
                OFFLINE
              </text>
              <text
                x="110"
                y="131"
                textAnchor="middle"
                className="font-mono text-[9.5px] tracking-wider"
                fill="var(--ds-text-muted)"
              >
                TAP RESCAN
              </text>
            </>
          ) : idle ? (
            <>
              <text
                x="110"
                y="112"
                textAnchor="middle"
                className="font-mono text-[12px] font-semibold uppercase tracking-widest"
                fill="var(--ds-text-primary)"
              >
                READY
              </text>
              <text
                x="110"
                y="131"
                textAnchor="middle"
                className="font-mono text-[9.5px] tracking-wider"
                fill="var(--ds-text-muted)"
              >
                PASTE 0x
              </text>
            </>
          ) : (
            <>
              <text
                x="110"
                y="118"
                textAnchor="middle"
                style={{
                  fontFamily: "var(--font-editorial), Georgia, serif",
                  fontSize: "40px",
                  fontWeight: 600,
                }}
                fill={palette.stroke}
              >
                {grade}
              </text>
              <text
                x="110"
                y="140"
                textAnchor="middle"
                className="font-mono text-[11px] font-medium"
                fill="var(--ds-text-secondary)"
              >
                {displayScore} / 100
              </text>
            </>
          )}
        </svg>
      </div>

      {beforeGrade && beforeGrade !== grade && !scanning && !idle && !error ? (
        <div
          className="ds-badge-pop mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-semibold"
          style={{ backgroundColor: palette.badgeBg, color: palette.badgeText }}
        >
          <span>Upgraded {beforeGrade}</span>
          <span aria-hidden="true">→</span>
          <span>{grade}</span>
        </div>
      ) : (
        <div className="mt-2 font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
          {scanning
            ? "Auditing live allowances…"
            : error
              ? "RPC unavailable — retry scan"
              : idle
                ? "Connect or paste 0x to score"
                : "Live on-chain shield grade"}
        </div>
      )}
    </div>
  );
}
