import type { BuilderCodeMode } from "@/lib/builderCode";
import type { StudioModuleType, StudioThemeKey } from "@/lib/studio/config";

export type StudioAppMode = "contract" | "hub" | "links";
export type CustomDomainStatus = "none" | "pending_dns" | "pending_ssl" | "active" | "failed";

export const STUDIO_APP_CATEGORIES = [
  { id: "social", label: "Social" },
  { id: "finance", label: "Finance & DeFi" },
  { id: "utility", label: "Utility" },
  { id: "art-creativity", label: "Art & Creativity" },
  { id: "games", label: "Games" },
  { id: "entertainment", label: "Entertainment" },
  { id: "developer-tools", label: "Developer Tools" },
  { id: "productivity", label: "Productivity" },
  { id: "education", label: "Education" },
  { id: "music", label: "Music" },
  { id: "news-media", label: "News & Media" },
  { id: "shopping", label: "Shopping" },
  { id: "health-fitness", label: "Health & Fitness" },
] as const;

export type StudioAppCategory = (typeof STUDIO_APP_CATEGORIES)[number]["id"];

export const VALID_APP_CATEGORIES = new Set<string>(STUDIO_APP_CATEGORIES.map((c) => c.id));

export const RESERVED_APP_SLUGS = new Set([
  "www",
  "app",
  "apps",
  "api",
  "studio-api",
  "assets",
  "asset",
  "studio-assets",
  "cdn",
  "static",
  "media",
  "img",
  "images",
  "fallback",
  "origin",
  "proxy",
  "edge",
  "admin",
  "root",
  "auth",
  "login",
  "oauth",
  "account",
  "accounts",
  "billing",
  "dashboard",
  "base",
  "coinbase",
  "farcaster",
  "warpcast",
  "dustswap",
  "dustswapweb",
  "dustswap-root",
  "dustswaproot",
  "dustswap-docs",
  "mintlify",
  "dustsweep",
  "memefun",
  "revoke",
  "shield",
  "studio",
  "swap",
  "claim",
  "airdrop",
  "rewards",
  "quests",
  "leaderboard",
  "partner",
  "partners",
  "spin",
  "profile",
  "ref",
  "link",
  "links",
  "docs",
  "blog",
  "site",
  "beta",
  "alpha",
  "stats",
  "help",
  "support",
  "status",
  "security",
  "verify",
  "official",
  "wallet",
  "wallets",
  "pay",
  "shop",
  "store",
  "mail",
  "email",
  "webmail",
  "noreply",
  "no-reply",
  "pop",
  "imap",
  "mx",
  "smtp",
  "ftp",
  "ns1",
  "ns2",
  "dns",
  "cpanel",
  "whm",
  "autodiscover",
  "autoconfig",
  "webhook",
  "webhooks",
  "r2",
  "d1",
  "og",
  "test",
  "dev",
  "staging",
  "sandbox",
  "preview",
  "demo",
  "internal",
  "feedback",
  "careers",
  "press",
  "legal",
  "terms",
  "privacy",
  "abuse",
  "phishing",
  "dmca",
]);

export const MAX_APPS_PER_WALLET = 5;
export const MAX_FREE_CUSTOM_DOMAINS = 95; // Hard cap strictly below Cloudflare's 100 free custom hostnames
export const MAX_ASSET_BYTES = 358_400; // 350 KB max per uploaded icon/hero PNG (inside R2 10GB free tier)

export interface StudioAppLinkItem {
  label: string;
  url: string;
  kind: "website" | "x" | "farcaster" | "telegram" | "discord" | "github" | "shop" | "other";
}

export interface StudioAppContractRef {
  chainId: number;
  contractAddress: string;
  moduleType: StudioModuleType;
  label?: string;
}

export interface FarcasterAccountAssociation {
  header: string;
  payload: string;
  signature: string;
}

export interface CustomDomainVerification {
  cnameTarget?: string;
  txtName?: string;
  txtValue?: string;
  dcvTxtName?: string;
  dcvTxtValue?: string;
  sslStatus?: string;
  hostnameStatus?: string;
  verificationErrors?: string[];
  lastCheckedAt?: string;
}

export interface StudioMiniAppRecord {
  id?: number;
  slug: string;
  ownerAddress: string;
  appMode: StudioAppMode;
  chainId: number;
  contractAddress: string | null;
  moduleType: StudioModuleType | null;
  appName: string;
  subtitle: string;
  tagline: string;
  description: string;
  primaryCategory: StudioAppCategory;
  tags: string[];
  buttonTitle: string;
  theme: StudioThemeKey;
  accentColor: string;
  splashBgColor: string;
  iconUrl: string;
  splashImageUrl: string;
  heroImageUrl: string;
  screenshotUrls: string[];
  links: StudioAppLinkItem[];
  extraContracts: StudioAppContractRef[];
  quickTipEnabled: boolean;
  quickTipRecipient: string | null;
  baseAppId: string | null;
  builderCode: string | null;
  builderCodeMode: BuilderCodeMode;
  exclusiveBuilderUnlocked: boolean;
  builderUnlockTxHash?: string | null;
  webhookUrl?: string | null;
  fcAccountAssociation: FarcasterAccountAssociation | null;
  noindex: boolean;
  customDomain: string | null;
  cfHostnameId: string | null;
  customDomainStatus: CustomDomainStatus;
  customDomainVerification: CustomDomainVerification;
  interactionCount: number;
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

export type StudioDomainEnvLike = {
  STUDIO_APPS_DOMAIN?: string;
  NEXT_PUBLIC_STUDIO_APPS_DOMAIN?: string;
  STUDIO_ASSETS_URL?: string;
  NEXT_PUBLIC_STUDIO_ASSETS_URL?: string;
};

export function getStudioAppsBaseDomain(env?: StudioDomainEnvLike): string {
  const raw =
    env?.STUDIO_APPS_DOMAIN ||
    env?.NEXT_PUBLIC_STUDIO_APPS_DOMAIN ||
    process.env.STUDIO_APPS_DOMAIN ||
    process.env.NEXT_PUBLIC_STUDIO_APPS_DOMAIN ||
    "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^\*\./, "")
    .replace(/:\d+$/, "");
}

export function isStudioAppsDomainConfigured(env?: StudioDomainEnvLike): boolean {
  return getStudioAppsBaseDomain(env).includes(".");
}

export function getDisplayAppsBaseDomain(env?: StudioDomainEnvLike): string {
  return getStudioAppsBaseDomain(env) || "your-studio-domain.xyz";
}

export function getStudioAssetsBaseUrl(env?: StudioDomainEnvLike): string {
  const raw =
    env?.STUDIO_ASSETS_URL ||
    env?.NEXT_PUBLIC_STUDIO_ASSETS_URL ||
    process.env.STUDIO_ASSETS_URL ||
    process.env.NEXT_PUBLIC_STUDIO_ASSETS_URL ||
    "";
  return raw.trim().replace(/\/+$/, "");
}

export function normalizeHost(rawHost?: string | null): string {
  if (!rawHost) return "";
  return rawHost
    .split(",")[0]
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
}

export function isMainDustswapHost(rawHost?: string | null): boolean {
  const host = normalizeHost(rawHost);
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host === "app.dustswap.wtf" ||
    host === "dustswap.wtf" ||
    host === "www.dustswap.wtf" ||
    host === "dustswap.xyz" ||
    host === "www.dustswap.xyz" ||
    host.endsWith(".workers.dev") ||
    host.endsWith(".pages.dev") ||
    host.endsWith(".vercel.app")
  ) {
    return true;
  }
  const extraMain = (process.env.NEXT_PUBLIC_APP_URL || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
  if (extraMain && host === extraMain) {
    return true;
  }
  return false;
}

export function extractSubdomainSlug(rawHost?: string | null, env?: StudioDomainEnvLike): string | null {
  const host = normalizeHost(rawHost);
  const baseDomain = getStudioAppsBaseDomain(env);
  if (!host || !baseDomain) return null;
  if (host === baseDomain) return null;
  const suffix = `.${baseDomain}`;
  if (!host.endsWith(suffix)) return null;
  const candidate = host.slice(0, -suffix.length);
  if (!candidate || candidate.includes(".")) return null;
  return candidate;
}

export function validateSlug(rawSlug: string): { ok: true; slug: string } | { ok: false; error: string } {
  const slug = rawSlug.trim().toLowerCase();
  if (slug.length < 3 || slug.length > 32) {
    return { ok: false, error: "Subdomain slug must be 3 to 32 characters." };
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/.test(slug)) {
    return { ok: false, error: "Use only lowercase letters, numbers, and single hyphens (no leading/trailing hyphen)." };
  }
  if (slug.includes("--")) {
    return { ok: false, error: "Consecutive hyphens are not allowed." };
  }
  if (RESERVED_APP_SLUGS.has(slug)) {
    return { ok: false, error: `"${slug}" is a reserved system subdomain.` };
  }
  return { ok: true, slug };
}

export function validateCustomDomain(
  rawDomain: string,
  env?: StudioDomainEnvLike,
): { ok: true; domain: string } | { ok: false; error: string } {
  const domain = normalizeHost(rawDomain);
  if (!domain || domain.length > 253) {
    return { ok: false, error: "Enter a valid domain like app.yourdomain.com." };
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(domain) || domain.includes(":")) {
    return { ok: false, error: "IP addresses are not supported. Enter a DNS hostname." };
  }
  const labels = domain.split(".");
  if (labels.length < 2) {
    return { ok: false, error: "Domain must include a valid TLD (e.g. app.yourdomain.com)." };
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,24}$/.test(tld)) {
    return { ok: false, error: "Domain TLD looks invalid." };
  }
  for (const label of labels) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
      return { ok: false, error: "Domain labels may only contain letters, numbers, and hyphens." };
    }
  }
  const baseDomain = getStudioAppsBaseDomain(env);
  if (
    domain === "dustswap.wtf" ||
    domain.endsWith(".dustswap.wtf") ||
    domain === "dustswap.xyz" ||
    domain.endsWith(".dustswap.xyz") ||
    domain === "localhost" ||
    domain.endsWith(".local") ||
    domain.endsWith(".internal") ||
    (baseDomain && (domain === baseDomain || domain.endsWith(`.${baseDomain}`)))
  ) {
    return { ok: false, error: "You cannot attach a DustSwap or platform domain as a custom domain." };
  }
  return { ok: true, domain };
}

export function validateHttpsUrl(raw?: string | null, allowEmpty = true): string | null {
  const clean = String(raw || "").trim();
  if (!clean) return allowEmpty ? "" : null;
  if (clean.startsWith("/studio-api/assets/")) {
    return clean;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.endsWith(".internal") ||
      host.endsWith(".local") ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^127\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validateHexColor(raw?: string | null, fallback = "#F4EFE6"): string {
  const clean = String(raw || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean.toUpperCase() : fallback;
}

export function validateBaseAppId(raw?: string | null): string | null {
  const clean = String(raw || "").trim();
  if (!clean) return null;
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(clean)) return null;
  return clean;
}

export function sanitizeTags(rawTags: unknown): string[] {
  if (!Array.isArray(rawTags)) return [];
  const out: string[] = [];
  for (const item of rawTags) {
    const clean = String(item || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .slice(0, 20);
    if (clean && !out.includes(clean)) {
      out.push(clean);
    }
    if (out.length >= 5) break;
  }
  return out;
}

function decodeBase64UrlToUtf8(input: string): string | null {
  try {
    const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    if (typeof atob === "function") {
      return atob(padded);
    }
    return Buffer.from(padded, "base64").toString("utf8");
  } catch {
    return null;
  }
}

export function parseAccountAssociationDomain(assoc?: FarcasterAccountAssociation | null): string | null {
  if (!assoc?.payload) return null;
  const decoded = decodeBase64UrlToUtf8(assoc.payload);
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as { domain?: unknown };
    return typeof parsed.domain === "string" ? normalizeHost(parsed.domain) : null;
  } catch {
    return null;
  }
}

export function validateAccountAssociation(
  raw: unknown,
  allowedDomains: string[],
): { ok: true; value: FarcasterAccountAssociation | null } | { ok: false; error: string } {
  if (!raw) return { ok: true, value: null };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "accountAssociation must be an object with header, payload, and signature." };
  }
  const obj = raw as Record<string, unknown>;
  const header = String(obj.header || "").trim();
  const payload = String(obj.payload || "").trim();
  const signature = String(obj.signature || "").trim();
  if (!header && !payload && !signature) {
    return { ok: true, value: null };
  }
  if (!header || !payload || !signature) {
    return { ok: false, error: "accountAssociation requires header, payload, and signature." };
  }
  if (header.length > 2048 || payload.length > 2048 || signature.length > 4096) {
    return { ok: false, error: "accountAssociation fields exceed maximum size." };
  }
  const signedDomain = parseAccountAssociationDomain({ header, payload, signature });
  if (!signedDomain) {
    return { ok: false, error: "Could not decode base64url payload.domain from accountAssociation." };
  }
  if (isMainDustswapHost(signedDomain)) {
    return {
      ok: false,
      error: `accountAssociation cannot target DustSwap's platform domain ("${signedDomain}"). Sign for your own custom domain or dedicated app subdomain.`,
    };
  }
  const normalizedAllowed = allowedDomains.map(normalizeHost).filter(Boolean);
  if (normalizedAllowed.length > 0 && !normalizedAllowed.includes(signedDomain)) {
    return {
      ok: false,
      error: `accountAssociation is signed for "${signedDomain}", which does not match your app domain (${normalizedAllowed.join(" or ")}).`,
    };
  }
  return { ok: true, value: { header, payload, signature } };
}

export function buildCanonicalAppOrigin(
  app: Pick<StudioMiniAppRecord, "slug" | "customDomain" | "customDomainStatus">,
  fallbackOrigin?: string,
  env?: StudioDomainEnvLike,
): string {
  if (app.customDomain && app.customDomainStatus === "active") {
    return `https://${normalizeHost(app.customDomain)}`;
  }
  const baseDomain = getStudioAppsBaseDomain(env);
  if (baseDomain) {
    return `https://${app.slug.toLowerCase()}.${baseDomain}`;
  }
  if (fallbackOrigin) {
    return `${fallbackOrigin.replace(/\/+$/, "")}/m/${encodeURIComponent(app.slug.toLowerCase())}`;
  }
  return `https://${app.slug.toLowerCase()}.${getDisplayAppsBaseDomain(env)}`;
}

export function splitAppUrl(activeUrl: string): {
  siteOrigin: string;
  appUrl: string;
  appPath: string;
} {
  const clean = (activeUrl || "").trim().replace(/\/+$/, "");
  try {
    const parsed = new URL(clean);
    const siteOrigin = parsed.origin;
    const rawPath = parsed.pathname.replace(/\/+$/, "");
    const appPath = rawPath && rawPath !== "/" ? rawPath : "/";
    const appUrl = appPath === "/" ? siteOrigin : `${siteOrigin}${appPath}`;
    return { siteOrigin, appUrl, appPath };
  } catch {
    return {
      siteOrigin: clean || "https://app.dustswap.wtf",
      appUrl: clean || "https://app.dustswap.wtf",
      appPath: "/",
    };
  }
}

export function resolvePublicAssetUrl(url: string, originOrAppUrl: string): string {
  const clean = (url || "").trim();
  if (!clean) return "";
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith("/")) {
    const { siteOrigin } = splitAppUrl(originOrAppUrl);
    return `${siteOrigin}${clean}`;
  }
  return clean;
}

export function buildPwaManifestJson(app: StudioMiniAppRecord, activeOriginOrUrl: string) {
  const { siteOrigin, appPath } = splitAppUrl(activeOriginOrUrl);
  const fallbackIcon = `${siteOrigin}/studio-api/icon/${encodeURIComponent(app.slug)}`;
  const iconUrl = resolvePublicAssetUrl(app.iconUrl, siteOrigin) || fallbackIcon;
  const iconType = iconUrl.endsWith(".jpg") || iconUrl.endsWith(".jpeg")
    ? "image/jpeg"
    : iconUrl.endsWith(".webp")
      ? "image/webp"
      : iconUrl.includes("/studio-api/icon/")
        ? "image/svg+xml"
        : "image/png";

  return {
    id: appPath,
    name: app.appName.slice(0, 32),
    short_name: app.appName.slice(0, 16),
    description: (app.description || app.subtitle || `${app.appName} — live on Base.`).slice(0, 170),
    start_url: appPath,
    scope: appPath === "/" ? "/" : appPath,
    display: "standalone",
    background_color: validateHexColor(app.splashBgColor, "#F4EFE6"),
    theme_color: validateHexColor(app.accentColor, "#1B4BFF"),
    icons: [
      { src: iconUrl, sizes: "192x192", type: iconType, purpose: "any" },
      { src: iconUrl, sizes: "512x512", type: iconType, purpose: "any maskable" },
      { src: iconUrl, sizes: "1024x1024", type: iconType, purpose: "any" },
    ],
  };
}

export function buildFarcasterManifestJson(app: StudioMiniAppRecord, activeOriginOrUrl: string) {
  const { siteOrigin, appUrl } = splitAppUrl(activeOriginOrUrl);
  const fallbackIcon = `${siteOrigin}/studio-api/icon/${encodeURIComponent(app.slug)}`;
  const fallbackOg = `${siteOrigin}/og.png`;
  const iconUrl = resolvePublicAssetUrl(app.iconUrl, siteOrigin) || fallbackIcon;
  const splashImageUrl = resolvePublicAssetUrl(app.splashImageUrl, siteOrigin) || iconUrl;
  const heroImageUrl = resolvePublicAssetUrl(app.heroImageUrl, siteOrigin) || fallbackOg;
  const screenshotUrls = (app.screenshotUrls || [])
    .map((u) => resolvePublicAssetUrl(u, siteOrigin))
    .filter(Boolean)
    .slice(0, 3);
  const requiredChain = `eip155:${Number.isFinite(app.chainId) && app.chainId > 0 ? app.chainId : 8453}`;
  const canonicalDomain =
    app.customDomain && app.customDomainStatus === "active"
      ? normalizeHost(app.customDomain)
      : undefined;

  const miniappPayload = {
    version: "1",
    name: app.appName.slice(0, 32),
    subtitle: app.subtitle.slice(0, 30),
    description: (app.description || app.subtitle || `${app.appName} — built onchain on Base.`).slice(0, 170),
    tagline: (app.tagline || app.subtitle || "Live on Base").slice(0, 30),
    iconUrl,
    homeUrl: appUrl,
    imageUrl: heroImageUrl,
    buttonTitle: (app.buttonTitle || "Open App").slice(0, 32),
    splashImageUrl,
    splashBackgroundColor: validateHexColor(app.splashBgColor, "#F4EFE6"),
    heroImageUrl,
    screenshotUrls: screenshotUrls.length > 0 ? screenshotUrls : [heroImageUrl],
    primaryCategory: VALID_APP_CATEGORIES.has(app.primaryCategory) ? app.primaryCategory : "social",
    tags: sanitizeTags(app.tags),
    requiredChains: [requiredChain],
    ...(canonicalDomain ? { canonicalDomain } : {}),
    ...(app.webhookUrl ? { webhookUrl: app.webhookUrl } : {}),
    noindex: Boolean(app.noindex),
    ogTitle: `${app.appName} | ${app.tagline || "Onchain App"}`.slice(0, 30),
    ogDescription: (app.description || app.subtitle || `${app.appName} live onchain.`).slice(0, 100),
    ogImageUrl: heroImageUrl,
  };

  return {
    ...(app.fcAccountAssociation ? { accountAssociation: app.fcAccountAssociation } : {}),
    miniapp: miniappPayload,
    frame: {
      version: "1",
      name: miniappPayload.name,
      iconUrl: miniappPayload.iconUrl,
      homeUrl: miniappPayload.homeUrl,
      imageUrl: miniappPayload.imageUrl,
      buttonTitle: miniappPayload.buttonTitle,
      splashImageUrl: miniappPayload.splashImageUrl,
      splashBackgroundColor: miniappPayload.splashBackgroundColor,
    },
  };
}

export function buildFcMiniAppEmbed(app: StudioMiniAppRecord, activeOriginOrUrl: string): string {
  const { siteOrigin, appUrl } = splitAppUrl(activeOriginOrUrl);
  const fallbackIcon = `${siteOrigin}/studio-api/icon/${encodeURIComponent(app.slug)}`;
  const iconUrl = resolvePublicAssetUrl(app.iconUrl, siteOrigin) || fallbackIcon;
  const heroImageUrl = resolvePublicAssetUrl(app.heroImageUrl, siteOrigin) || `${siteOrigin}/og.png`;
  const splashImageUrl = resolvePublicAssetUrl(app.splashImageUrl, siteOrigin) || iconUrl;

  return JSON.stringify({
    version: "1",
    imageUrl: heroImageUrl,
    button: {
      title: (app.buttonTitle || "Open App").slice(0, 32),
      action: {
        type: "launch_frame",
        name: app.appName.slice(0, 32),
        url: appUrl,
        splashImageUrl,
        splashBackgroundColor: validateHexColor(app.splashBgColor, "#F4EFE6"),
      },
    },
  });
}

export function buildMiniAppAuthMessage(args: {
  action:
    | "save_app"
    | "upload_asset"
    | "connect_domain"
    | "remove_domain"
    | "delete_app"
    | "unlock_builder_code";
  ownerAddress: string;
  slug: string;
  issuedAt: number;
  detail?: string;
}): string {
  return [
    "DustSwap Onchain Studio — Web App Publisher",
    `Action: ${args.action}`,
    `Owner: ${args.ownerAddress.toLowerCase()}`,
    `Slug: ${args.slug.toLowerCase()}`,
    ...(args.detail ? [`Detail: ${args.detail}`] : []),
    `IssuedAt: ${args.issuedAt}`,
  ].join("\n");
}
