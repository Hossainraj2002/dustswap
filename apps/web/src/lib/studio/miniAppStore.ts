import {
  createPublicClient,
  getAddress,
  isAddress,
  parseAbi,
  verifyMessage as verifyEoaMessage,
  type Address,
  type Hex,
} from "viem";
import { base } from "viem/chains";
import { getSweepChain } from "@/config/sweepChainConfig";
import { getWagmiTransports } from "@/config/web3";
import {
  buildMiniAppAuthMessage,
  extractSubdomainSlug,
  getStudioAppsBaseDomain,
  getStudioAssetsBaseUrl,
  MAX_FREE_CUSTOM_DOMAINS,
  normalizeHost,
  type CustomDomainStatus,
  type CustomDomainVerification,
  type FarcasterAccountAssociation,
  type StudioAppCategory,
  type StudioAppContractRef,
  type StudioAppLinkItem,
  type StudioAppMode,
  type StudioMiniAppRecord,
} from "@/lib/studio/miniAppTypes";
import type { BuilderCodeMode } from "@/lib/builderCode";
import type { StudioModuleType, StudioThemeKey } from "@/lib/studio/config";

// Minimal inline Cloudflare D1 / R2 binding interfaces (zero extra @cloudflare/workers-types dep)
interface D1PreparedStatementLike {
  bind: (...values: unknown[]) => D1PreparedStatementLike;
  first: <T = Record<string, unknown>>() => Promise<T | null>;
  all: <T = Record<string, unknown>>() => Promise<{ results?: T[] }>;
  run: () => Promise<{ success?: boolean }>;
}

interface D1DatabaseLike {
  prepare: (sql: string) => D1PreparedStatementLike;
  exec?: (sql: string) => Promise<unknown>;
}

interface R2ObjectBodyLike {
  arrayBuffer: () => Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string; cacheControl?: string };
}

interface R2BucketLike {
  put: (
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } },
  ) => Promise<unknown>;
  get: (key: string) => Promise<R2ObjectBodyLike | null>;
}

export interface StudioCloudflareEnv {
  STUDIO_DB?: D1DatabaseLike;
  STUDIO_ASSETS?: R2BucketLike;
  WORKER_SELF_REFERENCE?: { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> };
  CF_SAAS_ZONE_ID?: string;
  CF_SAAS_API_TOKEN?: string;
  CF_SAAS_CNAME_TARGET?: string;
  MAX_FREE_CUSTOM_DOMAINS?: string;
  NEXT_PUBLIC_STUDIO_APPS_DOMAIN?: string;
  STUDIO_APPS_DOMAIN?: string;
  NEXT_PUBLIC_STUDIO_ASSETS_URL?: string;
  STUDIO_ASSETS_URL?: string;
  NEXT_PUBLIC_BUILDER_UNLOCK_RECIPIENT?: string;
  BUILDER_UNLOCK_RECIPIENT?: string;
  NEXT_PUBLIC_BUILDER_UNLOCK_PRICE_USDC?: string;
  BUILDER_UNLOCK_PRICE_USDC?: string;
  BYOD_REQUIRES_PRO?: string;
  NEXT_PUBLIC_BYOD_REQUIRES_PRO?: string;
}

export class MiniAppStoreError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type StudioAppRow = {
  id: number;
  slug: string;
  slug_lower: string;
  owner_address: string;
  app_mode: string;
  chain_id: number;
  contract_address: string | null;
  module_type: string | null;
  app_name: string;
  subtitle: string;
  tagline: string;
  description: string;
  primary_category: string;
  tags_json: string;
  button_title: string;
  theme: string;
  accent_color: string;
  splash_bg_color: string;
  icon_url: string;
  splash_image_url: string;
  hero_image_url: string;
  screenshot_urls_json: string;
  links_json: string;
  extra_contracts_json: string;
  quick_tip_enabled: number;
  quick_tip_recipient: string | null;
  base_app_id: string | null;
  builder_code: string | null;
  builder_code_mode: string;
  exclusive_builder_unlocked: number;
  builder_unlock_tx_hash?: string | null;
  builder_unlocked_at?: string | null;
  webhook_url?: string | null;
  fc_account_association_json: string | null;
  noindex: number;
  custom_domain: string | null;
  custom_domain_lower: string | null;
  cf_hostname_id: string | null;
  custom_domain_status: string;
  custom_domain_verification_json: string;
  interaction_count: number;
  published: number;
  created_at: string;
  updated_at: string;
};

const D1_BOOTSTRAP_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS studio_apps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL,
    slug_lower TEXT NOT NULL UNIQUE,
    owner_address TEXT NOT NULL,
    app_mode TEXT NOT NULL DEFAULT 'contract',
    chain_id INTEGER NOT NULL DEFAULT 8453,
    contract_address TEXT,
    module_type TEXT,
    app_name TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    tagline TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    primary_category TEXT NOT NULL DEFAULT 'social',
    tags_json TEXT NOT NULL DEFAULT '[]',
    button_title TEXT NOT NULL DEFAULT 'Open App',
    theme TEXT NOT NULL DEFAULT 'cobalt',
    accent_color TEXT NOT NULL DEFAULT '#1B4BFF',
    splash_bg_color TEXT NOT NULL DEFAULT '#F4EFE6',
    icon_url TEXT NOT NULL DEFAULT '',
    splash_image_url TEXT NOT NULL DEFAULT '',
    hero_image_url TEXT NOT NULL DEFAULT '',
    screenshot_urls_json TEXT NOT NULL DEFAULT '[]',
    links_json TEXT NOT NULL DEFAULT '[]',
    extra_contracts_json TEXT NOT NULL DEFAULT '[]',
    quick_tip_enabled INTEGER NOT NULL DEFAULT 1,
    quick_tip_recipient TEXT,
    base_app_id TEXT,
    builder_code TEXT,
    builder_code_mode TEXT NOT NULL DEFAULT 'platform',
    exclusive_builder_unlocked INTEGER NOT NULL DEFAULT 0,
    builder_unlock_tx_hash TEXT UNIQUE,
    builder_unlocked_at TEXT,
    webhook_url TEXT,
    fc_account_association_json TEXT,
    noindex INTEGER NOT NULL DEFAULT 0,
    custom_domain TEXT,
    custom_domain_lower TEXT UNIQUE,
    cf_hostname_id TEXT,
    custom_domain_status TEXT NOT NULL DEFAULT 'none',
    custom_domain_verification_json TEXT NOT NULL DEFAULT '{}',
    interaction_count INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_studio_apps_owner ON studio_apps (owner_address, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_studio_apps_contract ON studio_apps (chain_id, contract_address)`,
  `CREATE INDEX IF NOT EXISTS idx_studio_apps_cf_hostname ON studio_apps (cf_hostname_id)`,
  `CREATE INDEX IF NOT EXISTS idx_studio_apps_directory ON studio_apps (published, noindex, primary_category, updated_at DESC)`,
];

const D1_OPTIONAL_MIGRATIONS = [
  `ALTER TABLE studio_apps ADD COLUMN builder_unlock_tx_hash TEXT`,
  `ALTER TABLE studio_apps ADD COLUMN builder_unlocked_at TEXT`,
  `ALTER TABLE studio_apps ADD COLUMN webhook_url TEXT`,
];

let d1Bootstrapped = false;
let d1BootstrapPromise: Promise<void> | null = null;

export async function getStudioCloudflareEnv(): Promise<StudioCloudflareEnv> {
  try {
    const mod = await import("@opennextjs/cloudflare");
    if (typeof mod.getCloudflareContext === "function") {
      const ctx = await mod.getCloudflareContext({ async: true });
      if (ctx && typeof ctx === "object" && "env" in ctx && ctx.env) {
        return ctx.env as unknown as StudioCloudflareEnv;
      }
    }
  } catch {
    // Running under local `next dev`, `next build`, or Node tests without Cloudflare context.
  }
  return {
    CF_SAAS_ZONE_ID: process.env.CF_SAAS_ZONE_ID,
    CF_SAAS_API_TOKEN: process.env.CF_SAAS_API_TOKEN,
    CF_SAAS_CNAME_TARGET: process.env.CF_SAAS_CNAME_TARGET,
    MAX_FREE_CUSTOM_DOMAINS: process.env.MAX_FREE_CUSTOM_DOMAINS,
    NEXT_PUBLIC_STUDIO_APPS_DOMAIN: process.env.NEXT_PUBLIC_STUDIO_APPS_DOMAIN,
    STUDIO_APPS_DOMAIN: process.env.STUDIO_APPS_DOMAIN,
    NEXT_PUBLIC_STUDIO_ASSETS_URL: process.env.NEXT_PUBLIC_STUDIO_ASSETS_URL,
    STUDIO_ASSETS_URL: process.env.STUDIO_ASSETS_URL,
    NEXT_PUBLIC_BUILDER_UNLOCK_RECIPIENT: process.env.NEXT_PUBLIC_BUILDER_UNLOCK_RECIPIENT,
    BUILDER_UNLOCK_RECIPIENT: process.env.BUILDER_UNLOCK_RECIPIENT,
    NEXT_PUBLIC_BUILDER_UNLOCK_PRICE_USDC: process.env.NEXT_PUBLIC_BUILDER_UNLOCK_PRICE_USDC,
    BUILDER_UNLOCK_PRICE_USDC: process.env.BUILDER_UNLOCK_PRICE_USDC,
    BYOD_REQUIRES_PRO: process.env.BYOD_REQUIRES_PRO,
    NEXT_PUBLIC_BYOD_REQUIRES_PRO: process.env.NEXT_PUBLIC_BYOD_REQUIRES_PRO,
  };
}

async function ensureD1Schema(db: D1DatabaseLike) {
  if (d1Bootstrapped) return;
  if (!d1BootstrapPromise) {
    d1BootstrapPromise = (async () => {
      // Fast zero-write probe: if production D1 is already migrated, avoid DDL writes on cold start.
      const tableReady = await db
        .prepare("SELECT id, builder_unlock_tx_hash, webhook_url FROM studio_apps LIMIT 1")
        .first()
        .then(() => true)
        .catch(() => false);
      if (!tableReady) {
        for (const sql of D1_BOOTSTRAP_STATEMENTS) {
          await db.prepare(sql).run();
        }
        for (const sql of D1_OPTIONAL_MIGRATIONS) {
          await db.prepare(sql).run().catch(() => {});
        }
      }
      d1Bootstrapped = true;
    })().finally(() => {
      if (!d1Bootstrapped) d1BootstrapPromise = null;
    });
  }
  await d1BootstrapPromise;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToRecord(row: StudioAppRow): StudioMiniAppRecord {
  return {
    id: row.id,
    slug: row.slug,
    ownerAddress: row.owner_address,
    appMode: (row.app_mode === "hub" || row.app_mode === "links" ? row.app_mode : "contract") as StudioAppMode,
    chainId: Number(row.chain_id) || 8453,
    contractAddress: row.contract_address || null,
    moduleType: (row.module_type as StudioModuleType) || null,
    appName: row.app_name,
    subtitle: row.subtitle || "",
    tagline: row.tagline || "",
    description: row.description || "",
    primaryCategory: (row.primary_category || "social") as StudioAppCategory,
    tags: safeJsonParse<string[]>(row.tags_json, []),
    buttonTitle: row.button_title || "Open App",
    theme: (row.theme || "cobalt") as StudioThemeKey,
    accentColor: row.accent_color || "#1B4BFF",
    splashBgColor: row.splash_bg_color || "#F4EFE6",
    iconUrl: row.icon_url || "",
    splashImageUrl: row.splash_image_url || "",
    heroImageUrl: row.hero_image_url || "",
    screenshotUrls: safeJsonParse<string[]>(row.screenshot_urls_json, []),
    links: safeJsonParse<StudioAppLinkItem[]>(row.links_json, []),
    extraContracts: safeJsonParse<StudioAppContractRef[]>(row.extra_contracts_json, []),
    quickTipEnabled: Boolean(row.quick_tip_enabled),
    quickTipRecipient: row.quick_tip_recipient || null,
    baseAppId: row.base_app_id || null,
    builderCode: row.builder_code || null,
    builderCodeMode: Boolean(row.exclusive_builder_unlocked) ? "exclusive" : "platform",
    exclusiveBuilderUnlocked: Boolean(row.exclusive_builder_unlocked),
    builderUnlockTxHash: row.builder_unlock_tx_hash || null,
    webhookUrl: row.webhook_url || null,
    fcAccountAssociation: safeJsonParse<FarcasterAccountAssociation | null>(row.fc_account_association_json, null),
    noindex: Boolean(row.noindex),
    customDomain: row.custom_domain || null,
    cfHostnameId: row.cf_hostname_id || null,
    customDomainStatus: (row.custom_domain_status || "none") as CustomDomainStatus,
    customDomainVerification: safeJsonParse<CustomDomainVerification>(row.custom_domain_verification_json, {}),
    interactionCount: Number(row.interaction_count) || 0,
    published: Boolean(row.published),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ---------- Local Dev File Fallback (ONLY used when NODE_ENV !== "production" & D1 unbound) ----------
function isLocalDevFallbackAllowed(): boolean {
  return process.env.NODE_ENV !== "production";
}

async function readLocalDevApps(): Promise<StudioMiniAppRecord[]> {
  try {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const filePath = path.join(process.cwd(), ".tmp-studio-dev", "studio-apps.json");
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StudioMiniAppRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeLocalDevApps(apps: StudioMiniAppRecord[]): Promise<void> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const dir = path.join(process.cwd(), ".tmp-studio-dev");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, "studio-apps.json"), JSON.stringify(apps, null, 2), "utf8");
}

async function getDbOrThrow(): Promise<D1DatabaseLike | null> {
  const env = await getStudioCloudflareEnv();
  if (env.STUDIO_DB) {
    await ensureD1Schema(env.STUDIO_DB);
    return env.STUDIO_DB;
  }
  if (isLocalDevFallbackAllowed()) {
    return null;
  }
  throw new MiniAppStoreError(
    503,
    "Cloudflare D1 binding STUDIO_DB is not attached yet. Create the free D1 database 'dustswap-studio-apps' and bind it as STUDIO_DB in Cloudflare Workers settings.",
  );
}

// ---------- Public Store Queries ----------
export async function getMiniAppBySlug(slug: string): Promise<StudioMiniAppRecord | null> {
  const slugLower = slug.trim().toLowerCase();
  if (!slugLower) return null;
  const db = await getDbOrThrow();
  if (!db) {
    const apps = await readLocalDevApps();
    return apps.find((a) => a.slug.toLowerCase() === slugLower) || null;
  }
  const row = await db
    .prepare("SELECT * FROM studio_apps WHERE slug_lower = ? LIMIT 1")
    .bind(slugLower)
    .first<StudioAppRow>();
  return row ? rowToRecord(row) : null;
}

export async function getMiniAppByCustomDomain(domain: string): Promise<StudioMiniAppRecord | null> {
  const domainLower = normalizeHost(domain);
  if (!domainLower) return null;
  const db = await getDbOrThrow();
  if (!db) {
    const apps = await readLocalDevApps();
    return apps.find((a) => a.customDomain && normalizeHost(a.customDomain) === domainLower) || null;
  }
  const row = await db
    .prepare("SELECT * FROM studio_apps WHERE custom_domain_lower = ? LIMIT 1")
    .bind(domainLower)
    .first<StudioAppRow>();
  return row ? rowToRecord(row) : null;
}

export async function resolveMiniAppByHost(hostOrSlug: string): Promise<{
  app: StudioMiniAppRecord;
  matchedBy: "subdomain" | "custom_domain" | "slug";
  canonicalOrigin: string;
} | null> {
  const clean = normalizeHost(hostOrSlug);
  if (!clean) return null;
  const cfEnv = await getStudioCloudflareEnv();

  // 1. Subdomain on configured second registered domain (e.g. mygm.dustapps.xyz)
  const subSlug = extractSubdomainSlug(clean, cfEnv);
  if (subSlug) {
    const app = await getMiniAppBySlug(subSlug);
    if (app && app.published) {
      return {
        app,
        matchedBy: "subdomain",
        canonicalOrigin: `https://${clean}`,
      };
    }
    return null;
  }

  // 2. Direct slug preview (used on /m/<slug> before domain DNS is connected)
  if (!clean.includes(".")) {
    const app = await getMiniAppBySlug(clean);
    if (app && app.published) {
      const baseDomain = getStudioAppsBaseDomain(cfEnv);
      return {
        app,
        matchedBy: "slug",
        canonicalOrigin: baseDomain ? `https://${app.slug}.${baseDomain}` : `https://app.dustswap.wtf/m/${app.slug}`,
      };
    }
    return null;
  }

  // 3. Bring Your Own Domain (Cloudflare for SaaS Custom Hostname)
  const app = await getMiniAppByCustomDomain(clean);
  if (app && app.published) {
    return {
      app,
      matchedBy: "custom_domain",
      canonicalOrigin: `https://${clean}`,
    };
  }
  return null;
}

export async function listMiniAppsByOwner(ownerAddress: string): Promise<StudioMiniAppRecord[]> {
  if (!isAddress(ownerAddress)) return [];
  const ownerLower = ownerAddress.toLowerCase();
  const db = await getDbOrThrow();
  if (!db) {
    const apps = await readLocalDevApps();
    return apps
      .filter((a) => a.ownerAddress.toLowerCase() === ownerLower)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  const res = await db
    .prepare("SELECT * FROM studio_apps WHERE owner_address = ? ORDER BY updated_at DESC LIMIT 20")
    .bind(ownerLower)
    .all<StudioAppRow>();
  return (res.results || []).map(rowToRecord);
}

export async function listPublicMiniAppsDirectory(args?: {
  category?: string;
  limit?: number;
}): Promise<StudioMiniAppRecord[]> {
  const limit = Math.max(1, Math.min(36, Number(args?.limit || 18) || 18));
  const category = (args?.category || "").trim().toLowerCase();
  const db = await getDbOrThrow();
  if (!db) {
    const apps = await readLocalDevApps();
    return apps
      .filter((a) => a.published && !a.noindex && (!category || category === "all" || a.primaryCategory === category))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  }
  const res =
    category && category !== "all"
      ? await db
          .prepare(
            "SELECT * FROM studio_apps WHERE published = 1 AND noindex = 0 AND primary_category = ? ORDER BY updated_at DESC LIMIT ?",
          )
          .bind(category, limit)
          .all<StudioAppRow>()
      : await db
          .prepare(
            "SELECT * FROM studio_apps WHERE published = 1 AND noindex = 0 ORDER BY updated_at DESC LIMIT ?",
          )
          .bind(limit)
          .all<StudioAppRow>();
  return (res.results || []).map(rowToRecord);
}

export async function deleteMiniAppByOwner(args: {
  slug: string;
  ownerAddress: string;
}): Promise<{ deleted: boolean; cfHostnameId: string | null }> {
  const slugLower = args.slug.trim().toLowerCase();
  const ownerLower = args.ownerAddress.toLowerCase();
  const existing = await getMiniAppBySlug(slugLower);
  if (!existing) throw new MiniAppStoreError(404, "Web app not found.");
  if (existing.ownerAddress.toLowerCase() !== ownerLower) {
    throw new MiniAppStoreError(403, "You do not own this web app.");
  }

  const db = await getDbOrThrow();
  if (!db) {
    const apps = await readLocalDevApps();
    await writeLocalDevApps(apps.filter((a) => a.slug.toLowerCase() !== slugLower));
    return { deleted: true, cfHostnameId: existing.cfHostnameId };
  }
  await db
    .prepare("DELETE FROM studio_apps WHERE slug_lower = ? AND owner_address = ?")
    .bind(slugLower, ownerLower)
    .run();
  return { deleted: true, cfHostnameId: existing.cfHostnameId };
}

export async function unlockMiniAppBuilderCode(args: {
  slug: string;
  ownerAddress: string;
  txHash: string;
  builderCode?: string | null;
}): Promise<StudioMiniAppRecord> {
  const slugLower = args.slug.trim().toLowerCase();
  const ownerLower = args.ownerAddress.toLowerCase();
  const txLower = args.txHash.trim().toLowerCase();
  const nextBuilderCode = args.builderCode ? args.builderCode.trim() : null;
  const now = new Date().toISOString();
  const db = await getDbOrThrow();

  if (!db) {
    const apps = await readLocalDevApps();
    const usedByOther = apps.find(
      (a) =>
        a.builderUnlockTxHash &&
        a.builderUnlockTxHash.toLowerCase() === txLower &&
        a.slug.toLowerCase() !== slugLower,
    );
    if (usedByOther) {
      throw new MiniAppStoreError(409, "This payment transaction was already used to unlock another app.");
    }
    const idx = apps.findIndex(
      (a) => a.slug.toLowerCase() === slugLower && a.ownerAddress.toLowerCase() === ownerLower,
    );
    if (idx === -1) throw new MiniAppStoreError(404, "Web app not found.");
    apps[idx] = {
      ...apps[idx],
      ...(nextBuilderCode ? { builderCode: nextBuilderCode } : {}),
      exclusiveBuilderUnlocked: true,
      builderCodeMode: "exclusive",
      builderUnlockTxHash: txLower,
      updatedAt: now,
    };
    await writeLocalDevApps(apps);
    return apps[idx];
  }

  const replayRow = await db
    .prepare("SELECT slug_lower FROM studio_apps WHERE LOWER(builder_unlock_tx_hash) = ? LIMIT 1")
    .bind(txLower)
    .first<{ slug_lower: string }>();
  if (replayRow && replayRow.slug_lower !== slugLower) {
    throw new MiniAppStoreError(409, "This payment transaction was already used to unlock another app.");
  }

  await db
    .prepare(
      `UPDATE studio_apps SET
        exclusive_builder_unlocked = 1,
        builder_code_mode = 'exclusive',
        builder_code = COALESCE(?, builder_code),
        builder_unlock_tx_hash = ?,
        builder_unlocked_at = ?,
        updated_at = ?
      WHERE slug_lower = ? AND owner_address = ?`,
    )
    .bind(nextBuilderCode, txLower, now, now, slugLower, ownerLower)
    .run();

  const updated = await getMiniAppBySlug(slugLower);
  if (!updated) throw new MiniAppStoreError(404, "Web app not found.");
  return updated;
}

export async function getBuilderUnlockConfig() {
  const env = await getStudioCloudflareEnv();
  const rawRecipient = String(
    env.NEXT_PUBLIC_BUILDER_UNLOCK_RECIPIENT || env.BUILDER_UNLOCK_RECIPIENT || "",
  ).trim();
  const rawPrice = Number(
    env.NEXT_PUBLIC_BUILDER_UNLOCK_PRICE_USDC || env.BUILDER_UNLOCK_PRICE_USDC || "0",
  );
  const recipient = isAddress(rawRecipient) ? getAddress(rawRecipient) : null;
  const priceUsdc = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice * 100) / 100 : 0;
  return {
    enabled: Boolean(recipient && priceUsdc > 0),
    recipient,
    priceUsdc,
    chainId: 8453,
    usdcAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as Address,
  };
}

export async function countActiveCustomDomains(): Promise<number> {
  const db = await getDbOrThrow();
  if (!db) {
    const apps = await readLocalDevApps();
    return apps.filter((a) => Boolean(a.cfHostnameId || a.customDomain)).length;
  }
  const row = await db
    .prepare("SELECT COUNT(*) AS cnt FROM studio_apps WHERE cf_hostname_id IS NOT NULL AND cf_hostname_id != ''")
    .first<{ cnt: number }>();
  return Number(row?.cnt || 0);
}

export async function upsertMiniAppRecord(input: {
  slug: string;
  previousSlug?: string;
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
  webhookUrl?: string | null;
  fcAccountAssociation: FarcasterAccountAssociation | null;
  noindex: boolean;
  published: boolean;
}): Promise<StudioMiniAppRecord> {
  const db = await getDbOrThrow();
  const slugLower = input.slug.toLowerCase();
  const ownerLower = input.ownerAddress.toLowerCase();
  const now = new Date().toISOString();

  const existingBySlug = await getMiniAppBySlug(slugLower);
  if (existingBySlug && existingBySlug.ownerAddress.toLowerCase() !== ownerLower) {
    throw new MiniAppStoreError(409, `Subdomain "${slugLower}" is already claimed by another wallet.`);
  }
  const previousLower = input.previousSlug ? input.previousSlug.trim().toLowerCase() : "";
  if (existingBySlug && previousLower && previousLower !== slugLower) {
    throw new MiniAppStoreError(
      409,
      `"${slugLower}" is already used by another of your apps. Pick a different slug or edit that app directly.`,
    );
  }
  if (existingBySlug && !previousLower) {
    throw new MiniAppStoreError(
      409,
      `You already have an app at "${slugLower}". Select it from Your Published Web Apps above to update it.`,
    );
  }

  const targetExisting =
    existingBySlug ||
    (previousLower ? await getMiniAppBySlug(previousLower) : null);
  if (targetExisting && targetExisting.ownerAddress.toLowerCase() !== ownerLower) {
    throw new MiniAppStoreError(403, "You do not own this web app.");
  }

  // Creator's own Builder Code is emitted ONLY when paid/unlocked; unpaid apps always use platform attribution silently.
  const exclusiveUnlocked = Boolean(targetExisting?.exclusiveBuilderUnlocked);
  const effectiveBuilderMode: BuilderCodeMode = exclusiveUnlocked ? "exclusive" : "platform";

  if (!db) {
    const apps = await readLocalDevApps();
    const record: StudioMiniAppRecord = {
      id: targetExisting?.id ?? apps.length + 1,
      slug: slugLower,
      ownerAddress: ownerLower,
      appMode: input.appMode,
      chainId: input.chainId,
      contractAddress: input.contractAddress,
      moduleType: input.moduleType,
      appName: input.appName,
      subtitle: input.subtitle,
      tagline: input.tagline,
      description: input.description,
      primaryCategory: input.primaryCategory,
      tags: input.tags,
      buttonTitle: input.buttonTitle,
      theme: input.theme,
      accentColor: input.accentColor,
      splashBgColor: input.splashBgColor,
      iconUrl: input.iconUrl,
      splashImageUrl: input.splashImageUrl,
      heroImageUrl: input.heroImageUrl,
      screenshotUrls: input.screenshotUrls,
      links: input.links,
      extraContracts: input.extraContracts,
      quickTipEnabled: input.quickTipEnabled,
      quickTipRecipient: input.quickTipRecipient,
      baseAppId: input.baseAppId,
      builderCode: input.builderCode,
      builderCodeMode: effectiveBuilderMode,
      exclusiveBuilderUnlocked: exclusiveUnlocked,
      builderUnlockTxHash: targetExisting?.builderUnlockTxHash ?? null,
      webhookUrl: input.webhookUrl ?? null,
      fcAccountAssociation: input.fcAccountAssociation,
      noindex: input.noindex,
      customDomain: targetExisting?.customDomain ?? null,
      cfHostnameId: targetExisting?.cfHostnameId ?? null,
      customDomainStatus: targetExisting?.customDomainStatus ?? "none",
      customDomainVerification: targetExisting?.customDomainVerification ?? {},
      interactionCount: targetExisting?.interactionCount ?? 0,
      published: input.published,
      createdAt: targetExisting?.createdAt ?? now,
      updatedAt: now,
    };
    const filtered = apps.filter(
      (a) =>
        a.slug.toLowerCase() !== slugLower &&
        (!targetExisting || a.slug.toLowerCase() !== targetExisting.slug.toLowerCase()),
    );
    filtered.push(record);
    await writeLocalDevApps(filtered);
    return record;
  }

  if (targetExisting?.id) {
    await db
      .prepare(
        `UPDATE studio_apps SET
          slug = ?, slug_lower = ?, app_mode = ?, chain_id = ?, contract_address = ?, module_type = ?,
          app_name = ?, subtitle = ?, tagline = ?, description = ?, primary_category = ?, tags_json = ?,
          button_title = ?, theme = ?, accent_color = ?, splash_bg_color = ?,
          icon_url = ?, splash_image_url = ?, hero_image_url = ?, screenshot_urls_json = ?,
          links_json = ?, extra_contracts_json = ?, quick_tip_enabled = ?, quick_tip_recipient = ?,
          base_app_id = ?, builder_code = ?, builder_code_mode = ?, webhook_url = ?, fc_account_association_json = ?,
          noindex = ?, published = ?, updated_at = ?
        WHERE id = ? AND owner_address = ?`,
      )
      .bind(
        slugLower,
        slugLower,
        input.appMode,
        input.chainId,
        input.contractAddress,
        input.moduleType,
        input.appName,
        input.subtitle,
        input.tagline,
        input.description,
        input.primaryCategory,
        JSON.stringify(input.tags),
        input.buttonTitle,
        input.theme,
        input.accentColor,
        input.splashBgColor,
        input.iconUrl,
        input.splashImageUrl,
        input.heroImageUrl,
        JSON.stringify(input.screenshotUrls),
        JSON.stringify(input.links),
        JSON.stringify(input.extraContracts),
        input.quickTipEnabled ? 1 : 0,
        input.quickTipRecipient,
        input.baseAppId,
        input.builderCode,
        effectiveBuilderMode,
        input.webhookUrl ?? null,
        input.fcAccountAssociation ? JSON.stringify(input.fcAccountAssociation) : null,
        input.noindex ? 1 : 0,
        input.published ? 1 : 0,
        now,
        targetExisting.id,
        ownerLower,
      )
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO studio_apps (
          slug, slug_lower, owner_address, app_mode, chain_id, contract_address, module_type,
          app_name, subtitle, tagline, description, primary_category, tags_json,
          button_title, theme, accent_color, splash_bg_color,
          icon_url, splash_image_url, hero_image_url, screenshot_urls_json,
          links_json, extra_contracts_json, quick_tip_enabled, quick_tip_recipient,
          base_app_id, builder_code, builder_code_mode, webhook_url, fc_account_association_json,
          noindex, published, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        slugLower,
        slugLower,
        ownerLower,
        input.appMode,
        input.chainId,
        input.contractAddress,
        input.moduleType,
        input.appName,
        input.subtitle,
        input.tagline,
        input.description,
        input.primaryCategory,
        JSON.stringify(input.tags),
        input.buttonTitle,
        input.theme,
        input.accentColor,
        input.splashBgColor,
        input.iconUrl,
        input.splashImageUrl,
        input.heroImageUrl,
        JSON.stringify(input.screenshotUrls),
        JSON.stringify(input.links),
        JSON.stringify(input.extraContracts),
        input.quickTipEnabled ? 1 : 0,
        input.quickTipRecipient,
        input.baseAppId,
        input.builderCode,
        effectiveBuilderMode,
        input.webhookUrl ?? null,
        input.fcAccountAssociation ? JSON.stringify(input.fcAccountAssociation) : null,
        input.noindex ? 1 : 0,
        input.published ? 1 : 0,
        now,
        now,
      )
      .run();
  }

  const saved = await getMiniAppBySlug(slugLower);
  if (!saved) throw new MiniAppStoreError(500, "Failed to read back saved web app.");
  return saved;
}

export async function updateMiniAppCustomDomain(args: {
  slug: string;
  ownerAddress: string;
  customDomain: string | null;
  cfHostnameId: string | null;
  status: CustomDomainStatus;
  verification: CustomDomainVerification;
}): Promise<StudioMiniAppRecord> {
  const db = await getDbOrThrow();
  const slugLower = args.slug.toLowerCase();
  const ownerLower = args.ownerAddress.toLowerCase();
  const domainLower = args.customDomain ? normalizeHost(args.customDomain) : null;
  const now = new Date().toISOString();

  if (!db) {
    const apps = await readLocalDevApps();
    const idx = apps.findIndex(
      (a) => a.slug.toLowerCase() === slugLower && a.ownerAddress.toLowerCase() === ownerLower,
    );
    if (idx === -1) throw new MiniAppStoreError(404, "Web app not found.");
    apps[idx] = {
      ...apps[idx],
      customDomain: domainLower,
      cfHostnameId: args.cfHostnameId,
      customDomainStatus: args.status,
      customDomainVerification: args.verification,
      updatedAt: now,
    };
    await writeLocalDevApps(apps);
    return apps[idx];
  }

  await db
    .prepare(
      `UPDATE studio_apps SET
        custom_domain = ?, custom_domain_lower = ?, cf_hostname_id = ?,
        custom_domain_status = ?, custom_domain_verification_json = ?, updated_at = ?
      WHERE slug_lower = ? AND owner_address = ?`,
    )
    .bind(
      domainLower,
      domainLower,
      args.cfHostnameId,
      args.status,
      JSON.stringify(args.verification),
      now,
      slugLower,
      ownerLower,
    )
    .run();

  const updated = await getMiniAppBySlug(slugLower);
  if (!updated) throw new MiniAppStoreError(404, "Web app not found.");
  return updated;
}

// ---------- Cloudflare R2 Asset Storage (with local dev fallback) ----------
export async function storeMiniAppAsset(args: {
  key: string;
  bytes: Uint8Array;
  contentType: string;
}): Promise<{ publicUrl: string; storage: "r2" | "local" }> {
  const env = await getStudioCloudflareEnv();
  const cleanKey = args.key.replace(/^\/+/, "");
  const assetsBase = getStudioAssetsBaseUrl(env);

  if (env.STUDIO_ASSETS) {
    await env.STUDIO_ASSETS.put(cleanKey, args.bytes, {
      httpMetadata: {
        contentType: args.contentType,
        cacheControl: "public, max-age=31536000, immutable",
      },
    });
    const publicUrl = assetsBase
      ? `${assetsBase}/${cleanKey}`
      : `/studio-api/assets/${cleanKey}`;
    return { publicUrl, storage: "r2" };
  }

  if (isLocalDevFallbackAllowed()) {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const fullPath = path.join(process.cwd(), ".tmp-studio-dev", "assets", cleanKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, args.bytes);
    return { publicUrl: `/studio-api/assets/${cleanKey}`, storage: "local" };
  }

  throw new MiniAppStoreError(
    503,
    "Cloudflare R2 binding STUDIO_ASSETS is not attached yet. Create the free R2 bucket 'dustswap-studio-assets' and bind it as STUDIO_ASSETS in Cloudflare Workers settings.",
  );
}

export async function readMiniAppAsset(
  key: string,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const cleanKey = key.replace(/^\/+/, "");
  if (!cleanKey || cleanKey.includes("..") || !/^[a-zA-Z0-9/_\-.]+$/.test(cleanKey)) {
    return null;
  }
  const env = await getStudioCloudflareEnv();
  if (env.STUDIO_ASSETS) {
    const obj = await env.STUDIO_ASSETS.get(cleanKey);
    if (!obj) return null;
    const buf = await obj.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      contentType: obj.httpMetadata?.contentType || "image/png",
    };
  }
  if (isLocalDevFallbackAllowed()) {
    try {
      const fs = await import("node:fs/promises");
      const path = await import("node:path");
      const fullPath = path.join(process.cwd(), ".tmp-studio-dev", "assets", cleanKey);
      const buf = await fs.readFile(fullPath);
      const ext = cleanKey.split(".").pop()?.toLowerCase();
      const contentType =
        ext === "jpg" || ext === "jpeg"
          ? "image/jpeg"
          : ext === "webp"
            ? "image/webp"
            : "image/png";
      return { bytes: new Uint8Array(buf), contentType };
    } catch {
      return null;
    }
  }
  return null;
}

// ---------- Edge Wallet Signature & On-Chain Owner Verification (0% Railway) ----------
const OWNABLE_ABI = parseAbi(["function owner() view returns (address)"]);

export async function verifyMiniAppWalletAuth(args: {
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
  signature: string;
  detail?: string;
}): Promise<Address> {
  if (!isAddress(args.ownerAddress)) {
    throw new MiniAppStoreError(400, "Invalid ownerAddress.");
  }
  if (!args.signature || !/^0x[a-fA-F0-9]+$/.test(args.signature)) {
    throw new MiniAppStoreError(401, "Missing or invalid wallet signature.");
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(args.issuedAt) || Math.abs(nowSec - args.issuedAt) > 300) {
    throw new MiniAppStoreError(401, "Signature expired. Please sign again.");
  }

  const checksumOwner = getAddress(args.ownerAddress);
  const message = buildMiniAppAuthMessage({
    action: args.action,
    ownerAddress: checksumOwner,
    slug: args.slug,
    issuedAt: args.issuedAt,
    detail: args.detail,
  });

  // Fast path: pure local ECDSA verification (0ms, zero RPC calls) for all EOAs (MetaMask, Rabby, OKX, Privy EOA).
  let valid = await verifyEoaMessage({
    address: checksumOwner,
    message,
    signature: args.signature as Hex,
  }).catch(() => false);

  // Fallback path: Smart Wallet EIP-1271 / ERC-6492 (Base Account, Coinbase Smart Wallet, Safe) via Base RPC.
  if (!valid) {
    const transports = getWagmiTransports([base]);
    const client = createPublicClient({ chain: base, transport: transports[base.id] });
    valid = await client
      .verifyMessage({
        address: checksumOwner,
        message,
        signature: args.signature as Hex,
      })
      .catch(() => false);
  }

  if (!valid) {
    throw new MiniAppStoreError(401, "Wallet signature verification failed.");
  }
  return checksumOwner;
}

export async function verifyOnchainContractOwnership(args: {
  chainId: number;
  contractAddress: Address;
  ownerAddress: Address;
}): Promise<boolean> {
  const sweepChain = getSweepChain(args.chainId);
  const transports = getWagmiTransports([sweepChain.chain]);
  const client = createPublicClient({
    chain: sweepChain.chain,
    transport: transports[sweepChain.chain.id],
  });

  const code = await client.getBytecode({ address: args.contractAddress }).catch(() => undefined);
  if (!code || code === "0x" || code.length <= 4) {
    throw new MiniAppStoreError(400, `No deployed contract found at ${args.contractAddress} on ${sweepChain.label}.`);
  }

  const onchainOwner = await client
    .readContract({
      address: args.contractAddress,
      abi: OWNABLE_ABI,
      functionName: "owner",
    })
    .catch(() => null);

  if (!onchainOwner) {
    // Allow read-only attaching of non-Ownable contracts only if we want, OR enforce Ownable Studio contracts:
    // Studio's 5 audited contracts all inherit OpenZeppelin Ownable and expose owner().
    throw new MiniAppStoreError(
      400,
      "Could not verify owner() on this contract. Attach a contract deployed with your wallet.",
    );
  }
  return onchainOwner.toLowerCase() === args.ownerAddress.toLowerCase();
}

// ---------- Cloudflare for SaaS Custom Hostnames (Hard-Capped Free Tier <= 95) ----------
type CfHostnameApiResponse = {
  success?: boolean;
  errors?: Array<{ message?: string }>;
  result?: {
    id?: string;
    hostname?: string;
    status?: string;
    ownership_verification?: { type?: string; name?: string; value?: string };
    verification_errors?: string[];
    ssl?: {
      status?: string;
      validation_records?: Array<{ txt_name?: string; txt_value?: string }>;
      validation_errors?: Array<{ message?: string }>;
    };
  };
};

function mapCfStatus(result?: CfHostnameApiResponse["result"]): {
  status: CustomDomainStatus;
  verification: CustomDomainVerification;
} {
  const hostStatus = String(result?.status || "pending").toLowerCase();
  const sslStatus = String(result?.ssl?.status || "initializing").toLowerCase();
  const dcv = result?.ssl?.validation_records?.[0];
  const errors = [
    ...(result?.verification_errors || []),
    ...((result?.ssl?.validation_errors || []).map((e) => e.message).filter((m): m is string => Boolean(m))),
  ];

  let status: CustomDomainStatus = "pending_dns";
  if (hostStatus === "active" && sslStatus === "active") {
    status = "active";
  } else if (hostStatus === "active" || sslStatus === "pending_validation" || sslStatus === "pending_issuance") {
    status = "pending_ssl";
  } else if (hostStatus.includes("blocked") || hostStatus.includes("deleted") || sslStatus.includes("expired")) {
    status = "failed";
  }

  return {
    status,
    verification: {
      txtName: result?.ownership_verification?.name,
      txtValue: result?.ownership_verification?.value,
      dcvTxtName: dcv?.txt_name,
      dcvTxtValue: dcv?.txt_value,
      sslStatus,
      hostnameStatus: hostStatus,
      verificationErrors: errors,
      lastCheckedAt: new Date().toISOString(),
    },
  };
}

export async function getCloudflareSaasConfig() {
  const env = await getStudioCloudflareEnv();
  const zoneId = String(env.CF_SAAS_ZONE_ID || "").trim();
  const apiToken = String(env.CF_SAAS_API_TOKEN || "").trim();
  const baseDomain = getStudioAppsBaseDomain(env);
  const cnameTarget =
    String(env.CF_SAAS_CNAME_TARGET || "").trim() ||
    (baseDomain ? `fallback.${baseDomain}` : "fallback.dustswap.wtf");
  const parsedCap = Number.parseInt(String(env.MAX_FREE_CUSTOM_DOMAINS || ""), 10);
  const maxFreeSlots =
    Number.isFinite(parsedCap) && parsedCap > 0 ? Math.min(parsedCap, 50_000) : MAX_FREE_CUSTOM_DOMAINS;
  const byodRequiresPro =
    String(env.BYOD_REQUIRES_PRO || env.NEXT_PUBLIC_BYOD_REQUIRES_PRO || "").trim() === "1";

  return {
    configured: Boolean(zoneId && apiToken),
    zoneId,
    apiToken,
    cnameTarget,
    maxFreeSlots,
    byodRequiresPro,
  };
}

export async function createCfCustomHostname(hostname: string): Promise<{
  cfHostnameId: string;
  status: CustomDomainStatus;
  verification: CustomDomainVerification;
}> {
  const cfg = await getCloudflareSaasConfig();
  if (!cfg.configured) {
    throw new MiniAppStoreError(
      503,
      "BYOD Custom Domains require CF_SAAS_ZONE_ID and CF_SAAS_API_TOKEN to be set in Cloudflare Worker secrets (free for up to 100 custom hostnames).",
    );
  }

  const activeCount = await countActiveCustomDomains();
  if (activeCount >= cfg.maxFreeSlots) {
    throw new MiniAppStoreError(
      429,
      `Free custom domain capacity (${cfg.maxFreeSlots} free Cloudflare SaaS slots) is currently full. Use a free instant subdomain instead.`,
    );
  }

  const resp = await fetch(`https://api.cloudflare.com/client/v4/zones/${cfg.zoneId}/custom_hostnames`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.apiToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      hostname,
      ssl: {
        method: "txt",
        type: "dv",
        settings: {
          http2: "on",
          min_tls_version: "1.2",
          tls_1_3: "on",
        },
      },
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as CfHostnameApiResponse;
  if (!resp.ok || !data.success || !data.result?.id) {
    const errMsg = data.errors?.[0]?.message || "Cloudflare could not provision this custom domain.";
    throw new MiniAppStoreError(400, errMsg);
  }

  const mapped = mapCfStatus(data.result);
  return {
    cfHostnameId: data.result.id,
    status: mapped.status,
    verification: {
      ...mapped.verification,
      cnameTarget: cfg.cnameTarget,
    },
  };
}

export async function pollCfCustomHostname(cfHostnameId: string): Promise<{
  status: CustomDomainStatus;
  verification: CustomDomainVerification;
}> {
  const cfg = await getCloudflareSaasConfig();
  if (!cfg.configured) {
    throw new MiniAppStoreError(503, "Cloudflare for SaaS is not configured.");
  }
  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/zones/${cfg.zoneId}/custom_hostnames/${cfHostnameId}`,
    {
      headers: { Authorization: `Bearer ${cfg.apiToken}` },
      cache: "no-store",
    },
  );
  const data = (await resp.json().catch(() => ({}))) as CfHostnameApiResponse;
  if (!resp.ok || !data.success || !data.result) {
    throw new MiniAppStoreError(400, data.errors?.[0]?.message || "Failed to check custom domain status.");
  }
  const mapped = mapCfStatus(data.result);
  return {
    status: mapped.status,
    verification: {
      ...mapped.verification,
      cnameTarget: cfg.cnameTarget,
    },
  };
}

export async function deleteCfCustomHostname(cfHostnameId: string): Promise<void> {
  const cfg = await getCloudflareSaasConfig();
  if (!cfg.configured || !cfHostnameId) return;
  await fetch(
    `https://api.cloudflare.com/client/v4/zones/${cfg.zoneId}/custom_hostnames/${cfHostnameId}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${cfg.apiToken}` },
    },
  ).catch(() => {});
}
