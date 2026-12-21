const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const distDir = path.resolve(__dirname, "../dist");
const { ogRoutes } = require(path.join(distDir, "routes/og.js"));
const { revokeRoutes, computeShieldScore } = require(path.join(distDir, "routes/revoke.js"));
const { studioRoutes } = require(path.join(distDir, "routes/studio.js"));

function assertValidPng1200x630(buf, label) {
  assert.ok(buf.length > 15_000, `${label}: PNG too small (${buf.length} bytes), fonts or layout may have failed`);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(buf[0], 0x89, `${label}: bad PNG byte 0`);
  assert.equal(buf[1], 0x50, `${label}: bad PNG byte 1`);
  assert.equal(buf[2], 0x4e, `${label}: bad PNG byte 2`);
  assert.equal(buf[3], 0x47, `${label}: bad PNG byte 3`);
  // IHDR width/height at offsets 16..23 (big-endian uint32)
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert.equal(width, 1200, `${label}: expected width 1200, got ${width}`);
  assert.equal(height, 630, `${label}: expected height 630, got ${height}`);
}

test("OG /revoke.png renders crisp 1200x630 PNG with bundled editorial fonts", async () => {
  const res = await ogRoutes.request(
    "/revoke.png?address=0xF113b1dBd848F44684f8543CcDf63C90f9535F57&grade=A%2B&score=98&revoked=7&protectedUsd=4280&chain=Base&mode=revoked&beforeGrade=C",
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  const buf = Buffer.from(await res.arrayBuffer());
  assertValidPng1200x630(buf, "revoke.png");
});

test("OG /studio.png renders valid 1200x630 PNG across all 5 modules & 4 themes", async () => {
  const cases = [
    { module: "guestbook", theme: "cobalt", title: "Base Builders Wall", stat: "42 signatures" },
    { module: "tipjar", theme: "terracotta", title: "Buy Me an Espresso", stat: "0.42 ETH tipped" },
    { module: "token", theme: "obsidian", title: "Dust Credits", stat: "1,000,000 DUST" },
    { module: "edition", theme: "forest", title: "Genesis Onchain Print", stat: "88 / 500 minted" },
    { module: "poll", theme: "cobalt", title: "Next DustSwap Chain?", stat: "312 votes" },
  ];

  for (const item of cases) {
    const qs = new URLSearchParams({
      module: item.module,
      theme: item.theme,
      title: item.title,
      subtitle: "Built live with DustSwap Onchain Studio on Base.",
      chain: "Base",
      creator: "0xF113b1dBd848F44684f8543CcDf63C90f9535F57",
      address: "0x54c177426033d50686ba7d36b690d1a2d7e34625",
      stat: item.stat,
    });
    const res = await ogRoutes.request(`/studio.png?${qs.toString()}`);
    assert.equal(res.status, 200, `${item.module} returned ${res.status}`);
    assert.equal(res.headers.get("content-type"), "image/png");
    const buf = Buffer.from(await res.arrayBuffer());
    assertValidPng1200x630(buf, `studio.png (${item.module}/${item.theme})`);
  }
});

test("computeShieldScore computes accurate grades and USD risk totals", () => {
  const clean = computeShieldScore([]);
  assert.equal(clean.score, 100);
  assert.equal(clean.grade, "A+");
  assert.equal(clean.totalValueAtRiskUsd, 0);
  assert.equal(clean.unlimitedCount, 0);

  const risky = computeShieldScore([
    {
      id: "1",
      kind: "erc20",
      chainId: 8453,
      tokenAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
      tokenSymbol: "USDC",
      tokenName: "USD Coin",
      tokenDecimals: 6,
      spenderAddress: "0x1111111111111111111111111111111111111111",
      spenderLabel: "Unknown",
      spenderProtocol: "Unknown",
      spenderTrusted: false,
      spenderCategory: "unknown",
      allowanceRaw: "999999999999999999999999999",
      allowanceFormatted: "Unlimited",
      isUnlimited: true,
      walletBalanceRaw: "500000000",
      walletBalanceFormatted: "500",
      tokenPriceUsd: 1,
      valueAtRiskUsd: 500,
      riskLevel: "critical",
      riskReason: "Unlimited approval to unverified contract",
    },
    {
      id: "2",
      kind: "erc20",
      chainId: 8453,
      tokenAddress: "0x4200000000000000000000000000000000000006",
      tokenSymbol: "WETH",
      tokenName: "Wrapped Ether",
      tokenDecimals: 18,
      spenderAddress: "0x2626664c2603336E57B271c5C0b26F421741e481",
      spenderLabel: "Uniswap V3",
      spenderProtocol: "Uniswap",
      spenderTrusted: true,
      spenderCategory: "dex",
      allowanceRaw: "999999999999999999999999999",
      allowanceFormatted: "Unlimited",
      isUnlimited: true,
      walletBalanceRaw: "100000000000000000",
      walletBalanceFormatted: "0.1",
      tokenPriceUsd: 3000,
      valueAtRiskUsd: 300,
      riskLevel: "high",
      riskReason: "Unlimited approval exposes live balance",
    },
  ]);
  assert.equal(risky.score, 71);
  assert.equal(risky.grade, "C");
  assert.equal(risky.totalValueAtRiskUsd, 800);
  assert.equal(risky.unlimitedCount, 2);
  assert.equal(risky.criticalCount, 1);
});

test("Revoke /chains returns all 7 supported chains including Base and Arc", async () => {
  const res = await revokeRoutes.request("/chains");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  const ids = body.chains.map((c) => c.chainId);
  for (const expected of [8453, 5042, 10, 42161, 56, 1, 4663]) {
    assert.ok(ids.includes(expected), `Missing chain ${expected}`);
  }
});

test("Revoke & Studio reject malformed inputs cleanly with 400", async () => {
  const badAddr = await revokeRoutes.request("/approvals?address=not-an-address&chainId=8453");
  assert.equal(badAddr.status, 400);

  const badChain = await revokeRoutes.request(
    "/approvals?address=0xF113b1dBd848F44684f8543CcDf63C90f9535F57&chainId=999999",
  );
  assert.equal(badChain.status, 400);

  const badRecord = await revokeRoutes.request("/record", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userAddress: "bad", txHash: "0x123" }),
  });
  assert.equal(badRecord.status, 400);

  const badStudio = await studioRoutes.request("/deployments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chainId: 8453,
      contractAddress: "0xF113b1dBd848F44684f8543CcDf63C90f9535F57",
      creatorAddress: "0xF113b1dBd848F44684f8543CcDf63C90f9535F57",
      txHash: "0x" + "a".repeat(64),
      moduleType: "unknown-module",
    }),
  });
  assert.equal(badStudio.status, 400);

  // XML control characters & emojis in OG params must NEVER 500 or emit tofu boxes
  const trickyOg = await ogRoutes.request(
    `/studio.png?module=guestbook&theme=cobalt&title=${encodeURIComponent("GM Base \x00\x07🚀🔥 <script>")}&subtitle=${encodeURIComponent("Clean & safe ☕")}&chain=Base`,
  );
  assert.equal(trickyOg.status, 200);
  assertValidPng1200x630(Buffer.from(await trickyOg.arrayBuffer()), "tricky studio.png");

  // Long uppercase ticker & clean-vault revoke card render cleanly and hit cache on 2nd request
  const longTickerUrl =
    "/studio.png?module=token&theme=obsidian&title=Based+Paper+Coin&s1l=TICKER&s1v=SUPERLONGTKR&chain=Arbitrum&ref=BASEPRO2026";
  const r1 = await ogRoutes.request(longTickerUrl);
  const r2 = await ogRoutes.request(longTickerUrl);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  const b1 = Buffer.from(await r1.arrayBuffer());
  const b2 = Buffer.from(await r2.arrayBuffer());
  assertValidPng1200x630(b1, "long ticker studio.png");
  assert.equal(b1.equals(b2), true, "cached OG PNG should be byte-identical");

  const cleanRevoke = await ogRoutes.request(
    "/revoke.png?wallet=0xF113b1dBd848F44684f8543CcDf63C90f9535F57&grade=A%2B&score=100&revoked=0&protectedUsd=0&chain=Robinhood",
  );
  assert.equal(cleanRevoke.status, 200);
  const cleanBuf = Buffer.from(await cleanRevoke.arrayBuffer());
  assertValidPng1200x630(cleanBuf, "clean vault revoke.png");

  // Cloudflare/OpenNext rewrite may turn grade=A%2B into grade=A+ (parsed as "A ") — must still render green A+!
  const plusDecodedRevoke = await ogRoutes.request(
    "/revoke.png?wallet=0xF113b1dBd848F44684f8543CcDf63C90f9535F57&grade=A+&score=100&revoked=0&protectedUsd=0&chain=Robinhood",
  );
  assert.equal(plusDecodedRevoke.status, 200);
  const plusDecodedBuf = Buffer.from(await plusDecodedRevoke.arrayBuffer());
  assert.equal(plusDecodedBuf.equals(cleanBuf), true, "grade=A+ decoded as space must render identically to grade=A%2B");

  // Invalid history address rejected with 400
  const badHist = await revokeRoutes.request("/history?address=invalid");
  assert.equal(badHist.status, 400);

  // Invalid studio interaction rejected with 400
  const badIx = await studioRoutes.request("/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chainId: 8453, contractAddress: "0x123", txHash: "0x456" }),
  });
  assert.equal(badIx.status, 400);
});
