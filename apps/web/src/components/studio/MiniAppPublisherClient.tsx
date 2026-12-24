"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { encodeFunctionData, getAddress, isAddress, parseAbi, parseUnits } from "viem";
import { useAccount, usePublicClient, useSignMessage, useWalletClient } from "wagmi";
import { WalletConnectButton } from "@/components/wallet/WalletConnectButton";
import { BASE_CHAIN_ID, SWEEP_CHAINS } from "@/config/sweepChainConfig";
import { useSweepChainSwitch } from "@/hooks/useSweepChainSwitch";
import { sanitizeBuilderCode } from "@/lib/builderCode";
import type { WalletRpcRequest } from "@/lib/dustsweep-wallet-rpc";
import { isUserRejectedRequest } from "@/lib/paymaster";
import {
  renderStudioHeroPngBlob,
  renderStudioIconPngBlob,
  resizeImageFileToPngOrJpegBlob,
} from "@/lib/studio/canvasAssets";
import {
  STUDIO_MODULES,
  STUDIO_THEMES,
  type StudioModuleType,
  type StudioThemeKey,
} from "@/lib/studio/config";
import {
  buildCanonicalAppOrigin,
  buildFcMiniAppEmbed,
  buildMiniAppAuthMessage,
  buildPwaManifestJson,
  getDisplayAppsBaseDomain,
  isStudioAppsDomainConfigured,
  MAX_APPS_PER_WALLET,
  MAX_FREE_CUSTOM_DOMAINS,
  parseAccountAssociationDomain,
  STUDIO_APP_CATEGORIES,
  validateSlug,
  type FarcasterAccountAssociation,
  type StudioAppCategory,
  type StudioAppContractRef,
  type StudioAppLinkItem,
  type StudioAppMode,
  type StudioMiniAppRecord,
} from "@/lib/studio/miniAppTypes";
import { sendAttributedTxAndWait } from "@/lib/walletTx";

export interface DeploySeedContract {
  chainId: number;
  contractAddress: string;
  moduleType: StudioModuleType;
  title?: string;
  subtitle?: string;
  theme?: StudioThemeKey;
}

interface MiniAppPublisherClientProps {
  initialContract?: DeploySeedContract | null;
  knownContracts?: DeploySeedContract[];
}

type PreflightItem = {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
};

type BuilderUnlockInfo = {
  enabled: boolean;
  priceUsdc: number;
  recipient: string | null;
};

type FormDraft = {
  slug: string;
  previousSlug: string;
  appMode: StudioAppMode;
  chainId: number;
  contractAddress: string;
  moduleType: StudioModuleType;
  appName: string;
  subtitle: string;
  tagline: string;
  description: string;
  primaryCategory: StudioAppCategory;
  tagsInput: string;
  buttonTitle: string;
  theme: StudioThemeKey;
  accentColor: string;
  splashBgColor: string;
  iconUrl: string;
  splashImageUrl: string;
  heroImageUrl: string;
  links: StudioAppLinkItem[];
  extraContracts: StudioAppContractRef[];
  quickTipEnabled: boolean;
  quickTipRecipient: string;
  baseAppId: string;
  builderCode: string;
  exclusiveBuilderUnlocked: boolean;
  webhookUrl: string;
  fcHeader: string;
  fcPayload: string;
  fcSignature: string;
  noindex: boolean;
};

const BASE_USDC_ADDRESS = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
const ERC20_TRANSFER_ABI = parseAbi(["function transfer(address to, uint256 amount) returns (bool)"]);

const APP_BLUEPRINTS: Array<{
  id: string;
  label: string;
  badge: string;
  patch: Partial<FormDraft>;
}> = [
  {
    id: "builder-hub",
    label: "Builder Profile & Tip Hub",
    badge: "No Contract",
    patch: {
      appMode: "links",
      appName: "Based Builder Hub",
      subtitle: "Links, work & direct Base tips",
      tagline: "Building on Base",
      description: "Explore my links, open-source projects, and send an onchain GM or tip straight on Base.",
      primaryCategory: "social",
      tagsInput: "base, builder, links, tips",
      buttonTitle: "Open Hub",
      theme: "cobalt",
      accentColor: "#1B4BFF",
      splashBgColor: "#F4EFE6",
      quickTipEnabled: true,
      links: [
        { label: "Follow on X", url: "https://x.com/", kind: "x" },
        { label: "Farcaster Profile", url: "https://warpcast.com/", kind: "farcaster" },
        { label: "GitHub Repos", url: "https://github.com/", kind: "github" },
      ],
    },
  },
  {
    id: "gm-wall",
    label: "Daily GM Guestbook",
    badge: "Guestbook",
    patch: {
      appMode: "contract",
      moduleType: "guestbook",
      appName: "Daily Base GM Wall",
      subtitle: "Sign permanently onchain",
      tagline: "Drop your GM",
      description: "Community guestbook living permanently on Base. Sign daily and leave your message onchain.",
      primaryCategory: "social",
      tagsInput: "gm, base, social, community",
      buttonTitle: "Sign GM Wall",
      theme: "cobalt",
      accentColor: "#1B4BFF",
      splashBgColor: "#F4EFE6",
    },
  },
  {
    id: "art-drop",
    label: "Onchain Art Drop",
    badge: "SVG Edition",
    patch: {
      appMode: "contract",
      moduleType: "edition",
      appName: "Genesis Onchain Edition",
      subtitle: "100% onchain generative print",
      tagline: "Zero IPFS Art",
      description: "Collectible ERC-721 print rendered purely in Solidity SVG directly on Base.",
      primaryCategory: "art-creativity",
      tagsInput: "nft, art, svg, onchain",
      buttonTitle: "Mint Edition",
      theme: "obsidian",
      accentColor: "#4F7BFF",
      splashBgColor: "#12110F",
    },
  },
  {
    id: "token-portal",
    label: "Token Home Portal",
    badge: "ERC-20 Hub",
    patch: {
      appMode: "hub",
      moduleType: "token",
      appName: "Community Token Home",
      subtitle: "Official links & token tools",
      tagline: "Live on Base",
      description: "Official home for our Base community token — verified links, live supply, and wallet add.",
      primaryCategory: "finance",
      tagsInput: "token, base, defi, community",
      buttonTitle: "Open Token App",
      theme: "forest",
      accentColor: "#157347",
      splashBgColor: "#F4EFE6",
    },
  },
  {
    id: "dao-poll",
    label: "Community Vote App",
    badge: "Onchain Poll",
    patch: {
      appMode: "contract",
      moduleType: "poll",
      appName: "Community Signal Poll",
      subtitle: "1-wallet-1-vote on Base",
      tagline: "Cast your vote",
      description: "Transparent, tamper-proof community voting directly onchain with real-time tally bars.",
      primaryCategory: "utility",
      tagsInput: "governance, poll, vote, base",
      buttonTitle: "Vote Now",
      theme: "terracotta",
      accentColor: "#C2410C",
      splashBgColor: "#F4EFE6",
    },
  },
];

function slugifyName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/--+/g, "-")
    .slice(0, 28);
}

function makeInitialDraft(seed?: DeploySeedContract | null): FormDraft {
  const theme: StudioThemeKey = seed?.theme || "cobalt";
  const palette = STUDIO_THEMES[theme] || STUDIO_THEMES.cobalt;
  const appName = (seed?.title || "My Base Web App").slice(0, 32);
  return {
    slug: slugifyName(seed?.title || "my-base-app") || "my-base-app",
    previousSlug: "",
    appMode: seed?.contractAddress ? "contract" : "hub",
    chainId: seed?.chainId || BASE_CHAIN_ID,
    contractAddress: seed?.contractAddress || "",
    moduleType: seed?.moduleType || "guestbook",
    appName,
    subtitle: (seed?.subtitle || "Built onchain on Base").slice(0, 30),
    tagline: "Built on Base",
    description:
      (seed?.subtitle || "Interactive Base web app with custom links, Open Graph metadata, and base.dev verification.").slice(
        0,
        170,
      ),
    primaryCategory: "social",
    tagsInput: "base, onchain, web3",
    buttonTitle: "Open App",
    theme,
    accentColor: palette.accent,
    splashBgColor: palette.bg,
    iconUrl: "",
    splashImageUrl: "",
    heroImageUrl: "",
    links: [],
    extraContracts: [],
    quickTipEnabled: true,
    quickTipRecipient: "",
    baseAppId: "",
    builderCode: "",
    exclusiveBuilderUnlocked: false,
    webhookUrl: "",
    fcHeader: "",
    fcPayload: "",
    fcSignature: "",
    noindex: false,
  };
}

function recordToDraft(app: StudioMiniAppRecord): FormDraft {
  return {
    slug: app.slug,
    previousSlug: app.slug,
    appMode: app.appMode,
    chainId: app.chainId || BASE_CHAIN_ID,
    contractAddress: app.contractAddress || "",
    moduleType: app.moduleType || "guestbook",
    appName: app.appName,
    subtitle: app.subtitle || "",
    tagline: app.tagline || "",
    description: app.description || "",
    primaryCategory: app.primaryCategory || "social",
    tagsInput: (app.tags || []).join(", "),
    buttonTitle: app.buttonTitle || "Open App",
    theme: app.theme || "cobalt",
    accentColor: app.accentColor || STUDIO_THEMES[app.theme || "cobalt"].accent,
    splashBgColor: app.splashBgColor || STUDIO_THEMES[app.theme || "cobalt"].bg,
    iconUrl: app.iconUrl || "",
    splashImageUrl: app.splashImageUrl || "",
    heroImageUrl: app.heroImageUrl || "",
    links: app.links || [],
    extraContracts: app.extraContracts || [],
    quickTipEnabled: app.quickTipEnabled,
    quickTipRecipient: app.quickTipRecipient || "",
    baseAppId: app.baseAppId || "",
    builderCode: app.builderCode || "",
    exclusiveBuilderUnlocked: app.exclusiveBuilderUnlocked,
    webhookUrl: app.webhookUrl || "",
    fcHeader: app.fcAccountAssociation?.header || "",
    fcPayload: app.fcAccountAssociation?.payload || "",
    fcSignature: app.fcAccountAssociation?.signature || "",
    noindex: app.noindex,
  };
}

function shortAddr(addr: string) {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function MiniAppPublisherClient({
  initialContract = null,
  knownContracts = [],
}: MiniAppPublisherClientProps) {
  const { address: connectedAddress, isConnected, connector } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const { data: baseWalletClient } = useWalletClient({ chainId: BASE_CHAIN_ID });
  const basePublicClient = usePublicClient({ chainId: BASE_CHAIN_ID });
  const { isOnChain: isOnBase, switchToSweepChain: switchToBase } = useSweepChainSwitch(BASE_CHAIN_ID);

  const [draft, setDraft] = useState<FormDraft>(() => makeInitialDraft(initialContract));
  const [myApps, setMyApps] = useState<StudioMiniAppRecord[]>([]);
  const [activeSavedApp, setActiveSavedApp] = useState<StudioMiniAppRecord | null>(null);
  const [loadingApps, setLoadingApps] = useState(false);

  // Public D1 Mini Apps Directory
  const [directoryApps, setDirectoryApps] = useState<StudioMiniAppRecord[]>([]);
  const [directoryCategory, setDirectoryCategory] = useState<string>("all");
  const [directoryLoading, setDirectoryLoading] = useState(false);

  // Platform live status from Cloudflare Edge
  const [appsDomain, setAppsDomain] = useState<string>(getDisplayAppsBaseDomain());
  const [appsDomainConfigured, setAppsDomainConfigured] = useState<boolean>(isStudioAppsDomainConfigured());
  const [byodConfigured, setByodConfigured] = useState<boolean>(false);
  const [byodRequiresPro, setByodRequiresPro] = useState<boolean>(false);
  const [cnameTarget, setCnameTarget] = useState<string>(`fallback.${getDisplayAppsBaseDomain()}`);
  const [customDomainsUsed, setCustomDomainsUsed] = useState<number>(0);
  const [maxFreeCustomDomains, setMaxFreeCustomDomains] = useState<number>(MAX_FREE_CUSTOM_DOMAINS);
  const [builderUnlock, setBuilderUnlock] = useState<BuilderUnlockInfo>({
    enabled: false,
    priceUsdc: 0,
    recipient: null,
  });

  // Live slug check
  const [slugStatus, setSlugStatus] = useState<{
    checking: boolean;
    available: boolean | null;
    error: string | null;
  }>({ checking: false, available: null, error: null });

  // Canvas previews (client-side zero-cost data URLs)
  const [canvasIconPreview, setCanvasIconPreview] = useState<string>("");
  const [canvasHeroPreview, setCanvasHeroPreview] = useState<string>("");
  const [assetBusy, setAssetBusy] = useState<string | null>(null);
  const [assetNotice, setAssetNotice] = useState<string | null>(null);

  // Save / BYOD / Pro Unlock / Delete / Preflight states
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [customDomainInput, setCustomDomainInput] = useState("");
  const [domainBusy, setDomainBusy] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);
  const [domainNotice, setDomainNotice] = useState<string | null>(null);
  const [showByod, setShowByod] = useState(false);
  const [showFarcaster, setShowFarcaster] = useState(false);
  const [assocPasteText, setAssocPasteText] = useState("");

  const [previewTab, setPreviewTab] = useState<"app" | "social" | "pwa" | "head">("app");
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [preflightChecks, setPreflightChecks] = useState<PreflightItem[] | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const iconFileRef = useRef<HTMLInputElement>(null);
  const heroFileRef = useRef<HTMLInputElement>(null);

  // Apply seed contract if parent switches into Publish Mini App after deploying
  useEffect(() => {
    if (!initialContract?.contractAddress) return;
    setDraft((prev) => ({
      ...prev,
      appMode: prev.appMode === "links" ? "contract" : prev.appMode,
      chainId: initialContract.chainId,
      contractAddress: initialContract.contractAddress,
      moduleType: initialContract.moduleType,
      appName: initialContract.title ? initialContract.title.slice(0, 32) : prev.appName,
      subtitle: initialContract.subtitle ? initialContract.subtitle.slice(0, 30) : prev.subtitle,
      description: initialContract.subtitle ? initialContract.subtitle.slice(0, 170) : prev.description,
      theme: initialContract.theme || prev.theme,
      slug: prev.previousSlug ? prev.slug : slugifyName(initialContract.title || prev.slug) || prev.slug,
    }));
  }, [initialContract]);

  const loadMyApps = useCallback(async () => {
    setLoadingApps(true);
    try {
      const qs = connectedAddress ? `?owner=${encodeURIComponent(connectedAddress)}` : "";
      const resp = await fetch(`/studio-api/apps${qs}`, { cache: "no-store" });
      const data = (await resp.json()) as {
        success?: boolean;
        apps?: StudioMiniAppRecord[];
        appsDomain?: string;
        appsDomainConfigured?: boolean;
        byodConfigured?: boolean;
        byodRequiresPro?: boolean;
        cnameTarget?: string;
        customDomainsUsed?: number;
        maxFreeCustomDomains?: number;
        builderUnlock?: BuilderUnlockInfo;
      };
      if (data.appsDomain) setAppsDomain(data.appsDomain);
      if (typeof data.appsDomainConfigured === "boolean") setAppsDomainConfigured(data.appsDomainConfigured);
      if (typeof data.byodConfigured === "boolean") setByodConfigured(data.byodConfigured);
      if (typeof data.byodRequiresPro === "boolean") setByodRequiresPro(data.byodRequiresPro);
      if (data.cnameTarget) setCnameTarget(data.cnameTarget);
      if (typeof data.customDomainsUsed === "number") setCustomDomainsUsed(data.customDomainsUsed);
      if (typeof data.maxFreeCustomDomains === "number") setMaxFreeCustomDomains(data.maxFreeCustomDomains);
      if (data.builderUnlock) setBuilderUnlock(data.builderUnlock);
      if (data.success && Array.isArray(data.apps)) {
        setMyApps(data.apps);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingApps(false);
    }
  }, [connectedAddress]);

  const loadDirectory = useCallback(async () => {
    setDirectoryLoading(true);
    try {
      const qs = new URLSearchParams({ directory: "1", category: directoryCategory });
      const resp = await fetch(`/studio-api/apps?${qs.toString()}`, { cache: "no-store" });
      const data = (await resp.json()) as { success?: boolean; apps?: StudioMiniAppRecord[] };
      if (data.success && Array.isArray(data.apps)) {
        setDirectoryApps(data.apps);
      }
    } catch {
      // Non-fatal
    } finally {
      setDirectoryLoading(false);
    }
  }, [directoryCategory]);

  useEffect(() => {
    void loadMyApps();
  }, [loadMyApps]);

  // Clear stale loaded app ownership if user switches wallet accounts or disconnects
  useEffect(() => {
    if (!activeSavedApp) return;
    if (
      !connectedAddress ||
      activeSavedApp.ownerAddress.toLowerCase() !== connectedAddress.toLowerCase()
    ) {
      setActiveSavedApp(null);
      setConfirmDelete(false);
      setPreflightChecks(null);
      setDraft((prev) => ({
        ...prev,
        previousSlug: "",
        exclusiveBuilderUnlocked: false,
      }));
    }
  }, [connectedAddress, activeSavedApp]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  // Debounced live subdomain availability check against Cloudflare D1
  useEffect(() => {
    const clean = draft.slug.trim().toLowerCase();
    const localCheck = validateSlug(clean);
    if (!localCheck.ok) {
      setSlugStatus({ checking: false, available: false, error: localCheck.error });
      return;
    }
    let cancelled = false;
    setSlugStatus((prev) => ({ ...prev, checking: true }));
    const timer = window.setTimeout(async () => {
      try {
        const qs = new URLSearchParams({ slug: clean });
        if (connectedAddress) qs.set("owner", connectedAddress);
        if (draft.previousSlug) qs.set("currentSlug", draft.previousSlug);
        const resp = await fetch(`/studio-api/check-slug?${qs.toString()}`, { cache: "no-store" });
        const data = (await resp.json()) as {
          success?: boolean;
          available?: boolean;
          error?: string | null;
        };
        if (!cancelled) {
          setSlugStatus({
            checking: false,
            available: Boolean(data.available),
            error: data.error || null,
          });
        }
      } catch {
        if (!cancelled) setSlugStatus({ checking: false, available: null, error: null });
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [draft.slug, draft.previousSlug, connectedAddress]);

  const parsedTags = useMemo(
    () =>
      draft.tagsInput
        .split(/[,\s]+/)
        .map((t) => t.trim().toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 20))
        .filter(Boolean)
        .slice(0, 5),
    [draft.tagsInput],
  );

  const activeHostLabel = useMemo(() => {
    const cleanSlug = (draft.slug || "your-app").toLowerCase();
    if (activeSavedApp?.customDomain && activeSavedApp.customDomainStatus === "active") {
      return activeSavedApp.customDomain;
    }
    if (appsDomainConfigured) {
      return `${cleanSlug}.${appsDomain}`;
    }
    return `app.dustswap.wtf/m/${cleanSlug}`;
  }, [activeSavedApp, draft.slug, appsDomain, appsDomainConfigured]);

  const activeOriginUrl = useMemo(() => `https://${activeHostLabel}`, [activeHostLabel]);

  const activeManifestUrl = useMemo(() => {
    const cleanSlug = (draft.slug || "your-app").toLowerCase();
    if (activeSavedApp?.customDomain && activeSavedApp.customDomainStatus === "active") {
      return `https://${activeSavedApp.customDomain}/.well-known/farcaster.json`;
    }
    if (appsDomainConfigured) {
      return `https://${cleanSlug}.${appsDomain}/.well-known/farcaster.json`;
    }
    return `https://app.dustswap.wtf/.well-known/farcaster.json?slug=${encodeURIComponent(cleanSlug)}`;
  }, [activeSavedApp, draft.slug, appsDomain, appsDomainConfigured]);

  const activePwaUrl = useMemo(() => {
    const cleanSlug = (draft.slug || "your-app").toLowerCase();
    if (activeSavedApp?.customDomain && activeSavedApp.customDomainStatus === "active") {
      return `https://${activeSavedApp.customDomain}/manifest.json`;
    }
    if (appsDomainConfigured) {
      return `https://${cleanSlug}.${appsDomain}/manifest.json`;
    }
    return `https://app.dustswap.wtf/manifest.json?slug=${encodeURIComponent(cleanSlug)}`;
  }, [activeSavedApp, draft.slug, appsDomain, appsDomainConfigured]);

  const previewRecord: StudioMiniAppRecord = useMemo(() => {
    const assoc: FarcasterAccountAssociation | null =
      draft.fcHeader.trim() && draft.fcPayload.trim() && draft.fcSignature.trim()
        ? {
            header: draft.fcHeader.trim(),
            payload: draft.fcPayload.trim(),
            signature: draft.fcSignature.trim(),
          }
        : null;
    return {
      slug: (draft.slug || "your-app").toLowerCase(),
      ownerAddress: connectedAddress || "0x0000000000000000000000000000000000000000",
      appMode: draft.appMode,
      chainId: draft.chainId,
      contractAddress: isAddress(draft.contractAddress) ? getAddress(draft.contractAddress) : null,
      moduleType: draft.moduleType,
      appName: draft.appName.trim() || "My Base Web App",
      subtitle: draft.subtitle.trim(),
      tagline: draft.tagline.trim(),
      description: draft.description.trim(),
      primaryCategory: draft.primaryCategory,
      tags: parsedTags,
      buttonTitle: draft.buttonTitle.trim() || "Open App",
      theme: draft.theme,
      accentColor: draft.accentColor,
      splashBgColor: draft.splashBgColor,
      iconUrl: draft.iconUrl.trim() || canvasIconPreview || "",
      splashImageUrl: draft.splashImageUrl.trim() || draft.iconUrl.trim() || canvasIconPreview || "",
      heroImageUrl: draft.heroImageUrl.trim() || canvasHeroPreview || "",
      screenshotUrls: [],
      links: draft.links.filter((l) => l.label.trim() && l.url.trim()),
      extraContracts: draft.extraContracts,
      quickTipEnabled: draft.quickTipEnabled,
      quickTipRecipient: draft.quickTipRecipient.trim() || connectedAddress || null,
      baseAppId: draft.baseAppId.trim() || null,
      builderCode: sanitizeBuilderCode(draft.builderCode),
      builderCodeMode: draft.exclusiveBuilderUnlocked ? "exclusive" : "platform",
      exclusiveBuilderUnlocked: draft.exclusiveBuilderUnlocked,
      webhookUrl: draft.webhookUrl.trim() || null,
      fcAccountAssociation: assoc,
      noindex: draft.noindex,
      customDomain: activeSavedApp?.customDomain || null,
      cfHostnameId: activeSavedApp?.cfHostnameId || null,
      customDomainStatus: activeSavedApp?.customDomainStatus || "none",
      customDomainVerification: activeSavedApp?.customDomainVerification || {},
      interactionCount: activeSavedApp?.interactionCount || 0,
      published: true,
      createdAt: activeSavedApp?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [draft, parsedTags, connectedAddress, canvasIconPreview, canvasHeroPreview, activeSavedApp]);

  // Live client-side Canvas preview generation (zero server CPU!)
  useEffect(() => {
    let cancelled = false;
    const catLabel =
      STUDIO_APP_CATEGORIES.find((c) => c.id === draft.primaryCategory)?.label || "Onchain App";
    const timer = window.setTimeout(async () => {
      try {
        const [iconBlob, heroBlob] = await Promise.all([
          renderStudioIconPngBlob({
            appName: draft.appName || "My App",
            tagline: draft.tagline,
            theme: draft.theme,
            accentColor: draft.accentColor,
          }),
          renderStudioHeroPngBlob({
            appName: draft.appName || "My Base Web App",
            subtitle: draft.subtitle || draft.description,
            domainLabel: activeHostLabel,
            categoryLabel: catLabel,
            theme: draft.theme,
            accentColor: draft.accentColor,
          }),
        ]);
        if (cancelled) return;
        const nextIconUrl = URL.createObjectURL(iconBlob);
        const nextHeroUrl = URL.createObjectURL(heroBlob);
        setCanvasIconPreview((prev) => {
          if (prev.startsWith("blob:")) URL.revokeObjectURL(prev);
          return nextIconUrl;
        });
        setCanvasHeroPreview((prev) => {
          if (prev.startsWith("blob:")) URL.revokeObjectURL(prev);
          return nextHeroUrl;
        });
      } catch {
        // Canvas unavailable
      }
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    draft.appName,
    draft.subtitle,
    draft.tagline,
    draft.description,
    draft.primaryCategory,
    draft.theme,
    draft.accentColor,
    activeHostLabel,
  ]);

  const assocDecodedDomain = useMemo(
    () =>
      parseAccountAssociationDomain(
        draft.fcPayload.trim()
          ? { header: draft.fcHeader, payload: draft.fcPayload, signature: draft.fcSignature }
          : null,
      ),
    [draft.fcHeader, draft.fcPayload, draft.fcSignature],
  );

  const assetOriginUrl = useMemo(() => {
    if (activeSavedApp?.customDomain && activeSavedApp.customDomainStatus === "active") {
      return `https://${activeSavedApp.customDomain}`;
    }
    if (appsDomainConfigured) {
      return `https://${(draft.slug || "your-app").toLowerCase()}.${appsDomain}`;
    }
    return "https://app.dustswap.wtf";
  }, [activeSavedApp, draft.slug, appsDomain, appsDomainConfigured]);

  const livePwaManifestPreview = useMemo(() => {
    const manifestObj = buildPwaManifestJson(
      {
        ...previewRecord,
        iconUrl: draft.iconUrl.trim(),
      },
      activeOriginUrl,
    );
    return JSON.stringify(manifestObj, null, 2);
  }, [previewRecord, draft.iconUrl, activeOriginUrl]);

  const liveHeadSnippet = useMemo(() => {
    const fallbackIcon = `${assetOriginUrl}/studio-api/icon/${encodeURIComponent(previewRecord.slug)}`;
    const iconSrc = draft.iconUrl.trim() || fallbackIcon;
    const heroSrc = draft.heroImageUrl.trim() || `${assetOriginUrl}/og.png`;
    const desc = previewRecord.description || previewRecord.subtitle;
    const hasOptionalFarcaster = Boolean(
      draft.fcHeader.trim() && draft.fcPayload.trim() && draft.fcSignature.trim(),
    );
    const lines = [
      `<title>${previewRecord.appName}${previewRecord.tagline ? ` — ${previewRecord.tagline}` : ""}</title>`,
      `<meta name="description" content="${desc}" />`,
      `<meta name="theme-color" content="${draft.accentColor}" />`,
      `<link rel="canonical" href="${activeOriginUrl}" />`,
      `<link rel="manifest" href="${appsDomainConfigured || (activeSavedApp?.customDomain && activeSavedApp.customDomainStatus === "active") ? "/manifest.json" : `/manifest.json?slug=${encodeURIComponent(previewRecord.slug)}`}" />`,
      `<link rel="icon" href="${iconSrc}" />`,
      `<link rel="apple-touch-icon" href="${iconSrc}" />`,
      draft.baseAppId.trim()
        ? `<meta name="base:app_id" content="${draft.baseAppId.trim()}" />`
        : `<!-- Paste your base:app_id from base.dev to emit <meta name="base:app_id" /> -->`,
      `<meta property="og:title" content="${previewRecord.appName}" />`,
      `<meta property="og:description" content="${desc}" />`,
      `<meta property="og:image" content="${heroSrc}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
    ];
    if (hasOptionalFarcaster) {
      const embed = buildFcMiniAppEmbed(
        { ...previewRecord, iconUrl: iconSrc, heroImageUrl: heroSrc },
        activeOriginUrl,
      );
      lines.push(`<meta name="fc:miniapp" content='${embed}' />`);
    }
    return lines.join("\n");
  }, [previewRecord, draft.baseAppId, draft.iconUrl, draft.heroImageUrl, draft.accentColor, draft.fcHeader, draft.fcPayload, draft.fcSignature, activeOriginUrl, assetOriginUrl, appsDomainConfigured, activeSavedApp]);

  const copyValue = (key: string, text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    }).catch(() => {});
  };

  const getWalletRequest = useCallback(async (): Promise<WalletRpcRequest | null> => {
    const provider = await connector?.getProvider?.().catch(() => null);
    if (provider && typeof (provider as { request?: unknown }).request === "function") {
      return (args) => (provider as { request: WalletRpcRequest }).request(args);
    }
    if (baseWalletClient && typeof baseWalletClient.request === "function") {
      return (args) =>
        (baseWalletClient as unknown as { request: WalletRpcRequest }).request(args);
    }
    return null;
  }, [connector, baseWalletClient]);

  const signEdgeAction = async (
    action:
      | "save_app"
      | "upload_asset"
      | "connect_domain"
      | "remove_domain"
      | "delete_app"
      | "unlock_builder_code",
    slug: string,
    detail?: string,
  ) => {
    if (!connectedAddress) throw new Error("Connect your wallet first.");
    const issuedAt = Math.floor(Date.now() / 1000);
    const message = buildMiniAppAuthMessage({
      action,
      ownerAddress: connectedAddress,
      slug,
      issuedAt,
      detail,
    });
    const signature = await signMessageAsync({ message });
    return { ownerAddress: connectedAddress, issuedAt, signature };
  };

  const uploadBlobToR2 = async (
    kind: "icon" | "hero",
    blob: Blob,
    auth: { ownerAddress: string; issuedAt: number; signature: string },
    slug: string,
    authDetail?: "bundle",
  ): Promise<string> => {
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("slug", slug);
    fd.append("ownerAddress", auth.ownerAddress);
    fd.append("issuedAt", String(auth.issuedAt));
    fd.append("signature", auth.signature);
    if (authDetail) fd.append("authDetail", authDetail);
    fd.append("file", new File([blob], `${kind}.png`, { type: blob.type || "image/png" }));
    const resp = await fetch("/studio-api/upload", { method: "POST", body: fd });
    const data = (await resp.json()) as { success?: boolean; url?: string; error?: string };
    if (!resp.ok || !data.success || !data.url) {
      throw new Error(data.error || `Failed to upload ${kind} PNG.`);
    }
    return data.url;
  };

  const handleGenerateAndUploadAssets = async () => {
    const slugCheck = validateSlug(draft.slug);
    if (!slugCheck.ok) {
      setSaveError(slugCheck.error);
      return;
    }
    if (!connectedAddress) {
      setSaveError("Connect your wallet to upload images.");
      return;
    }
    setAssetBusy("Generating icon and cover…");
    setAssetNotice(null);
    setSaveError(null);
    try {
      const catLabel =
        STUDIO_APP_CATEGORIES.find((c) => c.id === draft.primaryCategory)?.label || "Onchain App";
      const [iconBlob, heroBlob] = await Promise.all([
        renderStudioIconPngBlob({
          appName: draft.appName || "My App",
          tagline: draft.tagline,
          theme: draft.theme,
          accentColor: draft.accentColor,
        }),
        renderStudioHeroPngBlob({
          appName: draft.appName || "My Base Web App",
          subtitle: draft.subtitle || draft.description,
          domainLabel: activeHostLabel,
          categoryLabel: catLabel,
          theme: draft.theme,
          accentColor: draft.accentColor,
        }),
      ]);

      setAssetBusy("Sign once to upload Icon + Hero PNGs…");
      const bundleAuth = await signEdgeAction("upload_asset", slugCheck.slug, "bundle");
      const [iconUrl, heroUrl] = await Promise.all([
        uploadBlobToR2("icon", iconBlob, bundleAuth, slugCheck.slug, "bundle"),
        uploadBlobToR2("hero", heroBlob, bundleAuth, slugCheck.slug, "bundle"),
      ]);

      setDraft((prev) => ({
        ...prev,
        iconUrl,
        splashImageUrl: iconUrl,
        heroImageUrl: heroUrl,
      }));
      setAssetNotice("Icon and cover image saved.");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Asset generation/upload failed.");
    } finally {
      setAssetBusy(null);
    }
  };

  const handleCustomFileSelected = async (kind: "icon" | "hero", file: File | null) => {
    if (!file) return;
    const slugCheck = validateSlug(draft.slug);
    if (!slugCheck.ok) {
      setSaveError(slugCheck.error);
      return;
    }
    if (!connectedAddress) {
      setSaveError("Connect your wallet to upload custom images.");
      return;
    }
    setAssetBusy(`Cropping & compressing ${kind === "icon" ? "1024×1024 Icon" : "1200×630 Hero"}…`);
    setAssetNotice(null);
    setSaveError(null);
    try {
      const targetW = kind === "icon" ? 1024 : 1200;
      const targetH = kind === "icon" ? 1024 : 630;
      const { blob } = await resizeImageFileToPngOrJpegBlob(file, targetW, targetH);
      const auth = await signEdgeAction("upload_asset", slugCheck.slug, kind);
      const url = await uploadBlobToR2(kind, blob, auth, slugCheck.slug);
      setDraft((prev) =>
        kind === "icon"
          ? { ...prev, iconUrl: url, splashImageUrl: url }
          : { ...prev, heroImageUrl: url },
      );
      setAssetNotice(`Saved custom ${kind === "icon" ? "icon" : "cover"} (${Math.round(blob.size / 1024)} KB).`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to upload custom image.");
    } finally {
      setAssetBusy(null);
    }
  };

  const handleSaveMiniApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectedAddress || saving) return;
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    try {
      const slugCheck = validateSlug(draft.slug);
      if (!slugCheck.ok) throw new Error(slugCheck.error);
      if (draft.appMode === "contract" && !isAddress(draft.contractAddress)) {
        throw new Error("Select or paste a deployed Studio contract address, or switch to Creator Hub / Links mode.");
      }

      const auth = await signEdgeAction("save_app", slugCheck.slug);
      const fcAccountAssociation =
        draft.fcHeader.trim() || draft.fcPayload.trim() || draft.fcSignature.trim()
          ? {
              header: draft.fcHeader.trim(),
              payload: draft.fcPayload.trim(),
              signature: draft.fcSignature.trim(),
            }
          : null;

      const normalizedLinks = draft.links
        .map((l) => {
          const label = l.label.trim();
          let url = l.url.trim();
          if (url && !/^https?:\/\//i.test(url)) {
            url = `https://${url}`;
          }
          return { ...l, label, url };
        })
        .filter((l) => l.label.length > 0 && l.url.length > 8);

      const resp = await fetch("/studio-api/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...auth,
          slug: slugCheck.slug,
          previousSlug: draft.previousSlug || undefined,
          appMode: draft.appMode,
          chainId: draft.chainId,
          contractAddress: draft.appMode === "links" ? null : (draft.contractAddress.trim() || null),
          moduleType: draft.appMode === "links" ? null : draft.moduleType,
          appName: draft.appName.trim(),
          subtitle: draft.subtitle.trim(),
          tagline: draft.tagline.trim(),
          description: draft.description.trim(),
          primaryCategory: draft.primaryCategory,
          tags: parsedTags,
          buttonTitle: draft.buttonTitle.trim() || "Open App",
          theme: draft.theme,
          accentColor: draft.accentColor,
          splashBgColor: draft.splashBgColor,
          iconUrl: draft.iconUrl.trim(),
          splashImageUrl: draft.splashImageUrl.trim() || draft.iconUrl.trim(),
          heroImageUrl: draft.heroImageUrl.trim(),
          links: normalizedLinks,
          extraContracts: draft.appMode === "hub" ? draft.extraContracts : [],
          quickTipEnabled: draft.quickTipEnabled,
          quickTipRecipient: draft.quickTipRecipient.trim() || connectedAddress,
          baseAppId: draft.baseAppId.trim() || null,
          builderCode: draft.builderCode.trim() || null,
          webhookUrl: draft.webhookUrl.trim() || null,
          fcAccountAssociation,
          noindex: draft.noindex,
          published: true,
        }),
      });
      const data = (await resp.json()) as {
        success?: boolean;
        app?: StudioMiniAppRecord;
        error?: string;
      };
      if (!resp.ok || !data.success || !data.app) {
        throw new Error(data.error || "Failed to publish web app.");
      }

      setActiveSavedApp(data.app);
      setDraft((prev) => ({
        ...prev,
        slug: data.app!.slug,
        previousSlug: data.app!.slug,
        exclusiveBuilderUnlocked: data.app!.exclusiveBuilderUnlocked,
      }));
      setSaveNotice(`Published "${data.app.appName}" live! Copy your URL into base.dev to verify.`);
      void loadMyApps();
      void loadDirectory();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to publish web app.");
    } finally {
      setSaving(false);
    }
  };

  const handleUnlockProBuilderCode = async () => {
    if (!connectedAddress || !activeSavedApp || !builderUnlock.enabled || !builderUnlock.recipient || unlockBusy) {
      return;
    }
    setUnlockBusy(true);
    setSaveError(null);
    setSaveNotice(null);
    try {
      if (!isOnBase) {
        const switched = await switchToBase();
        if (!switched) throw new Error("Switch your wallet to Base to complete Pro unlock.");
      }
      const usdcUnits = parseUnits(String(builderUnlock.priceUsdc), 6);
      const data = encodeFunctionData({
        abi: ERC20_TRANSFER_ABI,
        functionName: "transfer",
        args: [getAddress(builderUnlock.recipient), usdcUnits],
      });
      const walletRequest = await getWalletRequest();
      // Payment tx itself silently attaches DustSwap platform attribution
      const { txHash } = await sendAttributedTxAndWait({
        chainId: BASE_CHAIN_ID,
        account: getAddress(connectedAddress),
        to: BASE_USDC_ADDRESS,
        data,
        value: 0n,
        walletClient: baseWalletClient,
        walletRequest,
        publicClient: basePublicClient,
      });

      const auth = await signEdgeAction("unlock_builder_code", activeSavedApp.slug, txHash.toLowerCase());
      const resp = await fetch("/studio-api/unlock-builder-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...auth,
          slug: activeSavedApp.slug,
          txHash,
          builderCode: draft.builderCode.trim() || undefined,
        }),
      });
      const resData = (await resp.json()) as {
        success?: boolean;
        app?: StudioMiniAppRecord;
        error?: string;
      };
      if (!resp.ok || !resData.success || !resData.app) {
        throw new Error(resData.error || "Payment confirmed, but Pro unlock verification failed.");
      }

      setActiveSavedApp(resData.app);
      setDraft((prev) => ({ ...prev, exclusiveBuilderUnlocked: true }));
      setSaveNotice("Pro Builder Attribution unlocked! Your own Base Builder Code is now active on all transactions in your app.");
      void loadMyApps();
    } catch (err) {
      if (isUserRejectedRequest(err)) {
        setSaveError("Pro unlock cancelled in wallet.");
      } else {
        setSaveError(err instanceof Error ? err.message : "Pro unlock failed.");
      }
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleDeleteMiniApp = async () => {
    if (!connectedAddress || !activeSavedApp || deleting) return;
    setDeleting(true);
    setSaveError(null);
    try {
      const auth = await signEdgeAction("delete_app", activeSavedApp.slug);
      const resp = await fetch("/studio-api/apps", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...auth, slug: activeSavedApp.slug }),
      });
      const data = (await resp.json()) as { success?: boolean; error?: string };
      if (!resp.ok || !data.success) {
        throw new Error(data.error || "Failed to delete web app.");
      }
      setActiveSavedApp(null);
      setConfirmDelete(false);
      setDraft(makeInitialDraft(null));
      setPreflightChecks(null);
      setSaveNotice("Web app deleted and link released.");
      void loadMyApps();
      void loadDirectory();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to delete web app.");
    } finally {
      setDeleting(false);
    }
  };

  const handleConnectCustomDomain = async () => {
    if (!connectedAddress || !activeSavedApp || domainBusy) return;
    setDomainBusy(true);
    setDomainError(null);
    setDomainNotice(null);
    try {
      const cleanDomain = customDomainInput.trim().toLowerCase();
      if (!cleanDomain) throw new Error("Enter your custom domain (e.g. app.mybrand.com).");
      const auth = await signEdgeAction("connect_domain", activeSavedApp.slug, cleanDomain);
      const resp = await fetch("/studio-api/custom-domain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...auth,
          slug: activeSavedApp.slug,
          customDomain: cleanDomain,
        }),
      });
      const data = (await resp.json()) as {
        success?: boolean;
        app?: StudioMiniAppRecord;
        error?: string;
        customDomainsUsed?: number;
      };
      if (!resp.ok || !data.success || !data.app) {
        throw new Error(data.error || "Could not attach custom domain.");
      }
      setActiveSavedApp(data.app);
      if (typeof data.customDomainsUsed === "number") setCustomDomainsUsed(data.customDomainsUsed);
      setDomainNotice("Custom domain registered! Add the DNS records below at your registrar, then click Check DNS & SSL.");
      void loadMyApps();
    } catch (err) {
      setDomainError(err instanceof Error ? err.message : "Failed to register custom domain.");
    } finally {
      setDomainBusy(false);
    }
  };

  const handlePollCustomDomain = async () => {
    if (!activeSavedApp || domainBusy) return;
    setDomainBusy(true);
    setDomainError(null);
    try {
      const resp = await fetch(
        `/studio-api/custom-domain?slug=${encodeURIComponent(activeSavedApp.slug)}`,
        { cache: "no-store" },
      );
      const data = (await resp.json()) as {
        success?: boolean;
        app?: StudioMiniAppRecord;
        error?: string;
      };
      if (!resp.ok || !data.success || !data.app) {
        throw new Error(data.error || "Could not refresh custom domain status.");
      }
      setActiveSavedApp(data.app);
      setDomainNotice(
        data.app.customDomainStatus === "active"
          ? `SSL is Active! ${data.app.customDomain} is live.`
          : `Status updated: ${data.app.customDomainStatus.replace("_", " ")}`,
      );
      void loadMyApps();
    } catch (err) {
      setDomainError(err instanceof Error ? err.message : "Failed to poll status.");
    } finally {
      setDomainBusy(false);
    }
  };

  const handleRemoveCustomDomain = async () => {
    if (!connectedAddress || !activeSavedApp || domainBusy) return;
    setDomainBusy(true);
    setDomainError(null);
    try {
      const auth = await signEdgeAction("remove_domain", activeSavedApp.slug);
      const resp = await fetch("/studio-api/custom-domain", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...auth, slug: activeSavedApp.slug }),
      });
      const data = (await resp.json()) as { success?: boolean; app?: StudioMiniAppRecord; error?: string };
      if (!resp.ok || !data.success || !data.app) {
        throw new Error(data.error || "Could not disconnect custom domain.");
      }
      setActiveSavedApp(data.app);
      setCustomDomainInput("");
      setDomainNotice("Custom domain disconnected and free slot released.");
      void loadMyApps();
    } catch (err) {
      setDomainError(err instanceof Error ? err.message : "Failed to disconnect domain.");
    } finally {
      setDomainBusy(false);
    }
  };

  const handleRunPreflight = async () => {
    const targetSlug = activeSavedApp?.slug || draft.slug.trim().toLowerCase();
    if (!targetSlug) return;
    setPreflightBusy(true);
    setSaveError(null);
    try {
      const resp = await fetch("/studio-api/preflight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: targetSlug }),
      });
      const data = (await resp.json()) as {
        success?: boolean;
        checks?: PreflightItem[];
        error?: string;
      };
      if (!resp.ok || !data.success || !data.checks) {
        throw new Error(data.error || "Save & publish first to run preflight checks.");
      }
      setPreflightChecks(data.checks);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Preflight failed.");
    } finally {
      setPreflightBusy(false);
    }
  };

  const handleSmartPasteAssoc = (raw: string) => {
    setAssocPasteText(raw);
    try {
      const parsed = JSON.parse(raw) as {
        accountAssociation?: FarcasterAccountAssociation;
        header?: string;
        payload?: string;
        signature?: string;
      };
      const target = parsed.accountAssociation || parsed;
      if (target.header && target.payload && target.signature) {
        setDraft((prev) => ({
          ...prev,
          fcHeader: String(target.header),
          fcPayload: String(target.payload),
          fcSignature: String(target.signature),
        }));
      }
    } catch {
      // Wait for complete JSON
    }
  };

  const runtimeDomainEnv = useMemo(
    () => ({ STUDIO_APPS_DOMAIN: appsDomainConfigured ? appsDomain : "" }),
    [appsDomainConfigured, appsDomain],
  );

  const previewHref = activeSavedApp
    ? activeSavedApp.customDomain && activeSavedApp.customDomainStatus === "active"
      ? `https://${activeSavedApp.customDomain}`
      : appsDomainConfigured
        ? buildCanonicalAppOrigin(activeSavedApp, undefined, runtimeDomainEnv)
        : `/m/${encodeURIComponent(activeSavedApp.slug)}`
    : null;

  const qrUrl = activeSavedApp
    ? activeSavedApp.customDomain && activeSavedApp.customDomainStatus === "active"
      ? `https://${activeSavedApp.customDomain}`
      : appsDomainConfigured
        ? buildCanonicalAppOrigin(activeSavedApp, undefined, runtimeDomainEnv)
        : `${typeof window !== "undefined" ? window.location.origin : "https://app.dustswap.wtf"}/m/${encodeURIComponent(activeSavedApp.slug)}`
    : activeOriginUrl;

  const shareText = `Check out "${previewRecord.appName}" — built live on Base:`;
  const xShareUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(qrUrl)}`;

  return (
    <div className="mt-5 space-y-5">
      {/* Top Bar: Web App Publisher + My Published Apps */}
      <section className="rounded-[22px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-4 shadow-[var(--ds-shadow-card)] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[var(--ds-bg-soft)] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ds-accent)]">
                Web App Publisher
              </span>
              {appsDomainConfigured && (
                <span className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-2.5 py-0.5 font-mono text-[10.5px] text-[var(--ds-text-secondary)]">
                  *.{appsDomain}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[13.5px] text-[var(--ds-text-secondary)]">
              Publish a standard web app ready for Base Dashboard (<code className="font-mono text-[12px]">base.dev</code>) — works natively in Coinbase Wallet, Base Account, and every browser.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveSavedApp(null);
              setConfirmDelete(false);
              setDraft(makeInitialDraft(null));
              setPreflightChecks(null);
              setSaveNotice(null);
              setSaveError(null);
            }}
            className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-full border border-[var(--ds-border-strong)] bg-[var(--ds-bg-app)] px-4 py-1.5 text-[12.5px] font-semibold text-[var(--ds-text-primary)] hover:border-[var(--ds-accent)] hover:text-[var(--ds-accent)]"
          >
            + New App
          </button>
        </div>

        {/* Starter Presets */}
        <div className="mt-3.5 border-t border-[var(--ds-border-soft)] pt-3.5">
          <div className="mb-2 font-mono text-[10.5px] uppercase tracking-wider text-[var(--ds-text-muted)]">
            Templates
          </div>
          <div className="flex flex-wrap gap-2">
            {APP_BLUEPRINTS.map((bp) => (
              <button
                key={bp.id}
                type="button"
                onClick={() => {
                  setDraft((prev) => ({
                    ...prev,
                    ...bp.patch,
                    slug: prev.previousSlug ? prev.slug : slugifyName(bp.patch.appName || prev.slug) || prev.slug,
                  }));
                  setSaveNotice(`Loaded "${bp.label}" template.`);
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1 text-[12px] font-semibold text-[var(--ds-text-secondary)] transition-colors hover:border-[var(--ds-accent)] hover:bg-[var(--ds-bg-soft)] hover:text-[var(--ds-accent)]"
              >
                <span>{bp.label}</span>
                <span className="rounded-full bg-[var(--ds-bg-muted)] px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[var(--ds-text-muted)]">
                  {bp.badge}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Saved Apps Selector */}
        {isConnected && (
          <div className="mt-3.5 border-t border-[var(--ds-border-soft)] pt-3.5">
            <div className="mb-2 flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
              <span>Your Published Web Apps ({myApps.length}/{MAX_APPS_PER_WALLET})</span>
              {loadingApps && <span>Syncing…</span>}
            </div>
            {myApps.length === 0 ? (
              <p className="text-[12.5px] text-[var(--ds-text-muted)]">
                No published web apps for {shortAddr(connectedAddress || "")} yet. Pick a template above or configure below to go live.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {myApps.map((app) => {
                  const selected = activeSavedApp?.slug === app.slug;
                  return (
                    <button
                      key={app.slug}
                      type="button"
                      onClick={() => {
                        setActiveSavedApp(app);
                        setConfirmDelete(false);
                        setDraft(recordToDraft(app));
                        setCustomDomainInput(app.customDomain || "");
                        setPreflightChecks(null);
                        setSaveError(null);
                        setSaveNotice(null);
                      }}
                      className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition-all ${
                        selected
                          ? "border-[var(--ds-accent)] bg-[var(--ds-accent)] text-white"
                          : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-primary)] hover:border-[var(--ds-accent)]"
                      }`}
                    >
                      <span>{app.appName}</span>
                      <span className="font-mono text-[10.5px] opacity-80">
                        {app.customDomain && app.customDomainStatus === "active"
                          ? app.customDomain
                          : appsDomainConfigured
                            ? `${app.slug}.${appsDomain}`
                            : `/m/${app.slug}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Main 2-Column Publisher Workbench */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-start">
        <form onSubmit={(e) => void handleSaveMiniApp(e)} className="min-w-0 space-y-5">
          {/* STEP 1: App Mode & Custom Link / Domain */}
          <section className="rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-5 shadow-[var(--ds-shadow-card)] sm:p-6">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-accent)]">
              Step 1 · App Mode &amp; Custom Domain
            </div>
            <h2 className="editorial-heading mt-0.5 text-[25px] font-semibold text-[var(--ds-text-primary)]">
              Choose your app format &amp; link
            </h2>

            {/* 3 App Modes */}
            <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
              {(
                [
                  {
                    id: "contract",
                    title: "Contract Web App",
                    desc: "Wrap any Studio contract into a branded Base web app.",
                  },
                  {
                    id: "hub",
                    title: "Creator Onchain Hub",
                    desc: "Custom Links + up to 4 pinned Studio contracts.",
                  },
                  {
                    id: "links",
                    title: "Links & Base.dev App",
                    desc: "Custom Links + direct onchain Tip/GM (no deploy needed).",
                  },
                ] as const
              ).map((m) => {
                const active = draft.appMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, appMode: m.id }))}
                    className={`rounded-[16px] border p-3.5 text-left transition-all ${
                      active
                        ? "border-[var(--ds-accent)] bg-[var(--ds-bg-soft)] shadow-[0_2px_0_var(--ds-accent)]"
                        : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] hover:border-[var(--ds-border-strong)]"
                    }`}
                  >
                    <div className="text-[13px] font-bold text-[var(--ds-text-primary)]">{m.title}</div>
                    <p className="mt-1 text-[11.5px] leading-snug text-[var(--ds-text-secondary)]">{m.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Free Instant App Link / Subdomain */}
            <div className="mt-5">
              <label className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                <span>{appsDomainConfigured ? "App Subdomain" : "App Link"}</span>
                <span className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                  {appsDomainConfigured ? "HTTPS active" : byodConfigured ? "Live HTTPS · Custom domain below" : "Live HTTPS"}
                </span>
              </label>
              <div className="flex flex-col overflow-hidden rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] focus-within:border-[var(--ds-accent)] sm:flex-row">
                <span className="flex items-center border-b border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] px-3 py-2 font-mono text-[12px] text-[var(--ds-text-muted)] sm:border-b-0 sm:border-r">
                  {appsDomainConfigured ? "https://" : "https://app.dustswap.wtf/m/"}
                </span>
                <input
                  type="text"
                  required
                  maxLength={32}
                  value={draft.slug}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""),
                    }))
                  }
                  placeholder="based-gm"
                  className="min-w-0 flex-1 bg-transparent px-3 py-2.5 font-mono text-[14px] font-semibold text-[var(--ds-text-primary)] focus:outline-none"
                />
                {appsDomainConfigured && (
                  <span className="flex items-center border-t border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] px-3 py-2 font-mono text-[12px] font-semibold text-[var(--ds-text-secondary)] sm:border-l sm:border-t-0">
                    .{appsDomain}
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11.5px]">
                {slugStatus.checking ? (
                  <span className="font-mono text-[var(--ds-text-muted)]">Checking availability…</span>
                ) : slugStatus.available ? (
                  <span className="font-semibold text-[var(--ds-success-text)]">
                    ✓ {activeOriginUrl} is available
                  </span>
                ) : slugStatus.error ? (
                  <span className="font-medium text-[#B42318] dark:text-[#FCA5A5]">{slugStatus.error}</span>
                ) : (
                  <span className="text-[var(--ds-text-muted)]">3–32 lowercase letters, numbers, or hyphens</span>
                )}
              </div>
            </div>

            {/* Custom Domain (shown when enabled or already connected to this app) */}
            {(byodConfigured || activeSavedApp?.customDomain) && (
            <div className="mt-4 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-3.5">
              <button
                type="button"
                onClick={() => setShowByod((v) => !v)}
                className="flex w-full items-center justify-between gap-2 text-left"
              >
                <div>
                  <span className="text-[13px] font-bold text-[var(--ds-text-primary)]">
                    Custom Domain {byodRequiresPro ? "(Studio Pro)" : "(Optional)"}
                  </span>
                  <span className="mt-0.5 block font-mono text-[11px] text-[var(--ds-text-muted)]">
                    Automatic HTTPS · {Math.max(0, maxFreeCustomDomains - customDomainsUsed)} slots available
                  </span>
                </div>
                <span className="font-mono text-[12px] font-semibold text-[var(--ds-accent)]">
                  {showByod ? "Hide ▲" : "Connect Domain ▼"}
                </span>
              </button>

              {showByod && (
                <div className="mt-3.5 space-y-3 border-t border-[var(--ds-border-soft)] pt-3.5">
                  {!activeSavedApp ? (
                    <p className="text-[12.5px] text-[var(--ds-text-secondary)]">
                      Publish your app first, then attach your own domain such as <code className="font-mono">app.yourbrand.com</code>.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          value={customDomainInput}
                          onChange={(e) => setCustomDomainInput(e.target.value)}
                          placeholder="app.yourdomain.com"
                          className="min-w-0 flex-1 rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-2 font-mono text-[13px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={
                            domainBusy ||
                            !isConnected ||
                            !byodConfigured ||
                            (byodRequiresPro && !activeSavedApp.exclusiveBuilderUnlocked)
                          }
                          onClick={() => void handleConnectCustomDomain()}
                          className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-[12px] bg-[var(--ds-accent)] px-4 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50"
                        >
                          {domainBusy
                            ? "Working…"
                            : byodRequiresPro && !activeSavedApp.exclusiveBuilderUnlocked
                              ? "Pro Required"
                              : "Attach Domain"}
                        </button>
                      </div>

                      {activeSavedApp.customDomain && (
                        <div className="space-y-2.5 rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[12.5px] font-bold text-[var(--ds-text-primary)]">
                              {activeSavedApp.customDomain}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-semibold uppercase ${
                                activeSavedApp.customDomainStatus === "active"
                                  ? "bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]"
                                  : "bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                              }`}
                            >
                              {activeSavedApp.customDomainStatus.replace("_", " ")}
                            </span>
                          </div>

                          <div className="space-y-1.5 font-mono text-[11px] text-[var(--ds-text-secondary)]">
                            <div className="flex items-center justify-between gap-2 rounded-[9px] bg-[var(--ds-bg-app)] px-2.5 py-1.5">
                              <span className="truncate">
                                <strong>CNAME</strong> → {activeSavedApp.customDomainVerification.cnameTarget || cnameTarget}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  copyValue(
                                    "cname",
                                    activeSavedApp.customDomainVerification.cnameTarget || cnameTarget,
                                  )
                                }
                                className="shrink-0 font-semibold text-[var(--ds-accent)]"
                              >
                                {copiedKey === "cname" ? "Copied" : "Copy"}
                              </button>
                            </div>

                            {activeSavedApp.customDomainVerification.txtName && (
                              <div className="rounded-[9px] bg-[var(--ds-bg-app)] px-2.5 py-1.5">
                                <div className="break-all">
                                  <strong>TXT Host:</strong> {activeSavedApp.customDomainVerification.txtName}
                                </div>
                                <div className="mt-0.5 break-all">
                                  <strong>TXT Value:</strong> {activeSavedApp.customDomainVerification.txtValue}
                                </div>
                              </div>
                            )}

                            {activeSavedApp.customDomainVerification.dcvTxtName && (
                              <div className="rounded-[9px] bg-[var(--ds-bg-app)] px-2.5 py-1.5">
                                <div className="break-all">
                                  <strong>SSL DCV TXT:</strong> {activeSavedApp.customDomainVerification.dcvTxtName}
                                </div>
                                <div className="mt-0.5 break-all">
                                  <strong>Value:</strong> {activeSavedApp.customDomainVerification.dcvTxtValue}
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              disabled={domainBusy}
                              onClick={() => void handlePollCustomDomain()}
                              className="rounded-[10px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-app)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ds-text-primary)] hover:border-[var(--ds-accent)]"
                            >
                              Check DNS &amp; SSL
                            </button>
                            <button
                              type="button"
                              disabled={domainBusy}
                              onClick={() => void handleRemoveCustomDomain()}
                              className="rounded-[10px] border border-[#F5C2C7] px-3 py-1.5 text-[12px] font-semibold text-[#B42318] dark:border-[#5C2328] dark:text-[#FCA5A5]"
                            >
                              Disconnect Domain
                            </button>
                          </div>
                        </div>
                      )}

                      {domainError && (
                        <p className="text-[12px] font-medium text-[#B42318] dark:text-[#FCA5A5]">{domainError}</p>
                      )}
                      {domainNotice && (
                        <p className="text-[12px] font-medium text-[var(--ds-success-text)]">{domainNotice}</p>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
            )}
          </section>

          {/* STEP 2: Contract Attachment, Identity, Visual Assets & Custom Links */}
          <section className="rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-5 shadow-[var(--ds-shadow-card)] sm:p-6">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-accent)]">
              Step 2 · App Details, Icons &amp; Links
            </div>
            <h2 className="editorial-heading mt-0.5 text-[25px] font-semibold text-[var(--ds-text-primary)]">
              Configure your Base Web App
            </h2>

            {/* Attached Primary & Extra Pinned Contracts (Contract & Hub modes) */}
            {(draft.appMode === "contract" || draft.appMode === "hub") && (
              <div className="mt-4 space-y-3 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] font-bold text-[var(--ds-text-primary)]">
                    Studio Contract {draft.appMode === "hub" ? "(Optional)" : "(Required)"}
                  </span>
                </div>

                {knownContracts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {knownContracts.slice(0, 6).map((c) => (
                      <button
                        key={`${c.chainId}:${c.contractAddress}`}
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            chainId: c.chainId,
                            contractAddress: c.contractAddress,
                            moduleType: c.moduleType,
                            appName: c.title ? c.title.slice(0, 32) : p.appName,
                          }))
                        }
                        className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-1 font-mono text-[11px] text-[var(--ds-text-secondary)] hover:border-[var(--ds-accent)] hover:text-[var(--ds-accent)]"
                      >
                        {c.title || c.moduleType} ({shortAddr(c.contractAddress)})
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid gap-2.5 sm:grid-cols-[135px_135px_1fr]">
                  <select
                    value={draft.chainId}
                    onChange={(e) => setDraft((p) => ({ ...p, chainId: Number(e.target.value) }))}
                    className="rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-2 text-[13px] text-[var(--ds-text-primary)]"
                  >
                    {SWEEP_CHAINS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={draft.moduleType}
                    onChange={(e) => setDraft((p) => ({ ...p, moduleType: e.target.value as StudioModuleType }))}
                    className="rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-2 text-[13px] text-[var(--ds-text-primary)]"
                  >
                    {STUDIO_MODULES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.shortLabel}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={draft.contractAddress}
                    onChange={(e) => setDraft((p) => ({ ...p, contractAddress: e.target.value }))}
                    placeholder="0x... deployed contract address"
                    className="min-w-0 rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-2 font-mono text-[12.5px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>

                {/* Extra Pinned Contracts in Hub Mode (up to 3 additional modules!) */}
                {draft.appMode === "hub" && (
                  <div className="border-t border-[var(--ds-border-soft)] pt-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                        Extra Pinned Modules ({draft.extraContracts.length}/3)
                      </span>
                      {draft.extraContracts.length < 3 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              extraContracts: [
                                ...p.extraContracts,
                                { chainId: p.chainId, contractAddress: "", moduleType: "tipjar", label: "" },
                              ],
                            }))
                          }
                          className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ds-accent)]"
                        >
                          + Pin Contract
                        </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {draft.extraContracts.map((ec, idx) => (
                        <div key={idx} className="grid gap-2 sm:grid-cols-[115px_1fr_1.3fr_auto]">
                          <select
                            value={ec.moduleType}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                extraContracts: p.extraContracts.map((item, i) =>
                                  i === idx ? { ...item, moduleType: e.target.value as StudioModuleType } : item,
                                ),
                              }))
                            }
                            className="rounded-[10px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2 py-1.5 text-[12px]"
                          >
                            {STUDIO_MODULES.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.shortLabel}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            maxLength={40}
                            placeholder="Tab label (e.g. Tip Jar)"
                            value={ec.label || ""}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                extraContracts: p.extraContracts.map((item, i) =>
                                  i === idx ? { ...item, label: e.target.value } : item,
                                ),
                              }))
                            }
                            className="rounded-[10px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-1.5 text-[12px]"
                          />
                          <input
                            type="text"
                            placeholder="0x... contract address"
                            value={ec.contractAddress}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                extraContracts: p.extraContracts.map((item, i) =>
                                  i === idx ? { ...item, contractAddress: e.target.value } : item,
                                ),
                              }))
                            }
                            className="rounded-[10px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-1.5 font-mono text-[11.5px]"
                          />
                          <button
                            type="button"
                            aria-label="Remove pinned contract"
                            onClick={() =>
                              setDraft((p) => ({
                                ...p,
                                extraContracts: p.extraContracts.filter((_, i) => i !== idx),
                              }))
                            }
                            className="rounded-[10px] border border-[var(--ds-border-soft)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--ds-text-muted)] hover:text-[#B42318]"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Core Metadata Fields */}
            <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                  App Name (max 32)
                </label>
                <input
                  type="text"
                  required
                  maxLength={32}
                  value={draft.appName}
                  onChange={(e) => setDraft((p) => ({ ...p, appName: e.target.value }))}
                  className="w-full rounded-[13px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                  Category
                </label>
                <select
                  value={draft.primaryCategory}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, primaryCategory: e.target.value as StudioAppCategory }))
                  }
                  className="w-full rounded-[13px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                >
                  {STUDIO_APP_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                  Subtitle (max 30)
                </label>
                <input
                  type="text"
                  maxLength={30}
                  value={draft.subtitle}
                  onChange={(e) => setDraft((p) => ({ ...p, subtitle: e.target.value }))}
                  className="w-full rounded-[13px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                  Tagline (max 30)
                </label>
                <input
                  type="text"
                  maxLength={30}
                  value={draft.tagline}
                  onChange={(e) => setDraft((p) => ({ ...p, tagline: e.target.value }))}
                  className="w-full rounded-[13px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-3.5">
              <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                App Description (max 170)
              </label>
              <textarea
                rows={2}
                maxLength={170}
                value={draft.description}
                onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-[13px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
              />
            </div>

            <div className="mt-3.5">
              <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                Search Tags (up to 5, comma-separated)
              </label>
              <input
                type="text"
                value={draft.tagsInput}
                onChange={(e) => setDraft((p) => ({ ...p, tagsInput: e.target.value }))}
                placeholder="base, social, tipjar"
                className="w-full rounded-[13px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 font-mono text-[13px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
              />
            </div>

            {/* Theme & Splash Colors */}
            <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
              <div>
                <div className="mb-1.5 text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                  Theme Palette
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {(Object.keys(STUDIO_THEMES) as StudioThemeKey[]).map((key) => {
                    const t = STUDIO_THEMES[key];
                    const selected = draft.theme === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            theme: key,
                            accentColor: t.accent,
                            splashBgColor: t.bg,
                          }))
                        }
                        className={`flex items-center gap-1.5 rounded-[11px] border px-2.5 py-2 text-[12px] font-semibold ${
                          selected
                            ? "border-[var(--ds-accent)] bg-[var(--ds-bg-soft)] text-[var(--ds-text-primary)]"
                            : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-secondary)]"
                        }`}
                      >
                        <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: t.accent }} />
                        <span>{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                  Accent
                </label>
                <input
                  type="color"
                  value={draft.accentColor}
                  onChange={(e) => setDraft((p) => ({ ...p, accentColor: e.target.value.toUpperCase() }))}
                  className="h-10 w-14 cursor-pointer rounded-[10px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-1"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                  Background
                </label>
                <input
                  type="color"
                  value={draft.splashBgColor}
                  onChange={(e) => setDraft((p) => ({ ...p, splashBgColor: e.target.value.toUpperCase() }))}
                  className="h-10 w-14 cursor-pointer rounded-[10px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-1"
                />
              </div>
            </div>

            {/* App Icon & Cover Image */}
            <div className="mt-5 rounded-[18px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-bold text-[var(--ds-text-primary)]">
                    App Icon &amp; Cover Image
                  </div>
                  <p className="text-[11.5px] text-[var(--ds-text-muted)]">
                    1024×1024 icon and 1200×630 cover — generate from your theme or upload PNG/JPG.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(assetBusy) || !isConnected}
                  title={!isConnected ? "Connect your wallet to generate and save images" : undefined}
                  onClick={() => void handleGenerateAndUploadAssets()}
                  className="inline-flex min-h-[38px] items-center justify-center rounded-[12px] bg-[var(--ds-accent)] px-3.5 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
                >
                  {assetBusy || "Generate Icon & Cover"}
                </button>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-[100px_1fr]">
                <div className="flex flex-col items-center gap-1.5">
                  <div className="h-24 w-24 overflow-hidden rounded-[18px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)]">
                    {(draft.iconUrl || canvasIconPreview) && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={draft.iconUrl || canvasIconPreview}
                        alt="App Icon preview"
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <input
                    ref={iconFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleCustomFileSelected("icon", e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    disabled={Boolean(assetBusy) || !isConnected}
                    title={!isConnected ? "Connect your wallet to upload a custom icon" : undefined}
                    onClick={() => iconFileRef.current?.click()}
                    className="text-[11px] font-semibold text-[var(--ds-accent)] underline decoration-dotted disabled:opacity-50"
                  >
                    Upload Icon
                  </button>
                </div>

                <div className="space-y-2">
                  <div>
                    <label className="mb-0.5 block font-mono text-[10.5px] uppercase text-[var(--ds-text-muted)]">
                      Icon URL (1024×1024 PNG)
                    </label>
                    <input
                      type="text"
                      value={draft.iconUrl}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, iconUrl: e.target.value, splashImageUrl: e.target.value }))
                      }
                      placeholder="https://... or generate above"
                      className="w-full rounded-[11px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-1.5 font-mono text-[12px] text-[var(--ds-text-primary)]"
                    />
                  </div>
                  <div>
                    <div className="mb-0.5 flex items-center justify-between">
                      <label className="font-mono text-[10.5px] uppercase text-[var(--ds-text-muted)]">
                        Cover / OG Image URL (1200×630 PNG)
                      </label>
                      <input
                        ref={heroFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => void handleCustomFileSelected("hero", e.target.files?.[0] || null)}
                      />
                      <button
                        type="button"
                        disabled={Boolean(assetBusy) || !isConnected}
                        title={!isConnected ? "Connect your wallet to upload a custom cover" : undefined}
                        onClick={() => heroFileRef.current?.click()}
                        className="text-[11px] font-semibold text-[var(--ds-accent)] underline decoration-dotted disabled:opacity-50"
                      >
                        Upload Cover
                      </button>
                    </div>
                    <input
                      type="text"
                      value={draft.heroImageUrl}
                      onChange={(e) => setDraft((p) => ({ ...p, heroImageUrl: e.target.value }))}
                      placeholder="https://... or generate above"
                      className="w-full rounded-[11px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-1.5 font-mono text-[12px] text-[var(--ds-text-primary)]"
                    />
                  </div>
                </div>
              </div>

              {assetNotice && (
                <p className="mt-2.5 text-[12px] font-medium text-[var(--ds-success-text)]">{assetNotice}</p>
              )}
            </div>

            {/* Custom Links Builder + Direct Onchain Tip/GM Toggle */}
            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12.5px] font-bold text-[var(--ds-text-primary)]">
                  Custom App Links ({draft.links.length}/12)
                </span>
                {draft.links.length < 12 && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((p) => ({
                        ...p,
                        links: [...p.links, { label: "", url: "", kind: "website" }],
                      }))
                    }
                    className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1 text-[11.5px] font-semibold text-[var(--ds-accent)] hover:border-[var(--ds-accent)]"
                  >
                    + Add Link
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {draft.links.map((item, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-[115px_1fr_1.4fr_auto]">
                    <select
                      value={item.kind}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          links: p.links.map((l, i) =>
                            i === idx ? { ...l, kind: e.target.value as StudioAppLinkItem["kind"] } : l,
                          ),
                        }))
                      }
                      className="rounded-[11px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-2.5 py-2 text-[12.5px] text-[var(--ds-text-primary)]"
                    >
                      <option value="website">Website</option>
                      <option value="x">X / Twitter</option>
                      <option value="farcaster">Farcaster</option>
                      <option value="telegram">Telegram</option>
                      <option value="discord">Discord</option>
                      <option value="github">GitHub</option>
                      <option value="shop">Shop</option>
                      <option value="other">Other</option>
                    </select>
                    <input
                      type="text"
                      maxLength={40}
                      placeholder="Label (e.g. Follow on X)"
                      value={item.label}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          links: p.links.map((l, i) => (i === idx ? { ...l, label: e.target.value } : l)),
                        }))
                      }
                      className="rounded-[11px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-2 text-[13px] text-[var(--ds-text-primary)]"
                    />
                    <input
                      type="text"
                      inputMode="url"
                      placeholder="https://x.com/yourhandle"
                      value={item.url}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          links: p.links.map((l, i) => (i === idx ? { ...l, url: e.target.value } : l)),
                        }))
                      }
                      className="rounded-[11px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-2 font-mono text-[12px] text-[var(--ds-text-primary)]"
                    />
                    <button
                      type="button"
                      aria-label="Remove link"
                      onClick={() =>
                        setDraft((p) => ({ ...p, links: p.links.filter((_, i) => i !== idx) }))
                      }
                      className="rounded-[11px] border border-[var(--ds-border-soft)] px-2.5 py-2 font-mono text-[12px] text-[var(--ds-text-muted)] hover:text-[#B42318]"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>

              {(draft.appMode === "links" || draft.appMode === "hub") && (
                <div className="mt-4 flex flex-col gap-2 rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <label className="flex items-center gap-2.5 text-[12.5px] font-semibold text-[var(--ds-text-primary)]">
                    <input
                      type="checkbox"
                      checked={draft.quickTipEnabled}
                      onChange={(e) => setDraft((p) => ({ ...p, quickTipEnabled: e.target.checked }))}
                      className="h-4 w-4 rounded border-[var(--ds-border-strong)] text-[var(--ds-accent)]"
                    />
                    <span>Include Direct Onchain GM &amp; Tip Box</span>
                  </label>
                  {draft.quickTipEnabled && (
                    <input
                      type="text"
                      value={draft.quickTipRecipient}
                      onChange={(e) => setDraft((p) => ({ ...p, quickTipRecipient: e.target.value.trim() }))}
                      placeholder="Payout 0x... (optional)"
                      className="min-w-0 rounded-[10px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-1.5 font-mono text-[11.5px] sm:w-[250px]"
                    />
                  )}
                </div>
              )}
            </div>
          </section>

          {/* STEP 3: Base Dashboard (base.dev) Registration & Paid Creator Builder Code */}
          <section className="rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-5 shadow-[var(--ds-shadow-card)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-accent)]">
                  Step 3 · Base Dashboard &amp; Pro Attribution
                </div>
                <h2 className="editorial-heading mt-0.5 text-[25px] font-semibold text-[var(--ds-text-primary)]">
                  Verify on base.dev &amp; publish live
                </h2>
              </div>
              <a
                href="https://base.dev"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#1B4BFF] px-4 py-1.5 text-[12.5px] font-semibold text-white hover:opacity-95 dark:bg-[#4F7BFF]"
              >
                Open Base Dashboard ↗
              </a>
            </div>

            {/* Base.dev Registration Steps + Copy Kit */}
            <div className="mt-4 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4">
              <ol className="space-y-1.5 text-[12.5px] leading-relaxed text-[var(--ds-text-secondary)]">
                <li>
                  <strong className="text-[var(--ds-text-primary)]">1.</strong> Publish your app below so your live URL, manifest, and icon are active.
                </li>
                <li>
                  <strong className="text-[var(--ds-text-primary)]">2.</strong> Register your URL on <strong>base.dev</strong> and copy your <code className="font-mono">base:app_id</code> back here.
                </li>
                <li>
                  <strong className="text-[var(--ds-text-primary)]">3.</strong> Click <em>Save &amp; Update</em>, then verify your app on Base Dashboard.
                </li>
              </ol>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => copyValue("url", activeOriginUrl)}
                  className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--ds-text-primary)] hover:border-[var(--ds-accent)]"
                >
                  {copiedKey === "url" ? "✓ Copied App URL" : `Copy URL: ${activeHostLabel}`}
                </button>
                <button
                  type="button"
                  onClick={() => copyValue("pwa", activePwaUrl)}
                  className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--ds-text-secondary)] hover:border-[var(--ds-accent)]"
                >
                  {copiedKey === "pwa" ? "✓ Copied manifest.json" : "Copy manifest.json URL"}
                </button>
                {draft.iconUrl && (
                  <button
                    type="button"
                    onClick={() => copyValue("icon", draft.iconUrl)}
                    className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--ds-text-secondary)] hover:border-[var(--ds-accent)]"
                  >
                    {copiedKey === "icon" ? "✓ Copied Icon URL" : "Copy 1024×1024 Icon URL"}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4">
              <label className="mb-1 block text-[12px] font-semibold text-[var(--ds-text-secondary)]">
                Base App ID (<code className="font-mono">base:app_id</code>)
              </label>
              <input
                type="text"
                maxLength={64}
                value={draft.baseAppId}
                onChange={(e) => setDraft((p) => ({ ...p, baseAppId: e.target.value.trim() }))}
                placeholder="Paste your Base.dev App ID"
                className="w-full rounded-[13px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3.5 py-2.5 font-mono text-[13px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
              />
            </div>

            {/* Studio Pro: Creator Builder Code + White-Label Footer */}
            <div className="mt-4 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-bold text-[var(--ds-text-primary)]">
                      Studio Pro
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                        draft.exclusiveBuilderUnlocked
                          ? "bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]"
                          : "bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                      }`}
                    >
                      {draft.exclusiveBuilderUnlocked
                        ? "Active"
                        : builderUnlock.enabled
                          ? `$${builderUnlock.priceUsdc} USDC · One-Time`
                          : "Pro Upgrade"}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] leading-snug text-[var(--ds-text-secondary)]">
                    {draft.exclusiveBuilderUnlocked
                      ? "Your Base Builder Code is active on every transaction in this app and DustSwap footer branding is hidden."
                      : "Use your own Base Builder Code on app transactions and hide DustSwap footer branding."}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  maxLength={32}
                  value={draft.builderCode}
                  onChange={(e) => setDraft((p) => ({ ...p, builderCode: e.target.value.trim() }))}
                  placeholder="Your bc_... code from base.dev (optional)"
                  className="min-w-0 flex-1 rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-2 font-mono text-[12.5px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                />

                {!draft.exclusiveBuilderUnlocked && builderUnlock.enabled && activeSavedApp && (
                  <button
                    type="button"
                    disabled={unlockBusy || !isConnected || !sanitizeBuilderCode(draft.builderCode)}
                    onClick={() => void handleUnlockProBuilderCode()}
                    className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-[12px] bg-[var(--ds-accent)] px-4 py-2 text-[12.5px] font-semibold text-white disabled:opacity-50"
                  >
                    {unlockBusy
                      ? "Confirming on Base…"
                      : `Unlock Pro ($${builderUnlock.priceUsdc} USDC)`}
                  </button>
                )}
              </div>

              {!draft.exclusiveBuilderUnlocked && sanitizeBuilderCode(draft.builderCode) && (
                <p className="mt-2 text-[11.5px] text-[var(--ds-text-muted)]">
                  {builderUnlock.enabled
                    ? activeSavedApp
                      ? "Complete the one-time Base USDC payment above to activate your Builder Code."
                      : "Publish your app first, then unlock Pro to activate your Builder Code."
                    : "Your Builder Code is saved and will activate once Studio Pro checkout is enabled."}
                </p>
              )}
            </div>

            {/* Visibility & Optional Farcaster Compatibility Accordion */}
            <div className="mt-4 rounded-[15px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-3.5">
              <button
                type="button"
                onClick={() => setShowFarcaster((v) => !v)}
                className="flex w-full items-center justify-between text-left"
              >
                <div>
                  <span className="text-[12.5px] font-bold text-[var(--ds-text-primary)]">
                    Visibility &amp; Optional Farcaster Compatibility
                  </span>
                  <span className="block text-[11px] text-[var(--ds-text-muted)]">
                    Not required for Base. Hide from directory or optionally add Farcaster accountAssociation.
                  </span>
                </div>
                <span className="font-mono text-[12px] font-semibold text-[var(--ds-accent)]">
                  {showFarcaster ? "Hide ▲" : "Configure ▼"}
                </span>
              </button>

              {showFarcaster && (
                <div className="mt-3 space-y-2.5 border-t border-[var(--ds-border-soft)] pt-3">
                  <label className="flex items-center gap-2 text-[12px] text-[var(--ds-text-secondary)]">
                    <input
                      type="checkbox"
                      checked={draft.noindex}
                      onChange={(e) => setDraft((p) => ({ ...p, noindex: e.target.checked }))}
                      className="h-4 w-4 rounded border-[var(--ds-border-strong)]"
                    />
                    <span>Unlisted (hide from public Studio directory &amp; search engines)</span>
                  </label>

                  <div className="border-t border-[var(--ds-border-soft)] pt-2.5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--ds-text-secondary)]">
                      <span>
                        Optional Farcaster <code className="font-mono">/.well-known/farcaster.json</code>:
                      </span>
                      <button
                        type="button"
                        onClick={() => copyValue("manifest", activeManifestUrl)}
                        className="font-mono text-[11px] font-semibold text-[var(--ds-accent)] underline decoration-dotted"
                      >
                        {copiedKey === "manifest" ? "✓ Copied URL" : "Copy farcaster.json URL"}
                      </button>
                    </div>

                    <textarea
                      rows={2}
                      placeholder='Paste JSON { "header": "...", "payload": "...", "signature": "..." } to auto-fill'
                      value={assocPasteText}
                      onChange={(e) => handleSmartPasteAssoc(e.target.value)}
                      className="w-full rounded-[11px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-2 font-mono text-[11.5px] text-[var(--ds-text-primary)]"
                    />

                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        placeholder="header"
                        value={draft.fcHeader}
                        onChange={(e) => setDraft((p) => ({ ...p, fcHeader: e.target.value }))}
                        className="rounded-[10px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-1.5 font-mono text-[11.5px]"
                      />
                      <input
                        type="text"
                        placeholder="payload"
                        value={draft.fcPayload}
                        onChange={(e) => setDraft((p) => ({ ...p, fcPayload: e.target.value }))}
                        className="rounded-[10px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-1.5 font-mono text-[11.5px]"
                      />
                      <input
                        type="text"
                        placeholder="signature"
                        value={draft.fcSignature}
                        onChange={(e) => setDraft((p) => ({ ...p, fcSignature: e.target.value }))}
                        className="rounded-[10px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-1.5 font-mono text-[11.5px]"
                      />
                    </div>

                    {assocDecodedDomain && (
                      <p
                        className={`mt-1.5 font-mono text-[11.5px] font-semibold ${
                          assocDecodedDomain === activeHostLabel
                            ? "text-[var(--ds-success-text)]"
                            : "text-[#B42318] dark:text-[#FCA5A5]"
                        }`}
                      >
                        {assocDecodedDomain === activeHostLabel
                          ? `✓ Signed payload matches ${assocDecodedDomain}`
                          : `⚠ Signed for "${assocDecodedDomain}", expected "${activeHostLabel}"`}
                      </p>
                    )}

                    <div className="mt-2">
                      <label className="mb-1 block font-mono text-[10.5px] uppercase text-[var(--ds-text-muted)]">
                        Webhook URL (Optional HTTPS)
                      </label>
                      <input
                        type="text"
                        inputMode="url"
                        placeholder="https://your-backend.com/webhook"
                        value={draft.webhookUrl}
                        onChange={(e) => setDraft((p) => ({ ...p, webhookUrl: e.target.value }))}
                        className="w-full rounded-[10px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-1.5 font-mono text-[11.5px]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Publish & Management Action Row */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ds-border-soft)] pt-5">
              <div className="flex flex-wrap items-center gap-2.5">
                {!isConnected ? (
                  <WalletConnectButton connectLabel="Connect Wallet to Publish" />
                ) : (
                  <button
                    type="submit"
                    disabled={saving || slugStatus.available === false}
                    className="inline-flex min-h-[46px] items-center justify-center rounded-[14px] bg-[var(--ds-accent)] px-6 py-2.5 text-[14px] font-semibold text-white shadow-[0_2px_0_var(--ds-indigo-deep)] transition-transform hover:-translate-y-[1px] disabled:opacity-50"
                  >
                    {saving
                      ? "Sign & Publishing…"
                      : activeSavedApp
                        ? "Save & Update Web App"
                        : "Sign & Publish Web App"}
                  </button>
                )}

                {previewHref && (
                  <a
                    href={previewHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[46px] items-center justify-center rounded-[14px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-app)] px-5 py-2.5 text-[13.5px] font-semibold text-[var(--ds-text-primary)] hover:border-[var(--ds-accent)] hover:text-[var(--ds-accent)]"
                  >
                    Open Live App ↗
                  </a>
                )}
              </div>

              {activeSavedApp && isConnected && (
                <div>
                  {confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleDeleteMiniApp()}
                        className="rounded-[10px] bg-[#B42318] px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
                      >
                        {deleting ? "Deleting…" : "Confirm Delete"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-[10px] border border-[var(--ds-border-soft)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ds-text-secondary)]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="text-[12px] font-semibold text-[var(--ds-text-muted)] underline decoration-dotted hover:text-[#B42318]"
                    >
                      Delete App
                    </button>
                  )}
                </div>
              )}
            </div>

            {saveError && (
              <p className="mt-3 rounded-[12px] border border-[#F5C2C7] bg-[#FDF2F2] px-3.5 py-2.5 text-[13px] font-medium text-[#B42318] dark:border-[#5C2328] dark:bg-[#2A1517] dark:text-[#FCA5A5]">
                {saveError}
              </p>
            )}
            {saveNotice && (
              <p className="mt-3 rounded-[12px] border border-[#B7E4C7] bg-[#ECFDF3] px-3.5 py-2.5 text-[13px] font-medium text-[#157347] dark:border-[#1E4631] dark:bg-[#10261B] dark:text-[#6EE7B7]">
                {saveNotice}
              </p>
            )}
          </section>
        </form>

        {/* RIGHT STICKY COLUMN: 4-Tab Web App Live Preview + Mobile QR + Base.dev Verification */}
        <aside className="min-w-0 space-y-5 lg:sticky lg:top-24">
          <section className="overflow-hidden rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] shadow-[var(--ds-shadow-card)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] px-3.5 py-2.5">
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: "app", label: "Web App" },
                    { id: "social", label: "Social Card" },
                    { id: "pwa", label: "Manifest" },
                    { id: "head", label: "Meta Tags" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPreviewTab(t.id)}
                    className={`rounded-full px-2.5 py-1 font-mono text-[10.5px] font-semibold transition-colors ${
                      previewTab === t.id
                        ? "bg-[var(--ds-bg-elevated)] text-[var(--ds-text-primary)] shadow-sm ring-1 ring-[var(--ds-border-soft)]"
                        : "text-[var(--ds-text-muted)] hover:text-[var(--ds-text-primary)]"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 sm:p-5">
              {previewTab === "app" && (
                <div
                  className="overflow-hidden rounded-[22px] border"
                  style={{
                    backgroundColor: STUDIO_THEMES[draft.theme].bg,
                    borderColor: STUDIO_THEMES[draft.theme].border,
                    color: STUDIO_THEMES[draft.theme].ink,
                  }}
                >
                  <div className="h-[3px]" style={{ backgroundColor: draft.accentColor }} />
                  <div
                    className="flex items-center justify-between border-b px-4 py-3"
                    style={{ borderColor: STUDIO_THEMES[draft.theme].border }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {(draft.iconUrl || canvasIconPreview) && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={draft.iconUrl || canvasIconPreview}
                          alt=""
                          className="h-8 w-8 rounded-[9px] object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-bold">{previewRecord.appName}</div>
                        <div className="truncate font-mono text-[10px] opacity-65">{activeHostLabel}</div>
                      </div>
                    </div>
                    <span
                      className="rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold text-white"
                      style={{ backgroundColor: draft.accentColor }}
                    >
                      Connect
                    </span>
                  </div>

                  <div className="p-4">
                    {(draft.heroImageUrl || canvasHeroPreview) && (
                      <div
                        className="mb-3 overflow-hidden rounded-[14px] border"
                        style={{ borderColor: STUDIO_THEMES[draft.theme].border }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={draft.heroImageUrl || canvasHeroPreview}
                          alt="Hero preview"
                          className="aspect-[1200/630] w-full object-cover"
                        />
                      </div>
                    )}
                    <div className="font-editorial text-[22px] font-semibold leading-tight">
                      {previewRecord.appName}
                    </div>
                    <p className="mt-1 text-[12.5px] opacity-75">
                      {previewRecord.description || previewRecord.subtitle}
                    </p>

                    {previewRecord.links.length > 0 && (
                      <div className="mt-3 space-y-1.5">
                        {previewRecord.links.slice(0, 3).map((link, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between rounded-[11px] border px-3 py-2 text-[12px] font-semibold"
                            style={{
                              backgroundColor: STUDIO_THEMES[draft.theme].card,
                              borderColor: STUDIO_THEMES[draft.theme].border,
                            }}
                          >
                            <span className="truncate">{link.label}</span>
                            <span className="opacity-60">↗</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div
                      className="mt-3 flex items-center justify-between rounded-[11px] px-3 py-2 font-mono text-[10.5px]"
                      style={{
                        backgroundColor: STUDIO_THEMES[draft.theme].card,
                        border: `1px solid ${STUDIO_THEMES[draft.theme].border}`,
                      }}
                    >
                      <span>{draft.baseAppId ? "✓ base:app_id ready" : "base:app_id pending"}</span>
                      <span style={{ color: draft.accentColor }}>
                        {draft.exclusiveBuilderUnlocked && sanitizeBuilderCode(draft.builderCode)
                          ? `Pro · ${sanitizeBuilderCode(draft.builderCode)}`
                          : "Web App"}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {previewTab === "social" && (
                <div className="overflow-hidden rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)]">
                  {(draft.heroImageUrl || canvasHeroPreview) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={draft.heroImageUrl || canvasHeroPreview}
                      alt="Open Graph Social Card preview"
                      className="aspect-[1200/630] w-full object-cover"
                    />
                  )}
                  <div className="p-3.5">
                    <div className="truncate font-mono text-[10.5px] uppercase text-[var(--ds-text-muted)]">
                      {activeHostLabel}
                    </div>
                    <div className="mt-0.5 truncate text-[14px] font-bold text-[var(--ds-text-primary)]">
                      {previewRecord.appName}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[12px] text-[var(--ds-text-secondary)]">
                      {previewRecord.description || previewRecord.subtitle}
                    </p>
                  </div>
                </div>
              )}

              {previewTab === "pwa" && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => copyValue("pwajson", livePwaManifestPreview)}
                    className="absolute right-2.5 top-2.5 rounded-md border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[var(--ds-text-secondary)]"
                  >
                    {copiedKey === "pwajson" ? "Copied" : "Copy"}
                  </button>
                  <pre className="max-h-[340px] max-w-full overflow-auto whitespace-pre-wrap break-all rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-3.5 font-mono text-[11px] leading-relaxed text-[var(--ds-text-primary)]">
                    {livePwaManifestPreview}
                  </pre>
                </div>
              )}

              {previewTab === "head" && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => copyValue("headtags", liveHeadSnippet)}
                    className="absolute right-2.5 top-2.5 rounded-md border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[var(--ds-text-secondary)]"
                  >
                    {copiedKey === "headtags" ? "Copied" : "Copy"}
                  </button>
                  <pre className="max-h-[340px] max-w-full overflow-auto whitespace-pre-wrap break-all rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-3.5 font-mono text-[11px] leading-relaxed text-[var(--ds-text-primary)]">
                    {liveHeadSnippet}
                  </pre>
                </div>
              )}
            </div>
          </section>

          {/* Mobile QR Code & Share */}
          <section className="rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-5 shadow-[var(--ds-shadow-card)]">
            <div className="flex items-center gap-4">
              <div className="shrink-0 rounded-[14px] border border-[var(--ds-border-soft)] bg-white p-2">
                <QRCodeSVG value={qrUrl} size={78} level="M" bgColor="#FFFFFF" fgColor="#161513" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ds-accent)]">
                  Open on Mobile Wallet
                </div>
                <div className="mt-0.5 truncate text-[14px] font-bold text-[var(--ds-text-primary)]">
                  {previewRecord.appName}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <a
                    href={xShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full bg-[#161513] px-3 py-1 text-[11px] font-semibold text-[#FCFBF8] dark:bg-[#F4EFE6] dark:text-[#12110F]"
                  >
                    Share on X ↗
                  </a>
                  <button
                    type="button"
                    onClick={() => copyValue("qrlink", qrUrl)}
                    className="rounded-full border border-[var(--ds-border-strong)] bg-[var(--ds-bg-app)] px-3 py-1 text-[11px] font-semibold text-[var(--ds-text-primary)] hover:border-[var(--ds-accent)]"
                  >
                    {copiedKey === "qrlink" ? "✓ Copied" : "Copy Link"}
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Live Base.dev Verification Check */}
          <section className="rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-5 shadow-[var(--ds-shadow-card)]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-accent)]">
                  Launch Check
                </div>
                <h3 className="editorial-heading text-[21px] font-semibold text-[var(--ds-text-primary)]">
                  Base.dev Verification Check
                </h3>
              </div>
              <button
                type="button"
                disabled={preflightBusy || !activeSavedApp}
                onClick={() => void handleRunPreflight()}
                className="inline-flex min-h-[36px] items-center justify-center rounded-full border border-[var(--ds-border-strong)] bg-[var(--ds-bg-app)] px-3.5 py-1 text-[12px] font-semibold text-[var(--ds-text-primary)] hover:border-[var(--ds-accent)] hover:text-[var(--ds-accent)] disabled:opacity-50"
              >
                {preflightBusy ? "Checking…" : "Run Check"}
              </button>
            </div>

            {!preflightChecks ? (
              <p className="mt-2.5 text-[12.5px] leading-relaxed text-[var(--ds-text-secondary)]">
                Save your web app, then run a check to verify your live URL, <code className="font-mono">base:app_id</code> tag, Open Graph tags, and manifest.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {preflightChecks.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-[13px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-bold text-[var(--ds-text-primary)]">
                        {item.label}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          item.status === "pass"
                            ? "bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]"
                            : item.status === "fail"
                              ? "bg-[#FDF2F2] text-[#B42318] dark:bg-[#2A1517] dark:text-[#FCA5A5]"
                              : "bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[11.5px] leading-snug text-[var(--ds-text-secondary)]">
                      {item.detail}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      {/* Public "Built on Studio" Mini Apps Directory (100% Cloudflare D1 — Free Discovery for Creators!) */}
      <section className="rounded-[24px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-5 shadow-[var(--ds-shadow-card)] sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ds-accent)]">
              Community Discovery · Live Web Apps
            </div>
            <h2 className="editorial-heading mt-0.5 text-[26px] font-semibold text-[var(--ds-text-primary)]">
              Explore Apps Built on DustSwap Studio
            </h2>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {["all", "social", "finance", "art-creativity", "utility", "games", "developer-tools"].map((cat) => {
              const label =
                cat === "all"
                  ? "All"
                  : STUDIO_APP_CATEGORIES.find((c) => c.id === cat)?.label || cat;
              const active = directoryCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setDirectoryCategory(cat)}
                  className={`rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors ${
                    active
                      ? "border-[var(--ds-accent)] bg-[var(--ds-accent)] text-white"
                      : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-secondary)] hover:border-[var(--ds-border-strong)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {directoryLoading ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="ds-shimmer-bar h-32 rounded-[18px] bg-[var(--ds-bg-app)]" />
            ))}
          </div>
        ) : directoryApps.length === 0 ? (
          <div className="mt-4 rounded-[18px] border border-dashed border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-6 text-center">
            <p className="text-[13px] text-[var(--ds-text-muted)]">
              No public apps published in this category yet.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {directoryApps.map((item) => {
              const itemHref =
                item.customDomain && item.customDomainStatus === "active"
                  ? `https://${item.customDomain}`
                  : appsDomainConfigured
                    ? buildCanonicalAppOrigin(item, undefined, runtimeDomainEnv)
                    : `/m/${encodeURIComponent(item.slug)}`;
              const itemHost =
                item.customDomain && item.customDomainStatus === "active"
                  ? item.customDomain
                  : appsDomainConfigured
                    ? `${item.slug}.${appsDomain}`
                    : `app.dustswap.wtf/m/${item.slug}`;
              const catLabel =
                STUDIO_APP_CATEGORIES.find((c) => c.id === item.primaryCategory)?.label || "App";
              return (
                <a
                  key={item.slug}
                  href={itemHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex flex-col justify-between rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4 transition-[transform,border-color] hover:-translate-y-[1px] hover:border-[var(--ds-accent)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-white"
                        style={{ backgroundColor: item.accentColor || "#1B4BFF" }}
                      >
                        {catLabel}
                      </span>
                      {item.baseAppId && (
                        <span className="rounded-full bg-[var(--ds-success-bg)] px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase text-[var(--ds-success-text)]">
                          Base Verified
                        </span>
                      )}
                    </div>
                    <h3 className="editorial-heading mt-2.5 truncate text-[20px] font-semibold text-[var(--ds-text-primary)] group-hover:text-[var(--ds-accent)]">
                      {item.appName}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-[12px] text-[var(--ds-text-secondary)]">
                      {item.description || item.subtitle || "Live onchain web app on Base."}
                    </p>
                  </div>
                  <div className="mt-3.5 flex items-center justify-between border-t border-[var(--ds-border-soft)] pt-2.5 font-mono text-[11px] text-[var(--ds-text-muted)]">
                    <span className="truncate">{itemHost}</span>
                    <span className="shrink-0 font-semibold text-[var(--ds-accent)]">Launch ↗</span>
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
