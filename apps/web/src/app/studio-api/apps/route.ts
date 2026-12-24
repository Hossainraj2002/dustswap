import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { sanitizeBuilderCode, type BuilderCodeMode } from "@/lib/builderCode";
import { SWEEP_CHAINS } from "@/config/sweepChainConfig";
import { STUDIO_THEMES, type StudioModuleType, type StudioThemeKey } from "@/lib/studio/config";
import {
  getDisplayAppsBaseDomain,
  getStudioAppsBaseDomain,
  isStudioAppsDomainConfigured,
  MAX_APPS_PER_WALLET,
  sanitizeTags,
  VALID_APP_CATEGORIES,
  validateAccountAssociation,
  validateBaseAppId,
  validateHexColor,
  validateHttpsUrl,
  validateSlug,
  type StudioAppCategory,
  type StudioAppContractRef,
  type StudioAppLinkItem,
  type StudioAppMode,
} from "@/lib/studio/miniAppTypes";
import {
  countActiveCustomDomains,
  deleteCfCustomHostname,
  deleteMiniAppByOwner,
  getBuilderUnlockConfig,
  getCloudflareSaasConfig,
  getMiniAppBySlug,
  getStudioCloudflareEnv,
  listMiniAppsByOwner,
  listPublicMiniAppsDirectory,
  MiniAppStoreError,
  upsertMiniAppRecord,
  verifyMiniAppWalletAuth,
  verifyOnchainContractOwnership,
} from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

const VALID_MODULES = new Set<StudioModuleType>(["guestbook", "tipjar", "token", "edition", "poll"]);
const VALID_MODES = new Set<StudioAppMode>(["contract", "hub", "links"]);
const VALID_LINK_KINDS = new Set<StudioAppLinkItem["kind"]>([
  "website",
  "x",
  "farcaster",
  "telegram",
  "discord",
  "github",
  "shop",
  "other",
]);

function sanitizeLinks(raw: unknown): StudioAppLinkItem[] {
  if (!Array.isArray(raw)) return [];
  const out: StudioAppLinkItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const label = String(obj.label || "").trim().slice(0, 40);
    const validUrl = validateHttpsUrl(String(obj.url || ""), false);
    if (!label || !validUrl || validUrl.startsWith("/")) continue;
    const rawKind = String(obj.kind || "website").toLowerCase() as StudioAppLinkItem["kind"];
    const kind = VALID_LINK_KINDS.has(rawKind) ? rawKind : "website";
    out.push({ label, url: validUrl, kind });
    if (out.length >= 12) break;
  }
  return out;
}

function sanitizeExtraContracts(raw: unknown): StudioAppContractRef[] {
  if (!Array.isArray(raw)) return [];
  const out: StudioAppContractRef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const chainId = Number(obj.chainId || 8453);
    const addr = String(obj.contractAddress || "").trim();
    const mod = String(obj.moduleType || "").toLowerCase() as StudioModuleType;
    if (!SWEEP_CHAINS.some((c) => c.id === chainId)) continue;
    if (!isAddress(addr) || !VALID_MODULES.has(mod)) continue;
    const checksum = getAddress(addr);
    const key = `${chainId}:${checksum.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      chainId,
      contractAddress: checksum,
      moduleType: mod,
      label: String(obj.label || "").trim().slice(0, 48) || undefined,
    });
    if (out.length >= 3) break;
  }
  return out;
}

export async function GET(request: NextRequest) {
  const owner = (request.nextUrl.searchParams.get("owner") || "").trim();
  const slug = (request.nextUrl.searchParams.get("slug") || "").trim().toLowerCase();
  const directory = request.nextUrl.searchParams.get("directory") === "1";
  const category = (request.nextUrl.searchParams.get("category") || "all").trim().toLowerCase();

  try {
    const [cfEnv, saasCfg, unlockCfg, usedCustomDomains] = await Promise.all([
      getStudioCloudflareEnv(),
      getCloudflareSaasConfig(),
      getBuilderUnlockConfig(),
      countActiveCustomDomains().catch(() => 0),
    ]);

    const sharedMeta = {
      appsDomain: getDisplayAppsBaseDomain(cfEnv),
      appsDomainConfigured: isStudioAppsDomainConfigured(cfEnv),
      byodConfigured: saasCfg.configured,
      byodRequiresPro: saasCfg.byodRequiresPro,
      cnameTarget: saasCfg.cnameTarget,
      customDomainsUsed: usedCustomDomains,
      maxFreeCustomDomains: saasCfg.maxFreeSlots,
      builderUnlock: {
        enabled: unlockCfg.enabled,
        priceUsdc: unlockCfg.priceUsdc,
        recipient: unlockCfg.recipient,
      },
    };

    if (directory) {
      const apps = (await listPublicMiniAppsDirectory({ category, limit: 24 })).map((a) => ({
        ...a,
        builderCode: a.exclusiveBuilderUnlocked ? a.builderCode : null,
        builderUnlockTxHash: null,
        cfHostnameId: null,
        customDomainVerification: {},
      }));
      return NextResponse.json({
        success: true,
        apps,
        ...sharedMeta,
      });
    }

    if (slug) {
      const app = await getMiniAppBySlug(slug);
      return NextResponse.json({
        success: true,
        app,
        ...sharedMeta,
      });
    }

    const apps = owner && isAddress(owner) ? await listMiniAppsByOwner(owner) : [];
    return NextResponse.json({
      success: true,
      apps,
      maxAppsPerWallet: MAX_APPS_PER_WALLET,
      ...sharedMeta,
    });
  } catch (err) {
    if (err instanceof MiniAppStoreError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: "Failed to load Studio apps." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const slugCheck = validateSlug(String(body.slug || ""));
    if (!slugCheck.ok) {
      return NextResponse.json({ success: false, error: slugCheck.error }, { status: 400 });
    }
    const slug = slugCheck.slug;

    const ownerAddress = await verifyMiniAppWalletAuth({
      action: "save_app",
      ownerAddress: String(body.ownerAddress || ""),
      slug,
      issuedAt: Number(body.issuedAt || 0),
      signature: String(body.signature || ""),
    });

    const previousSlugRaw = typeof body.previousSlug === "string" ? body.previousSlug.trim().toLowerCase() : "";
    const existingApps = await listMiniAppsByOwner(ownerAddress);
    const isUpdatingExisting = existingApps.some(
      (a) =>
        a.slug.toLowerCase() === slug ||
        (previousSlugRaw && a.slug.toLowerCase() === previousSlugRaw),
    );
    if (!isUpdatingExisting && existingApps.length >= MAX_APPS_PER_WALLET) {
      return NextResponse.json(
        {
          success: false,
          error: `Free tier supports up to ${MAX_APPS_PER_WALLET} published web apps per wallet. Edit an existing app to update it.`,
        },
        { status: 429 },
      );
    }

    const rawMode = String(body.appMode || "contract").toLowerCase() as StudioAppMode;
    const appMode: StudioAppMode = VALID_MODES.has(rawMode) ? rawMode : "contract";

    const chainId = Number(body.chainId || 8453);
    if (!SWEEP_CHAINS.some((c) => c.id === chainId)) {
      return NextResponse.json({ success: false, error: `Unsupported chainId ${chainId}.` }, { status: 400 });
    }

    let contractAddress: string | null = null;
    let moduleType: StudioModuleType | null = null;
    const rawContract = appMode === "links" ? "" : String(body.contractAddress || "").trim();
    if (rawContract) {
      if (!isAddress(rawContract)) {
        return NextResponse.json({ success: false, error: "Invalid contractAddress." }, { status: 400 });
      }
      const checksumContract = getAddress(rawContract);
      const rawMod = String(body.moduleType || "guestbook").toLowerCase() as StudioModuleType;
      if (!VALID_MODULES.has(rawMod)) {
        return NextResponse.json({ success: false, error: "Invalid contract moduleType." }, { status: 400 });
      }
      // Verify creator actually owns the contract on-chain via free public RPC (zero Railway!)
      const ownsContract = await verifyOnchainContractOwnership({
        chainId,
        contractAddress: checksumContract,
        ownerAddress,
      });
      if (!ownsContract) {
        return NextResponse.json(
          {
            success: false,
            error: "Connected wallet does not match on-chain owner() for this contract.",
          },
          { status: 403 },
        );
      }
      contractAddress = checksumContract;
      moduleType = rawMod;
    } else if (appMode === "contract") {
      return NextResponse.json(
        {
          success: false,
          error: "Contract Web App mode requires a deployed Studio contract address, or switch to Creator Hub / Links mode.",
        },
        { status: 400 },
      );
    }

    const appName = String(body.appName || "").trim().slice(0, 32);
    if (appName.length < 2) {
      return NextResponse.json({ success: false, error: "App name must be 2 to 32 characters." }, { status: 400 });
    }
    const subtitle = String(body.subtitle || "").trim().slice(0, 30);
    const tagline = String(body.tagline || "").trim().slice(0, 30);
    const description = String(body.description || "").trim().slice(0, 170);
    const rawCategory = String(body.primaryCategory || "social").trim().toLowerCase();
    const primaryCategory = (VALID_APP_CATEGORIES.has(rawCategory) ? rawCategory : "social") as StudioAppCategory;
    const tags = sanitizeTags(body.tags);
    const buttonTitle = (String(body.buttonTitle || "Open App").trim() || "Open App").slice(0, 32);

    const rawTheme = String(body.theme || "cobalt").toLowerCase() as StudioThemeKey;
    const theme: StudioThemeKey = rawTheme in STUDIO_THEMES ? rawTheme : "cobalt";
    const accentColor = validateHexColor(String(body.accentColor || ""), STUDIO_THEMES[theme].accent);
    const splashBgColor = validateHexColor(String(body.splashBgColor || ""), STUDIO_THEMES[theme].bg);

    const iconUrl = validateHttpsUrl(String(body.iconUrl || ""), true);
    const splashImageUrl = validateHttpsUrl(String(body.splashImageUrl || ""), true);
    const heroImageUrl = validateHttpsUrl(String(body.heroImageUrl || ""), true);
    if (iconUrl === null || splashImageUrl === null || heroImageUrl === null) {
      return NextResponse.json(
        { success: false, error: "Icon, splash, and hero URLs must be valid public HTTPS URLs." },
        { status: 400 },
      );
    }

    const rawScreenshots = Array.isArray(body.screenshotUrls) ? body.screenshotUrls : [];
    const screenshotUrls: string[] = [];
    for (const u of rawScreenshots) {
      const valid = validateHttpsUrl(String(u || ""), false);
      if (valid) screenshotUrls.push(valid);
      if (screenshotUrls.length >= 3) break;
    }

    const links = sanitizeLinks(body.links);
    const extraContracts = appMode === "hub" ? sanitizeExtraContracts(body.extraContracts) : [];
    const quickTipEnabled = body.quickTipEnabled !== false;
    const rawTipRecipient = String(body.quickTipRecipient || "").trim();
    const quickTipRecipient =
      rawTipRecipient && isAddress(rawTipRecipient) ? getAddress(rawTipRecipient) : ownerAddress;

    const rawBaseAppId = String(body.baseAppId || "").trim();
    const baseAppId = rawBaseAppId ? validateBaseAppId(rawBaseAppId) : null;
    if (rawBaseAppId && !baseAppId) {
      return NextResponse.json(
        { success: false, error: "base:app_id must be 6–64 alphanumeric, hyphen, or underscore characters." },
        { status: 400 },
      );
    }

    const rawBuilderCode = String(body.builderCode || "").trim();
    const builderCode = rawBuilderCode ? sanitizeBuilderCode(rawBuilderCode) : null;
    if (rawBuilderCode && !builderCode) {
      return NextResponse.json(
        { success: false, error: "Builder Code must be 3–32 safe characters (e.g. bc_xxxxxxxx)." },
        { status: 400 },
      );
    }
    const builderCodeMode: BuilderCodeMode =
      body.builderCodeMode === "exclusive" ? "exclusive" : "platform";

    const rawWebhook = String(body.webhookUrl || "").trim();
    const webhookUrl = rawWebhook ? validateHttpsUrl(rawWebhook, false) : null;
    if (rawWebhook && (!webhookUrl || webhookUrl.startsWith("/"))) {
      return NextResponse.json(
        { success: false, error: "Webhook URL must be a valid public HTTPS URL." },
        { status: 400 },
      );
    }

    // Validate optional Farcaster accountAssociation matches either subdomain or attached custom domain
    const existingForAssoc =
      existingApps.find((a) => a.slug.toLowerCase() === slug) ||
      (previousSlugRaw ? existingApps.find((a) => a.slug.toLowerCase() === previousSlugRaw) : undefined);
    const cfEnv = await getStudioCloudflareEnv();
    const configuredBaseDomain = getStudioAppsBaseDomain(cfEnv);
    const allowedAssocDomains = [
      ...(configuredBaseDomain ? [`${slug}.${configuredBaseDomain}`] : []),
      ...(existingForAssoc?.customDomain ? [existingForAssoc.customDomain] : []),
    ];
    const assocCheck = validateAccountAssociation(body.fcAccountAssociation, allowedAssocDomains);
    if (!assocCheck.ok) {
      return NextResponse.json({ success: false, error: assocCheck.error }, { status: 400 });
    }

    const saved = await upsertMiniAppRecord({
      slug,
      previousSlug: previousSlugRaw || undefined,
      ownerAddress,
      appMode,
      chainId,
      contractAddress,
      moduleType,
      appName,
      subtitle,
      tagline,
      description,
      primaryCategory,
      tags,
      buttonTitle,
      theme,
      accentColor,
      splashBgColor,
      iconUrl,
      splashImageUrl,
      heroImageUrl,
      screenshotUrls,
      links,
      extraContracts,
      quickTipEnabled,
      quickTipRecipient,
      baseAppId,
      builderCode,
      builderCodeMode,
      webhookUrl,
      fcAccountAssociation: assocCheck.value,
      noindex: Boolean(body.noindex),
      published: body.published !== false,
    });

    return NextResponse.json({ success: true, app: saved });
  } catch (err) {
    if (err instanceof MiniAppStoreError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[studio-api/apps] save error:", err);
    return NextResponse.json({ success: false, error: "Failed to save web app." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const slugCheck = validateSlug(String(body.slug || ""));
    if (!slugCheck.ok) {
      return NextResponse.json({ success: false, error: slugCheck.error }, { status: 400 });
    }
    const ownerAddress = await verifyMiniAppWalletAuth({
      action: "delete_app",
      ownerAddress: String(body.ownerAddress || ""),
      slug: slugCheck.slug,
      issuedAt: Number(body.issuedAt || 0),
      signature: String(body.signature || ""),
    });
    const result = await deleteMiniAppByOwner({ slug: slugCheck.slug, ownerAddress });
    if (result.cfHostnameId) {
      await deleteCfCustomHostname(result.cfHostnameId);
    }
    return NextResponse.json({ success: true, deleted: true });
  } catch (err) {
    if (err instanceof MiniAppStoreError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: "Failed to delete web app." }, { status: 500 });
  }
}
