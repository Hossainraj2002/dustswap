import { NextRequest, NextResponse } from "next/server";
import { STUDIO_THEMES } from "@/lib/studio/config";
import { getMiniAppBySlug } from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

function escXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getMonogram(name: string): string {
  const words = name
    .trim()
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "OA";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const cleanSlug = (slug || "").trim().toLowerCase();
  const app = cleanSlug ? await getMiniAppBySlug(cleanSlug).catch(() => null) : null;

  const palette = STUDIO_THEMES[app?.theme || "cobalt"] || STUDIO_THEMES.cobalt;
  const accent = /^#[0-9a-fA-F]{6}$/.test(app?.accentColor || "")
    ? app!.accentColor
    : palette.accent;
  const name = app?.appName || cleanSlug || "Onchain App";
  const mono = escXml(getMonogram(name));
  const label = escXml(name.slice(0, 18).toUpperCase());

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect width="1024" height="1024" fill="${palette.bg}"/>
  <rect x="96" y="96" width="832" height="832" rx="168" fill="${palette.card}" stroke="${palette.border}" stroke-width="6"/>
  <rect x="212" y="192" width="600" height="500" rx="112" fill="${accent}"/>
  <rect x="232" y="212" width="560" height="460" rx="94" fill="none" stroke="#FFFFFF" stroke-opacity="0.24" stroke-width="4"/>
  <text x="512" y="472" text-anchor="middle" dominant-baseline="middle" font-family="Georgia, serif" font-size="272" font-weight="700" fill="#FCFBF8">${mono}</text>
  <text x="512" y="792" text-anchor="middle" dominant-baseline="middle" font-family="ui-monospace, Menlo, monospace" font-size="44" font-weight="700" fill="${palette.ink}">${label}</text>
  <circle cx="512" cy="856" r="10" fill="${accent}"/>
</svg>`;

  return new NextResponse(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
