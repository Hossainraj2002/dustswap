import assert from "node:assert/strict";
import test from "node:test";
import {
  appendBuilderCodeToData,
  buildBuilderDataSuffix,
  BUILDER_CODE,
  resolveBuilderCodes,
} from "../src/lib/builderCode.ts";
import {
  buildFarcasterManifestJson,
  buildFcMiniAppEmbed,
  buildPwaManifestJson,
  extractSubdomainSlug,
  isMainDustswapHost,
  normalizeHost,
  validateAccountAssociation,
  validateCustomDomain,
  validateHttpsUrl,
  validateSlug,
} from "../src/lib/studio/miniAppTypes.ts";

test("ERC-8021 builder code stays strictly on DustSwap for unpaid apps and uses creator code ONLY when paid/exclusive", () => {
  // Canonical DustSwap Base Builder Code matches apps/api (bc_tpolfjho)
  assert.equal(BUILDER_CODE, "bc_tpolfjho");

  // Unpaid / platform / default apps NEVER emit creator's code — silently emit DustSwap's BUILDER_CODE only
  assert.deepEqual(resolveBuilderCodes("bc_creator1", "platform"), [BUILDER_CODE]);
  assert.deepEqual(resolveBuilderCodes("bc_creator1", "shared"), [BUILDER_CODE]);
  assert.deepEqual(resolveBuilderCodes("bc_creator1"), [BUILDER_CODE]);
  assert.deepEqual(resolveBuilderCodes(null, "platform"), [BUILDER_CODE]);

  // Paid / exclusive unlocked apps emit ONLY the creator's own bc_... code
  assert.deepEqual(resolveBuilderCodes("bc_creator1", "exclusive"), ["bc_creator1"]);
  // Invalid creator code still safely falls back to platform code
  assert.deepEqual(resolveBuilderCodes("bad code!!", "exclusive"), [BUILDER_CODE]);

  const platformSuffix = buildBuilderDataSuffix("bc_creator1", "platform");
  const exclusiveSuffix = buildBuilderDataSuffix("bc_creator1", "exclusive");
  assert.ok(platformSuffix.toLowerCase().endsWith("80218021802180218021802180218021"));
  assert.ok(exclusiveSuffix.toLowerCase().endsWith("80218021802180218021802180218021"));
  assert.notEqual(platformSuffix, exclusiveSuffix);

  const appendedOnce = appendBuilderCodeToData("0x12345678", "bc_creator1", "platform");
  assert.ok(appendedOnce.startsWith("0x12345678"));
  // Never double-append an ERC-8021 suffix
  assert.equal(appendBuilderCodeToData(appendedOnce, "bc_creator1", "platform"), appendedOnce);
});

test("slug validation blocks reserved names and malformed subdomains", () => {
  assert.equal(validateSlug("based-gm").ok, true);
  assert.equal(validateSlug("ab").ok, false);
  assert.equal(validateSlug("-bad").ok, false);
  assert.equal(validateSlug("bad--slug").ok, false);
  assert.equal(validateSlug("admin").ok, false);
  assert.equal(validateSlug("dustswap").ok, false);
  assert.equal(validateSlug("fallback").ok, false);
  assert.equal(validateSlug("studio-api").ok, false);
  assert.equal(validateSlug("studio-assets").ok, false);
  assert.equal(validateSlug("dustswapweb").ok, false);
  assert.equal(validateSlug("dustswap-docs").ok, false);
  assert.equal(validateSlug("docs").ok, false);
  assert.equal(validateSlug("app").ok, false);
  assert.equal(validateSlug("www").ok, false);
  assert.equal(validateSlug("api").ok, false);
});

test("custom domain validation blocks IPs and DustSwap platform domains", () => {
  assert.deepEqual(validateCustomDomain("app.alice.com"), { ok: true, domain: "app.alice.com" });
  assert.equal(validateCustomDomain("127.0.0.1").ok, false);
  assert.equal(validateCustomDomain("evil.dustswap.wtf").ok, false);
  assert.equal(validateCustomDomain("dustswap.wtf").ok, false);
  assert.equal(validateCustomDomain("localhost").ok, false);
});

test("HTTPS asset/link validation blocks javascript:, http:, and private IPs", () => {
  assert.equal(validateHttpsUrl("https://example.com/icon.png", false), "https://example.com/icon.png");
  assert.equal(validateHttpsUrl("javascript:alert(1)", false), null);
  assert.equal(validateHttpsUrl("http://example.com/icon.png", false), null);
  assert.equal(validateHttpsUrl("https://192.168.1.5/icon.png", false), null);
  assert.equal(validateHttpsUrl("/studio-api/assets/apps/gm/icon-abc123.png", false), "/studio-api/assets/apps/gm/icon-abc123.png");
});

test("accountAssociation validates base64url payload.domain against allowed app hostnames", () => {
  const payloadGood = Buffer.from(JSON.stringify({ domain: "based-gm.dustapps.xyz" })).toString("base64url");
  const payloadWrong = Buffer.from(JSON.stringify({ domain: "other.example.com" })).toString("base64url");

  const okRes = validateAccountAssociation(
    { header: "hdr", payload: payloadGood, signature: "sig" },
    ["based-gm.dustapps.xyz"],
  );
  assert.equal(okRes.ok, true);

  const badRes = validateAccountAssociation(
    { header: "hdr", payload: payloadWrong, signature: "sig" },
    ["based-gm.dustapps.xyz"],
  );
  assert.equal(badRes.ok, false);
});

test("host detection, PWA manifest, and 2026 Farcaster manifest builders stay spec-compliant", () => {
  process.env.NEXT_PUBLIC_STUDIO_APPS_DOMAIN = "dustapps.xyz";
  assert.equal(isMainDustswapHost("app.dustswap.wtf"), true);
  assert.equal(isMainDustswapHost("localhost:3000"), true);
  assert.equal(isMainDustswapHost("based-gm.dustapps.xyz"), false);
  assert.equal(normalizeHost("App.Example.com:443, proxy.internal"), "app.example.com");
  assert.equal(extractSubdomainSlug("based-gm.dustapps.xyz"), "based-gm");
  assert.equal(extractSubdomainSlug("dustapps.xyz"), null);

  // Free Vercel-style *.dustswap.wtf subdomains route as tenant hosts while apex/app/www stay platform
  assert.equal(isMainDustswapHost("dustswap.wtf"), true);
  assert.equal(isMainDustswapHost("www.dustswap.wtf"), true);
  assert.equal(isMainDustswapHost("app.dustswap.wtf"), true);
  assert.equal(isMainDustswapHost("gghhs.dustswap.wtf"), false);
  assert.equal(extractSubdomainSlug("gghhs.dustswap.wtf", { STUDIO_APPS_DOMAIN: "dustswap.wtf" }), "gghhs");
  assert.equal(extractSubdomainSlug("dustswap.wtf", { STUDIO_APPS_DOMAIN: "dustswap.wtf" }), null);

  const mockApp = {
    slug: "based-gm",
    ownerAddress: "0x1111111111111111111111111111111111111111",
    appMode: "hub",
    chainId: 8453,
    contractAddress: null,
    moduleType: null,
    appName: "Based GM Hub",
    subtitle: "Daily onchain GM",
    tagline: "Live on Base",
    description: "Permanent GM wall and creator links.",
    primaryCategory: "social",
    tags: ["base", "gm"],
    buttonTitle: "Launch GM",
    theme: "cobalt",
    accentColor: "#1B4BFF",
    splashBgColor: "#F4EFE6",
    iconUrl: "/studio-api/assets/apps/based-gm/icon-123456.png",
    splashImageUrl: "/studio-api/assets/apps/based-gm/icon-123456.png",
    heroImageUrl: "/studio-api/assets/apps/based-gm/hero-123456.png",
    screenshotUrls: [],
    links: [],
    extraContracts: [],
    quickTipEnabled: true,
    quickTipRecipient: null,
    baseAppId: "base_app_123456",
    builderCode: "bc_creator1",
    builderCodeMode: "platform",
    exclusiveBuilderUnlocked: false,
    webhookUrl: "https://example.com/hook",
    fcAccountAssociation: null,
    noindex: false,
    customDomain: "gm.alice.com",
    cfHostnameId: "cf-123",
    customDomainStatus: "active",
    customDomainVerification: {},
    interactionCount: 0,
    published: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const pwa = buildPwaManifestJson(mockApp, "https://gm.alice.com");
  assert.equal(pwa.id, "/");
  assert.equal(pwa.name, "Based GM Hub");
  assert.equal(pwa.display, "standalone");
  assert.equal(pwa.theme_color, "#1B4BFF");
  assert.equal(pwa.icons.length, 3);
  assert.equal(pwa.icons[0].src, "https://gm.alice.com/studio-api/assets/apps/based-gm/icon-123456.png");

  const manifest = buildFarcasterManifestJson(mockApp, "https://gm.alice.com");
  assert.equal(manifest.miniapp.homeUrl, "https://gm.alice.com");
  assert.deepEqual(manifest.miniapp.requiredChains, ["eip155:8453"]);
  assert.equal(manifest.miniapp.canonicalDomain, "gm.alice.com");
  assert.equal(manifest.miniapp.webhookUrl, "https://example.com/hook");
  assert.equal(manifest.frame.buttonTitle, "Launch GM");

  const embed = JSON.parse(buildFcMiniAppEmbed(mockApp, "https://gm.alice.com"));
  assert.equal(embed.button.action.url, "https://gm.alice.com");
  assert.equal(embed.button.title, "Launch GM");

  // Path-hosted mode (/m/<slug> when no 2nd domain is configured):
  // Relative assets must resolve against site origin (NOT /m/<slug>/studio-api/...),
  // while start_url, homeUrl, and embed launch url preserve /m/<slug>.
  const pathPwa = buildPwaManifestJson(
    { ...mockApp, iconUrl: "", customDomain: null, customDomainStatus: "none" },
    "https://app.dustswap.wtf/m/based-gm",
  );
  assert.equal(pathPwa.start_url, "/m/based-gm");
  assert.equal(pathPwa.scope, "/m/based-gm");
  assert.equal(pathPwa.icons[0].src, "https://app.dustswap.wtf/studio-api/icon/based-gm");

  const pathManifest = buildFarcasterManifestJson(
    { ...mockApp, iconUrl: "", heroImageUrl: "", customDomain: null, customDomainStatus: "none" },
    "https://app.dustswap.wtf/m/based-gm",
  );
  assert.equal(pathManifest.miniapp.homeUrl, "https://app.dustswap.wtf/m/based-gm");
  assert.equal(pathManifest.miniapp.iconUrl, "https://app.dustswap.wtf/studio-api/icon/based-gm");
  assert.equal(pathManifest.miniapp.heroImageUrl, "https://app.dustswap.wtf/og.png");

  const pathEmbed = JSON.parse(
    buildFcMiniAppEmbed(
      { ...mockApp, iconUrl: "", splashImageUrl: "", heroImageUrl: "", customDomain: null, customDomainStatus: "none" },
      "https://app.dustswap.wtf/m/based-gm",
    ),
  );
  assert.equal(pathEmbed.button.action.url, "https://app.dustswap.wtf/m/based-gm");
  assert.equal(pathEmbed.imageUrl, "https://app.dustswap.wtf/og.png");
  assert.equal(pathEmbed.button.action.splashImageUrl, "https://app.dustswap.wtf/studio-api/icon/based-gm");

  const pathEmbedRelativeAssets = JSON.parse(
    buildFcMiniAppEmbed(
      { ...mockApp, customDomain: null, customDomainStatus: "none" },
      "https://app.dustswap.wtf/m/based-gm",
    ),
  );
  assert.equal(
    pathEmbedRelativeAssets.button.action.splashImageUrl,
    "https://app.dustswap.wtf/studio-api/assets/apps/based-gm/icon-123456.png",
  );

  // Never accept DustSwap's own platform domain in a tenant accountAssociation
  const payloadPlatform = Buffer.from(JSON.stringify({ domain: "app.dustswap.wtf" })).toString("base64url");
  assert.equal(
    validateAccountAssociation({ header: "hdr", payload: payloadPlatform, signature: "sig" }, []).ok,
    false,
  );
});
