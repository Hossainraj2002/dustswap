"use client";

import Image from "next/image";
import {
  type SpinRewardKey,
  SPIN_SEGMENT_ANGLE,
  SPIN_WHEEL_SEGMENTS,
} from "@/lib/spin";
import { useTheme } from "@/components/theme/ThemeProvider";

type SpinWheelProps = {
  rotation: number;
  activeRewardKey?: SpinRewardKey | null;
  isSpinning?: boolean;
};

const DARK_SEGMENT_FILLS = [
  "#3B6BFF",
  "#23201B",
  "#172554",
  "#143726",
  "#2A2620",
  "#1E3A8A",
  "#1A1815",
] as const;

const DARK_REWARD_ACCENTS = [
  "#FCFBF8",
  "#F4EFE6",
  "#E8EEFF",
  "#4ADE80",
  "#F4EFE6",
  "#DCE5FF",
  "#BFB8AC",
] as const;

const VIEWBOX = 400;
const CENTER = VIEWBOX / 2;
const WEDGE_RADIUS = 200;
const RIM_RADIUS = 191;
const RIM_WIDTH = 15;
const RIM_INNER_EDGE = RIM_RADIUS - RIM_WIDTH / 2;
const SEPARATOR_INNER = 50;
const LABEL_RADIUS = 134;
const HUB_RING_RADIUS = 54;
const STUD_SIZE = 4.5;

function polarPoint(radius: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: Number((CENTER + radius * Math.cos(rad)).toFixed(2)),
    y: Number((CENTER + radius * Math.sin(rad)).toFixed(2)),
  };
}

function wedgePath(startAngle: number, endAngle: number, radius = WEDGE_RADIUS) {
  const start = polarPoint(radius, startAngle);
  const end = polarPoint(radius, endAngle);
  return `M ${CENTER} ${CENTER} L ${start.x} ${start.y} A ${radius} ${radius} 0 0 1 ${end.x} ${end.y} Z`;
}

export function SpinWheel({
  rotation,
  activeRewardKey,
  isSpinning = false,
}: SpinWheelProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const activeIndex = SPIN_WHEEL_SEGMENTS.findIndex(
    (segment) => segment.key === activeRewardKey
  );

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[420px]">
      <div className="pointer-events-none absolute inset-x-0 top-[1.5%] z-30 flex justify-center">
        <div className="relative">
          <svg
            width="44"
            height="38"
            viewBox="0 0 44 38"
            className="relative drop-shadow-[0_6px_14px_rgba(22,21,19,0.22)]"
            aria-hidden="true"
          >
            <path
              d="M6 5 L38 5 L25 29.5 Q22 34.5 19 29.5 Z"
              fill={isDark ? "#F4EFE6" : "#161513"}
              stroke={isDark ? "#12110F" : "#FCFBF8"}
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      <div className="spin-wheel-shell absolute inset-[3%] rounded-full border border-[#DDD5C7] bg-[#EFE9DC] p-3 shadow-[0_3px_0_#DDD5C7,0_20px_48px_rgba(22,21,19,0.08)] dark:border-[#2E2A24] dark:bg-[#23201B] dark:shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
        <div className="spin-wheel-face relative h-full w-full overflow-hidden rounded-full border border-[#C5BBAE] dark:border-[#433E35]">
          <svg
            viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
            className="absolute inset-0 h-full w-full"
            style={{
              transform: `rotate(${rotation}deg)`,
              transformOrigin: "50% 50%",
              willChange: "transform",
              transition: isSpinning
                ? "transform 4600ms cubic-bezier(0.16, 1, 0.3, 1)"
                : "transform 700ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            <defs>
              <filter id="spinActiveGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow
                  dx="0"
                  dy="0"
                  stdDeviation="6"
                  floodColor={isDark ? "#4F7BFF" : "#1B4BFF"}
                  floodOpacity="0.55"
                />
              </filter>
            </defs>

            {SPIN_WHEEL_SEGMENTS.map((segment, index) => {
              const startAngle = index * SPIN_SEGMENT_ANGLE;
              const endAngle = startAngle + SPIN_SEGMENT_ANGLE;

              return (
                <path
                  key={segment.key}
                  d={wedgePath(startAngle, endAngle)}
                  fill={isDark ? DARK_SEGMENT_FILLS[index] : segment.fill}
                />
              );
            })}

            {SPIN_WHEEL_SEGMENTS.map((segment, index) => {
              const angle = index * SPIN_SEGMENT_ANGLE;
              const inner = polarPoint(SEPARATOR_INNER, angle);
              const outer = polarPoint(RIM_INNER_EDGE, angle);

              return (
                <line
                  key={segment.key}
                  x1={inner.x}
                  y1={inner.y}
                  x2={outer.x}
                  y2={outer.y}
                  stroke={isDark ? "rgba(18,17,15,0.65)" : "#DDD5C7"}
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              );
            })}

            <circle
              cx={CENTER}
              cy={CENTER}
              r={HUB_RING_RADIUS}
              fill="none"
              stroke={isDark ? "#433E35" : "#DDD5C7"}
              strokeWidth="1.5"
            />

            {activeIndex >= 0 && (
              <path
                d={wedgePath(
                  activeIndex * SPIN_SEGMENT_ANGLE,
                  (activeIndex + 1) * SPIN_SEGMENT_ANGLE,
                  RIM_INNER_EDGE
                )}
                fill="rgba(27,75,255,0.12)"
                stroke={isDark ? "#648BFF" : "#1B4BFF"}
                strokeWidth="3"
                strokeLinejoin="round"
                filter="url(#spinActiveGlow)"
              />
            )}

            <circle
              cx={CENTER}
              cy={CENTER}
              r={RIM_RADIUS}
              fill="none"
              stroke={isDark ? "#1A1815" : "#FCFBF8"}
              strokeWidth={RIM_WIDTH}
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r={RIM_INNER_EDGE}
              fill="none"
              stroke={isDark ? "#433E35" : "#DDD5C7"}
              strokeWidth="2"
            />

            {SPIN_WHEEL_SEGMENTS.map((segment, index) => {
              const stud = polarPoint(RIM_RADIUS, index * SPIN_SEGMENT_ANGLE);

              return (
                <circle
                  key={segment.key}
                  cx={stud.x}
                  cy={stud.y}
                  r={STUD_SIZE}
                  fill={isDark ? "#4F7BFF" : "#1B4BFF"}
                  stroke={isDark ? "#1A1815" : "#FCFBF8"}
                  strokeWidth="1.5"
                />
              );
            })}

            {SPIN_WHEEL_SEGMENTS.map((segment, index) => {
              const labelAngle =
                index * SPIN_SEGMENT_ANGLE + SPIN_SEGMENT_ANGLE / 2;
              const pos = polarPoint(LABEL_RADIUS, labelAngle);
              const active = activeIndex === index;

              return (
                <text
                  key={segment.key}
                  x={pos.x}
                  y={pos.y}
                  transform={`rotate(${labelAngle} ${pos.x} ${pos.y})`}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="spin-reward-text"
                  fill={isDark ? DARK_REWARD_ACCENTS[index] : segment.accent}
                  fontSize={active ? 24 : 22}
                  fontWeight="800"
                  letterSpacing="1.2"
                >
                  {segment.label}
                </text>
              );
            })}
          </svg>

          <div className="spin-wheel-gloss pointer-events-none absolute inset-0 rounded-full" />

          <div className="spin-center-white absolute left-1/2 top-1/2 z-20 h-[23%] w-[23%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#DDD5C7] bg-[#FCFBF8] shadow-[0_6px_18px_rgba(22,21,19,0.12)] dark:border-[#433E35] dark:bg-[#1A1815]">
            <div className="spin-center-white absolute inset-[8%] rounded-full border border-[#EFE9DC] bg-[#FCFBF8] dark:border-[#2E2A24] dark:bg-[#1A1815]" />
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-[56%] w-[56%] items-center justify-center overflow-hidden rounded-full bg-[#FCFBF8] shadow-[0_1px_4px_rgba(22,21,19,0.14)] ring-1 ring-[#DDD5C7] dark:bg-[#FCFBF8] dark:ring-[#433E35]">
                <Image
                  src="/logo.png"
                  alt="DustSwap"
                  width={44}
                  height={44}
                  className="h-full w-full object-cover"
                />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
