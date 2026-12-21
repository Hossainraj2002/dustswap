import { Hono } from "hono";
import fs from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";

const ogRoutes = new Hono();

const FONTS_DIR = path.resolve(__dirname, "../../assets/fonts");
const FONT_FILES = [
  "Newsreader-SemiBold.ttf",
  "Inter-Medium.ttf",
  "Inter-Bold.ttf",
  "JetBrainsMono-Medium.ttf",
]
  .map((file) => path.join(FONTS_DIR, file))
  .filter((filePath) => fs.existsSync(filePath));

function esc(value: unknown, maxLen = 80): string {
  // Strip illegal XML 1.0 control chars and unsupported emoji/non-BMP glyphs (prevents 500 XML crashes and □ tofu boxes).
  const sanitized = String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/[^\u0020-\u007E\u00A0-\u024F\u2010-\u2027\u2030-\u205E\u20AC]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
  return sanitized
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shortAddr(addr: string): string {
  const clean = addr.trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(clean)) {
    return `${clean.slice(0, 6)}...${clean.slice(-4)}`;
  }
  return clean.slice(0, 24);
}

// Small bounded in-memory LRU cache so viral X crawlers & modal previews don't re-parse TTFs synchronously.
const OG_PNG_CACHE = new Map<string, { png: Buffer; expiresAt: number }>();
const OG_PNG_CACHE_MAX = 128;
const OG_PNG_CACHE_TTL_MS = 10 * 60 * 1000;

function renderSvgToPngCached(cacheKey: string, svg: string): Buffer {
  const now = Date.now();
  const hit = OG_PNG_CACHE.get(cacheKey);
  if (hit && hit.expiresAt > now) {
    OG_PNG_CACHE.delete(cacheKey);
    OG_PNG_CACHE.set(cacheKey, hit);
    return hit.png;
  }

  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: 1200 },
    font: {
      fontFiles: FONT_FILES,
      loadSystemFonts: false,
      defaultFontFamily: "Inter",
    },
  });
  const png = Buffer.from(resvg.render().asPng());

  if (OG_PNG_CACHE.size >= OG_PNG_CACHE_MAX) {
    const oldestKey = OG_PNG_CACHE.keys().next().value;
    if (oldestKey) OG_PNG_CACHE.delete(oldestKey);
  }
  OG_PNG_CACHE.set(cacheKey, { png, expiresAt: now + OG_PNG_CACHE_TTL_MS });
  return png;
}

function visualWidthUnits(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (/[MW@#%&]/.test(ch)) width += 1.45;
    else if (/[A-Z0-9]/.test(ch)) width += 1.2;
    else if (/[ilI1.,:;|! ]/.test(ch)) width += 0.55;
    else width += 0.92;
  }
  return width;
}

const SERIF_FONT = "Newsreader 16pt 16pt, Newsreader, serif";
const DEFAULT_BUILDER_CODE =
  process.env.BASE_BUILDER_CODE ||
  process.env.NEXT_PUBLIC_BUILDER_CODE ||
  process.env.NEXT_PUBLIC_BASE_BUILDER_CODE ||
  "bc_tpolfjho";

function truncateWords(value: unknown, maxLen: number): string {
  const clean = String(value ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, Math.max(1, maxLen - 3));
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxLen * 0.45 ? cut.slice(0, lastSpace) : cut).trimEnd()}...`;
}

function wrapTwoLines(value: unknown, line1Max: number, line2Max: number): [string, string] {
  const clean = String(value ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= line1Max) return [clean, ""];
  const cut = clean.slice(0, line1Max);
  const splitIdx = cut.lastIndexOf(" ");
  const breakAt = splitIdx > line1Max * 0.45 ? splitIdx : line1Max;
  const line1 = clean.slice(0, breakAt).trim();
  const rest = clean.slice(breakAt).trim();
  return [line1, truncateWords(rest, line2Max)];
}

function formatUsdDisplay(raw: string | undefined): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "$0";
  if (trimmed.startsWith("$")) return trimmed.slice(0, 14);
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return "$0";
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${Math.round(num).toLocaleString("en-US")}`;
  return `$${num.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function gridPatternDefs(stroke: string): string {
  return `
    <defs>
      <pattern id="editorialGrid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="${stroke}" stroke-width="1" opacity="0.45"/>
      </pattern>
      <linearGradient id="cobaltBar" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#1B4BFF"/>
        <stop offset="100%" stop-color="#4F7BFF"/>
      </linearGradient>
      <clipPath id="cardClip">
        <rect x="40" y="40" width="1114" height="544" rx="28"/>
      </clipPath>
      <clipPath id="studioStat1Clip">
        <rect x="96" y="294" width="300" height="118" rx="14"/>
      </clipPath>
      <clipPath id="studioStat2Clip">
        <rect x="434" y="294" width="288" height="118" rx="14"/>
      </clipPath>
    </defs>
  `;
}

function normalizeGrade(raw: string | undefined, fallback = "A+"): string {
  const val = String(raw ?? "");
  if (!val) return fallback;
  // OpenNext/Cloudflare rewrites can decode %2B -> literal '+' which URL query parsers decode as ' ' ("A ")
  if (/^a\s*\+?$/i.test(val) && (val.includes("+") || val.includes(" "))) return "A+";
  if (val.trim().toUpperCase() === "APLUS") return "A+";
  const cleaned = val.trim().toUpperCase().slice(0, 3);
  return cleaned || fallback;
}

function gradeColors(grade: string): { accent: string; soft: string; badgeText: string } {
  const g = normalizeGrade(grade, "A+");
  if (g === "A+" || g === "A") return { accent: "#157347", soft: "#DFF2E8", badgeText: "#157347" };
  if (g === "B") return { accent: "#1B4BFF", soft: "#E8EEFF", badgeText: "#1B4BFF" };
  if (g === "C") return { accent: "#9A6700", soft: "#FBF3DC", badgeText: "#8A5A00" };
  return { accent: "#B42318", soft: "#FBE8E8", badgeText: "#B42318" };
}

function buildRevokeSvg(params: {
  grade: string;
  before: string;
  score: number;
  revoked: number;
  active: number | null;
  protectedUsd: string;
  chain: string;
  wallet: string;
  ref: string;
  builder: string;
}): string {
  const gc = gradeColors(params.grade);
  const clampedScore = Math.max(0, Math.min(100, Math.round(params.score)));
  const radius = 122;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clampedScore / 100);
  const headline =
    params.revoked > 0
      ? `${params.revoked} Risky Approval${params.revoked === 1 ? "" : "s"} Cleared.`
      : "Onchain Wallet Shield.";
  const subline =
    params.revoked > 0
      ? `Revoked in one atomic sweep on ${params.chain} via DustSwap.`
      : `Live ERC-20 & Permit2 exposure audit on ${params.chain}.`;

  const footerText = params.ref
    ? `REF ${esc(params.ref, 14)} · ${esc(params.builder, 16)}`
    : `BASE BUILDER · ${esc(params.builder, 16)}`;
  const footerFontSize = footerText.length > 30 ? 12 : 14;
  const isCleanAudit = params.revoked === 0;
  const hasActiveExposure = isCleanAudit && ((params.active !== null && params.active > 0) || clampedScore < 95);
  const kpi1Label = isCleanAudit ? (hasActiveExposure ? "ACTIVE APPROVALS" : "AUDIT STATUS") : "REVOKED";
  const kpi1Value = isCleanAudit
    ? params.active !== null && params.active > 0
      ? esc(String(params.active))
      : clampedScore >= 95
        ? "Clean"
        : "Audited"
    : esc(String(params.revoked));
  const kpi1Sub = isCleanAudit
    ? params.active !== null && params.active > 0
      ? "spenders live"
      : "multicall verified"
    : "spenders cleared";
  const kpi1Color = isCleanAudit && !hasActiveExposure ? "#157347" : "#161513";
  const kpi1FontSize = kpi1Value.length > 4 ? "34" : "46";
  const beforeLen = esc(params.before, 3).length;
  const arrowStartX = beforeLen > 1 ? 614 : 602;
  const afterX = beforeLen > 1 ? 654 : 644;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  ${gridPatternDefs("#DDD5C7")}
  <rect width="1200" height="630" fill="#F4EFE6"/>
  <rect width="1200" height="630" fill="url(#editorialGrid)"/>

  <!-- Main Editorial Card with tactile stone offset -->
  <rect x="46" y="46" width="1114" height="544" rx="28" fill="#DDD5C7"/>
  <rect x="40" y="40" width="1114" height="544" rx="28" fill="#FCFBF8" stroke="#C5BBAE" stroke-width="2"/>
  <g clip-path="url(#cardClip)">
    <rect x="40" y="40" width="1114" height="10" fill="url(#cobaltBar)"/>
  </g>

  <!-- Eyebrow + Chain Badge -->
  <rect x="86" y="88" width="248" height="36" rx="18" fill="#E8EEFF" stroke="#BFD0FF" stroke-width="1.5"/>
  <circle cx="108" cy="106" r="5" fill="#1B4BFF"/>
  <text x="122" y="111" font-family="JetBrains Mono" font-size="14" font-weight="500" fill="#1B4BFF">DUSTSWAP WALLET SHIELD</text>

  <rect x="348" y="88" width="176" height="36" rx="18" fill="#EFE9DC" stroke="#DDD5C7" stroke-width="1.5"/>
  <text x="436" y="111" text-anchor="middle" font-family="JetBrains Mono" font-size="13.5" font-weight="500" fill="#57524A">${esc(params.chain.toUpperCase(), 18)}</text>

  <!-- Headline -->
  <text x="86" y="198" font-family="${SERIF_FONT}" font-size="56" font-weight="600" fill="#161513">${esc(headline, 34)}</text>
  <text x="86" y="242" font-family="Inter" font-size="22" font-weight="500" fill="#57524A">${esc(subline, 66)}</text>

  <!-- 3 KPI Editorial Tiles -->
  <rect x="86" y="286" width="194" height="132" rx="18" fill="#F4EFE6" stroke="#DDD5C7" stroke-width="1.5"/>
  <text x="108" y="320" font-family="JetBrains Mono" font-size="13" fill="#7C756B">${kpi1Label}</text>
  <text x="108" y="376" font-family="${SERIF_FONT}" font-size="${kpi1FontSize}" font-weight="600" fill="${kpi1Color}">${kpi1Value}</text>
  <text x="108" y="402" font-family="Inter" font-size="14" fill="#57524A">${kpi1Sub}</text>

  <rect x="298" y="286" width="214" height="132" rx="18" fill="#F4EFE6" stroke="#DDD5C7" stroke-width="1.5"/>
  <text x="320" y="320" font-family="JetBrains Mono" font-size="13" fill="#7C756B">${isCleanAudit ? "USD AT RISK" : "EXPOSURE SECURED"}</text>
  <text x="320" y="376" font-family="${SERIF_FONT}" font-size="${params.protectedUsd.length > 8 ? "34" : "42"}" font-weight="600" fill="${isCleanAudit && params.protectedUsd !== "$0" ? "#9A6700" : "#157347"}">${esc(params.protectedUsd, 14)}</text>
  <text x="320" y="402" font-family="Inter" font-size="14" fill="#57524A">${isCleanAudit ? "live balance exposure" : "allowance risk reduced"}</text>

  <rect x="530" y="286" width="206" height="132" rx="18" fill="${gc.soft}" stroke="${gc.accent}" stroke-width="1.5" stroke-opacity="0.45"/>
  <text x="552" y="320" font-family="JetBrains Mono" font-size="13" fill="${gc.badgeText}">SHIELD GRADE</text>
  ${
    params.before && params.before !== params.grade
      ? `<text x="552" y="374" font-family="${SERIF_FONT}" font-size="36" font-weight="600" fill="${gc.badgeText}" opacity="0.62">${esc(params.before, 3)}</text>
         <path d="M ${arrowStartX} 362 H ${arrowStartX + 26} M ${arrowStartX + 18} 354 L ${arrowStartX + 27} 362 L ${arrowStartX + 18} 370" fill="none" stroke="${gc.accent}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
         <text x="${afterX}" y="374" font-family="${SERIF_FONT}" font-size="38" font-weight="600" fill="${gc.accent}">${esc(params.grade, 3)}</text>`
      : `<text x="552" y="374" font-family="${SERIF_FONT}" font-size="44" font-weight="600" fill="${gc.accent}">${esc(params.grade, 3)}</text>`
  }
  <text x="552" y="402" font-family="JetBrains Mono" font-size="14" fill="${gc.badgeText}">${clampedScore}/100 SCORE</text>

  <!-- Right Sculptural Shield Gauge -->
  <g transform="translate(946, 302)">
    <circle cx="0" cy="0" r="158" fill="#F4EFE6" stroke="#DDD5C7" stroke-width="2"/>
    <circle cx="0" cy="0" r="140" fill="none" stroke="#DDD5C7" stroke-width="1.5" stroke-dasharray="4 6"/>
    <circle cx="0" cy="0" r="${radius}" fill="none" stroke="#E5DEC9" stroke-width="16"/>
    <circle cx="0" cy="0" r="${radius}" fill="none" stroke="${gc.accent}" stroke-width="16"
      stroke-linecap="round"
      stroke-dasharray="${circumference.toFixed(1)}"
      stroke-dashoffset="${dashOffset.toFixed(1)}"
      transform="rotate(-90)"/>
    <!-- Inner Shield Emblem -->
    <path d="M 0 -64 L 52 -42 V 6 C 52 44 26 68 0 80 C -26 68 -52 44 -52 6 V -42 Z"
      fill="#FCFBF8" stroke="${gc.accent}" stroke-width="3"/>
    <text x="0" y="18" text-anchor="middle" font-family="${SERIF_FONT}" font-size="54" font-weight="600" fill="${gc.accent}">${esc(params.grade, 3)}</text>
    <text x="0" y="48" text-anchor="middle" font-family="JetBrains Mono" font-size="13" fill="#57524A">${clampedScore} PTS</text>
  </g>

  <!-- Footer Attribution Strip -->
  <line x1="86" y1="474" x2="1108" y2="474" stroke="#DDD5C7" stroke-width="1.5"/>
  <text x="86" y="518" font-family="JetBrains Mono" font-size="16" fill="#161513">${esc(shortAddr(params.wallet))}</text>
  <text x="86" y="544" font-family="Inter" font-size="14" fill="#7C756B">Check &amp; revoke your approvals in 1 tap at app.dustswap.wtf/revoke</text>

  <rect x="786" y="496" width="322" height="48" rx="24" fill="#161513"/>
  <text x="947" y="525" text-anchor="middle" font-family="JetBrains Mono" font-size="${footerFontSize}" fill="#F4EFE6">${footerText}</text>
</svg>`;
}

const STUDIO_THEMES: Record<string, { bg: string; card: string; border: string; ink: string; muted: string; accent: string; soft: string }> = {
  cobalt: { bg: "#F4EFE6", card: "#FCFBF8", border: "#DDD5C7", ink: "#161513", muted: "#57524A", accent: "#1B4BFF", soft: "#E8EEFF" },
  obsidian: { bg: "#12110F", card: "#1A1815", border: "#2E2A24", ink: "#F4EFE6", muted: "#BFB8AC", accent: "#4F7BFF", soft: "#1E2A4A" },
  forest: { bg: "#F4EFE6", card: "#FCFBF8", border: "#DDD5C7", ink: "#161513", muted: "#57524A", accent: "#157347", soft: "#DFF2E8" },
  terracotta: { bg: "#F4EFE6", card: "#FCFBF8", border: "#DDD5C7", ink: "#161513", muted: "#57524A", accent: "#C2410C", soft: "#FDECE4" },
};

const MODULE_LABELS: Record<string, string> = {
  guestbook: "ONCHAIN GUESTBOOK",
  tipjar: "PERSONAL TIP JAR",
  token: "ERC-20 TOKEN STUDIO",
  edition: "ONCHAIN SVG EDITION",
  poll: "ONCHAIN COMMUNITY POLL",
};

function studioArtwork(moduleType: string, accent: string, ink: string, card: string, soft: string, title: string, stat1Value: string): string {
  if (moduleType === "edition") {
    const artTitle = truncateWords(title, 22);
    const artTitleSize = visualWidthUnits(artTitle) > 19 ? 19 : 23;
    return `
      <rect x="794" y="110" width="310" height="310" rx="24" fill="${soft}" stroke="${accent}" stroke-width="2"/>
      <rect x="812" y="128" width="274" height="274" rx="18" fill="${card}" stroke="${accent}" stroke-width="1.5" stroke-opacity="0.45"/>
      <circle cx="949" cy="236" r="82" fill="none" stroke="${accent}" stroke-width="2" stroke-dasharray="5 5"/>
      <circle cx="949" cy="236" r="64" fill="none" stroke="${accent}" stroke-width="3"/>
      <circle cx="949" cy="236" r="42" fill="${accent}" opacity="0.18"/>
      <circle cx="949" cy="236" r="22" fill="${accent}"/>
      <text x="949" y="352" text-anchor="middle" font-family="${SERIF_FONT}" font-size="${artTitleSize}" font-weight="600" fill="${ink}">${esc(artTitle, 24)}</text>
      <text x="949" y="380" text-anchor="middle" font-family="JetBrains Mono" font-size="12" fill="${accent}">100% ONCHAIN SVG EDITION</text>
    `;
  }
  if (moduleType === "token") {
    const rawBadge = (stat1Value || "ERC20").trim();
    const badgeText = rawBadge.length > 10 ? rawBadge.slice(0, 10) : rawBadge;
    const badgeWidth = visualWidthUnits(badgeText);
    const badgeFontSize = badgeWidth > 10 ? 20 : badgeWidth > 7.5 ? 24 : badgeWidth > 5.2 ? 30 : 38;
    return `
      <circle cx="949" cy="265" r="146" fill="${soft}" stroke="${accent}" stroke-width="2"/>
      <circle cx="949" cy="265" r="120" fill="${card}" stroke="${accent}" stroke-width="2.5" stroke-dasharray="6 5"/>
      <circle cx="949" cy="265" r="88" fill="${accent}"/>
      <text x="949" y="274" text-anchor="middle" font-family="${SERIF_FONT}" font-size="${badgeFontSize}" font-weight="600" fill="#FCFBF8">${esc(badgeText, 10)}</text>
      <text x="949" y="304" text-anchor="middle" font-family="JetBrains Mono" font-size="12" fill="#E8EEFF">DEPLOYED LIVE</text>
    `;
  }
  if (moduleType === "poll") {
    return `
      <rect x="794" y="124" width="310" height="284" rx="22" fill="${soft}" stroke="${accent}" stroke-width="1.5"/>
      <text x="822" y="164" font-family="JetBrains Mono" font-size="13" fill="${accent}">LIVE ONCHAIN TALLY</text>
      <rect x="822" y="186" width="254" height="44" rx="12" fill="${card}" stroke="${accent}" stroke-width="1.5"/>
      <rect x="822" y="186" width="184" height="44" rx="12" fill="${accent}" opacity="0.22"/>
      <text x="838" y="213" font-family="Inter" font-size="15" font-weight="700" fill="${ink}">Option A · 68%</text>
      <rect x="822" y="246" width="254" height="44" rx="12" fill="${card}" stroke="${accent}" stroke-width="1.2" stroke-opacity="0.5"/>
      <rect x="822" y="246" width="88" height="44" rx="12" fill="${accent}" opacity="0.14"/>
      <text x="838" y="273" font-family="Inter" font-size="15" font-weight="500" fill="${ink}">Option B · 32%</text>
      <rect x="822" y="314" width="254" height="62" rx="14" fill="${accent}"/>
      <text x="949" y="351" text-anchor="middle" font-family="Inter" font-size="17" font-weight="700" fill="#FCFBF8">Cast Your Vote Onchain</text>
    `;
  }
  if (moduleType === "tipjar") {
    return `
      <rect x="794" y="116" width="310" height="298" rx="24" fill="${soft}" stroke="${accent}" stroke-width="2"/>
      <circle cx="949" cy="214" r="64" fill="${card}" stroke="${accent}" stroke-width="2.5"/>
      <circle cx="949" cy="214" r="42" fill="${accent}"/>
      <text x="949" y="228" text-anchor="middle" font-family="${SERIF_FONT}" font-size="40" font-weight="600" fill="#FCFBF8">$</text>
      <text x="949" y="320" text-anchor="middle" font-family="${SERIF_FONT}" font-size="25" font-weight="600" fill="${ink}">Non-Custodial Jar</text>
      <rect x="838" y="342" width="222" height="44" rx="22" fill="${accent}"/>
      <text x="949" y="369" text-anchor="middle" font-family="Inter" font-size="15" font-weight="700" fill="#FCFBF8">Send a Tip Onchain</text>
    `;
  }
  // guestbook default
  return `
    <rect x="808" y="128" width="290" height="104" rx="18" fill="${card}" stroke="${accent}" stroke-width="1.5" opacity="0.7"/>
    <rect x="794" y="152" width="308" height="252" rx="22" fill="${card}" stroke="${accent}" stroke-width="2"/>
    <rect x="818" y="178" width="132" height="28" rx="14" fill="${soft}"/>
    <text x="884" y="197" text-anchor="middle" font-family="JetBrains Mono" font-size="12" fill="${accent}">GM WALL LIVE</text>
    <text x="820" y="248" font-family="${SERIF_FONT}" font-size="27" font-weight="600" fill="${ink}">"GM onchain!"</text>
    <text x="820" y="278" font-family="Inter" font-size="15" fill="${accent}">Signed permanently onchain</text>
    <rect x="820" y="324" width="256" height="52" rx="16" fill="${accent}"/>
    <text x="948" y="356" text-anchor="middle" font-family="Inter" font-size="16" font-weight="700" fill="#FCFBF8">Sign Guestbook</text>
  `;
}

function buildStudioSvg(params: {
  moduleType: string;
  title: string;
  subtitle: string;
  chain: string;
  address: string;
  creator: string;
  stat1Label: string;
  stat1Value: string;
  stat2Label: string;
  stat2Value: string;
  theme: string;
  ref: string;
  builder: string;
}): string {
  const palette = STUDIO_THEMES[params.theme] || STUDIO_THEMES.cobalt;
  const label = MODULE_LABELS[params.moduleType] || "ONCHAIN STUDIO";
  const isDark = params.theme === "obsidian";
  const [subLine1, subLine2] = wrapTwoLines(
    params.subtitle || "Live interactive smart contract deployed via DustSwap Studio.",
    52,
    52,
  );

  const displayTitle = truncateWords(params.title, 34);
  const titleVisualWidth = visualWidthUnits(displayTitle);
  const titleFontSize = titleVisualWidth > 28 ? 40 : titleVisualWidth > 23 ? 45 : 52;

  const displayStat1 = truncateWords(params.stat1Value, 26);
  const stat1VisualWidth = visualWidthUnits(displayStat1);
  const stat1FontSize = stat1VisualWidth > 20 ? 22 : stat1VisualWidth > 15 ? 26 : stat1VisualWidth > 11.5 ? 30 : 38;

  const displayStat2 = truncateWords(params.stat2Value, 18);
  const stat2FontSize = visualWidthUnits(displayStat2) > 15 ? 21 : 26;

  const footerText = params.ref
    ? `REF ${esc(params.ref, 14)} · ${esc(params.builder, 16)}`
    : `DUSTSWAP STUDIO · ${esc(params.builder, 16)}`;
  const footerFontSize = footerText.length > 30 ? 12 : 14;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  ${gridPatternDefs(palette.border)}
  <rect width="1200" height="630" fill="${palette.bg}"/>
  <rect width="1200" height="630" fill="url(#editorialGrid)"/>

  <rect x="46" y="46" width="1114" height="544" rx="28" fill="${isDark ? "#080706" : "#DDD5C7"}"/>
  <rect x="40" y="40" width="1114" height="544" rx="28" fill="${palette.card}" stroke="${palette.border}" stroke-width="2"/>
  <g clip-path="url(#cardClip)">
    <rect x="40" y="40" width="1114" height="10" fill="${palette.accent}"/>
  </g>

  <!-- Pills -->
  <rect x="86" y="88" width="274" height="36" rx="18" fill="${palette.soft}" stroke="${palette.accent}" stroke-width="1.5" stroke-opacity="0.45"/>
  <circle cx="108" cy="106" r="5" fill="${palette.accent}"/>
  <text x="124" y="111" font-family="JetBrains Mono" font-size="13" font-weight="500" fill="${palette.accent}">${esc(label, 24)}</text>

  <rect x="374" y="88" width="176" height="36" rx="18" fill="${palette.bg}" stroke="${palette.border}" stroke-width="1.5"/>
  <text x="462" y="111" text-anchor="middle" font-family="JetBrains Mono" font-size="13" font-weight="500" fill="${palette.muted}">${esc(params.chain.toUpperCase(), 18)}</text>

  <!-- Title & Subtitle (adaptive font-size + word-safe 2-line wrap, zero clipping) -->
  <text x="86" y="196" font-family="${SERIF_FONT}" font-size="${titleFontSize}" font-weight="600" fill="${palette.ink}">${esc(displayTitle, 36)}</text>
  <text x="86" y="236" font-family="Inter" font-size="20" font-weight="500" fill="${palette.muted}">${esc(subLine1, 56)}</text>
  ${subLine2 ? `<text x="86" y="264" font-family="Inter" font-size="20" font-weight="500" fill="${palette.muted}">${esc(subLine2, 56)}</text>` : ""}

  <!-- Two clean stat tiles with clipPath safety -->
  <rect x="86" y="290" width="320" height="126" rx="18" fill="${palette.bg}" stroke="${palette.border}" stroke-width="1.5"/>
  <g clip-path="url(#studioStat1Clip)">
    <text x="110" y="324" font-family="JetBrains Mono" font-size="13" fill="${palette.muted}">${esc(params.stat1Label.toUpperCase(), 22)}</text>
    <text x="110" y="378" font-family="${SERIF_FONT}" font-size="${stat1FontSize}" font-weight="600" fill="${palette.ink}">${esc(displayStat1, 28)}</text>
  </g>

  <rect x="424" y="290" width="308" height="126" rx="18" fill="${palette.bg}" stroke="${palette.border}" stroke-width="1.5"/>
  <g clip-path="url(#studioStat2Clip)">
    <text x="448" y="324" font-family="JetBrains Mono" font-size="13" fill="${palette.muted}">${esc(params.stat2Label.toUpperCase(), 22)}</text>
    <text x="448" y="378" font-family="JetBrains Mono" font-size="${stat2FontSize}" font-weight="500" fill="${palette.accent}">${esc(displayStat2, 20)}</text>
  </g>

  <!-- Right Module Artwork -->
  ${studioArtwork(params.moduleType, palette.accent, palette.ink, palette.card, palette.soft, params.title, params.stat1Value)}

  <!-- Footer -->
  <line x1="86" y1="474" x2="1108" y2="474" stroke="${palette.border}" stroke-width="1.5"/>
  <text x="86" y="514" font-family="JetBrains Mono" font-size="15" fill="${palette.ink}">CONTRACT ${esc(shortAddr(params.address))} · BY ${esc(shortAddr(params.creator))}</text>
  <text x="86" y="542" font-family="Inter" font-size="14" fill="${palette.muted}">Deploy &amp; interact live at app.dustswap.wtf/studio</text>

  <rect x="786" y="496" width="322" height="48" rx="24" fill="${isDark ? palette.accent : "#161513"}"/>
  <text x="947" y="525" text-anchor="middle" font-family="JetBrains Mono" font-size="${footerFontSize}" fill="#FCFBF8">${footerText}</text>
</svg>`;
}

ogRoutes.get("/revoke.png", (c) => {
  const grade = normalizeGrade(c.req.query("grade"), "A+");
  const before = normalizeGrade(c.req.query("before") || c.req.query("beforeGrade"), "");
  const score = Number(c.req.query("score") ?? "98");
  const revoked = Math.max(0, Math.min(999, Number.parseInt(c.req.query("revoked") || "0", 10) || 0));
  const rawActive = c.req.query("active");
  const active =
    rawActive !== undefined && rawActive !== ""
      ? Math.max(0, Math.min(999, Number.parseInt(rawActive, 10) || 0))
      : null;
  const protectedUsd = formatUsdDisplay(c.req.query("protected") || c.req.query("protectedUsd") || "0");
  const chain = c.req.query("chain") || "Base";
  const wallet = c.req.query("wallet") || c.req.query("address") || "0x0000...0000";
  const ref = c.req.query("ref") || "";
  const builder = (c.req.query("builder") || DEFAULT_BUILDER_CODE).slice(0, 20);

  const svg = buildRevokeSvg({
    grade,
    before,
    score: Number.isFinite(score) ? score : 98,
    revoked,
    active,
    protectedUsd,
    chain,
    wallet,
    ref,
    builder,
  });
  try {
    const cacheKey = `revoke:${grade}|${before}|${score}|${revoked}|${active ?? ""}|${protectedUsd}|${chain}|${wallet}|${ref}|${builder}`;
    const png = renderSvgToPngCached(cacheKey, svg);
    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=300, s-maxage=86400",
      },
    });
  } catch (err) {
    console.error("[og/revoke.png] render error:", err instanceof Error ? err.message : err);
    return c.json({ success: false, error: "Unable to render share card" }, 500);
  }
});

const DEFAULT_STAT1_LABEL: Record<string, string> = {
  guestbook: "ONCHAIN ACTIVITY",
  tipjar: "TIP VOLUME",
  token: "TOKEN SPEC",
  edition: "EDITION MINT",
  poll: "LIVE VOTES",
};

ogRoutes.get("/studio.png", (c) => {
  const moduleType = (c.req.query("module") || "guestbook").toLowerCase();
  const title = c.req.query("title") || "Onchain Creation";
  const subtitle = c.req.query("subtitle") || "";
  const chain = c.req.query("chain") || "Base";
  const address = c.req.query("address") || "0x0000...0000";
  const creator = c.req.query("creator") || "0x0000...0000";
  const stat1Label = c.req.query("s1l") || DEFAULT_STAT1_LABEL[moduleType] || "STATUS";
  const stat1Value = c.req.query("s1v") || c.req.query("stat") || "Live";
  const stat2Label = c.req.query("s2l") || "NETWORK";
  const stat2Value = c.req.query("s2v") || chain;
  const theme = (c.req.query("theme") || "cobalt").toLowerCase();
  const ref = c.req.query("ref") || "";
  const builder = (c.req.query("builder") || DEFAULT_BUILDER_CODE).slice(0, 20);

  const svg = buildStudioSvg({
    moduleType,
    title,
    subtitle,
    chain,
    address,
    creator,
    stat1Label,
    stat1Value,
    stat2Label,
    stat2Value,
    theme,
    ref,
    builder,
  });
  try {
    const cacheKey = `studio:${moduleType}|${title}|${subtitle}|${chain}|${address}|${creator}|${stat1Label}|${stat1Value}|${stat2Label}|${stat2Value}|${theme}|${ref}|${builder}`;
    const png = renderSvgToPngCached(cacheKey, svg);
    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=300, s-maxage=86400",
      },
    });
  } catch (err) {
    console.error("[og/studio.png] render error:", err instanceof Error ? err.message : err);
    return c.json({ success: false, error: "Unable to render share card" }, 500);
  }
});

export { ogRoutes, buildRevokeSvg, buildStudioSvg };
