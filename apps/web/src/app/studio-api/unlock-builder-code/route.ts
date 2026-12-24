import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, decodeEventLog, parseAbiItem, parseUnits, type Hex } from "viem";
import { base } from "viem/chains";
import { getWagmiTransports } from "@/config/web3";
import { sanitizeBuilderCode } from "@/lib/builderCode";
import { validateSlug } from "@/lib/studio/miniAppTypes";
import {
  getBuilderUnlockConfig,
  getMiniAppBySlug,
  MiniAppStoreError,
  unlockMiniAppBuilderCode,
  verifyMiniAppWalletAuth,
} from "@/lib/studio/miniAppStore";

export const dynamic = "force-dynamic";

const TRANSFER_EVENT = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const cfg = await getBuilderUnlockConfig();
    if (!cfg.enabled || !cfg.recipient) {
      return NextResponse.json(
        {
          success: false,
          error: "Pro Builder Code unlock pricing is not enabled yet. Check back soon.",
        },
        { status: 503 },
      );
    }

    const slugCheck = validateSlug(String(body.slug || ""));
    if (!slugCheck.ok) {
      return NextResponse.json({ success: false, error: slugCheck.error }, { status: 400 });
    }
    const txHash = String(body.txHash || "").trim();
    if (!/^0x[a-fA-F0-9]{64}$/.test(txHash)) {
      return NextResponse.json({ success: false, error: "Invalid Base payment transaction hash." }, { status: 400 });
    }

    const ownerAddress = await verifyMiniAppWalletAuth({
      action: "unlock_builder_code",
      ownerAddress: String(body.ownerAddress || ""),
      slug: slugCheck.slug,
      issuedAt: Number(body.issuedAt || 0),
      signature: String(body.signature || ""),
      detail: txHash.toLowerCase(),
    });

    const app = await getMiniAppBySlug(slugCheck.slug);
    if (!app) {
      return NextResponse.json({ success: false, error: "Web app not found." }, { status: 404 });
    }
    if (app.ownerAddress.toLowerCase() !== ownerAddress.toLowerCase()) {
      return NextResponse.json({ success: false, error: "You do not own this web app." }, { status: 403 });
    }
    if (app.exclusiveBuilderUnlocked) {
      return NextResponse.json({ success: true, app, alreadyUnlocked: true });
    }

    // Verify genuine Base Mainnet USDC Transfer(owner -> treasury, >= priceUsdc) via free public RPC
    const transports = getWagmiTransports([base]);
    const client = createPublicClient({ chain: base, transport: transports[base.id] });
    const receipt = await client
      .getTransactionReceipt({ hash: txHash as Hex })
      .catch(() => null);

    if (!receipt || receipt.status !== "success") {
      return NextResponse.json(
        { success: false, error: "Payment transaction is not confirmed on Base yet. Wait a moment and retry." },
        { status: 400 },
      );
    }

    const requiredAmount = parseUnits(String(cfg.priceUsdc), 6);
    const usdcLower = cfg.usdcAddress.toLowerCase();
    const treasuryLower = cfg.recipient.toLowerCase();
    const ownerLower = ownerAddress.toLowerCase();

    const paidValid = receipt.logs.some((log) => {
      if (log.address.toLowerCase() !== usdcLower) return false;
      try {
        const decoded = decodeEventLog({
          abi: [TRANSFER_EVENT],
          data: log.data,
          topics: log.topics,
        });
        const from = String(decoded.args.from || "").toLowerCase();
        const to = String(decoded.args.to || "").toLowerCase();
        const val = BigInt(decoded.args.value || 0n);
        const senderMatches =
          from === ownerLower || receipt.from.toLowerCase() === ownerLower;
        return to === treasuryLower && senderMatches && val >= requiredAmount;
      } catch {
        return false;
      }
    });

    if (!paidValid) {
      return NextResponse.json(
        {
          success: false,
          error: `Transaction does not contain a confirmed ${cfg.priceUsdc} USDC transfer on Base from your wallet.`,
        },
        { status: 400 },
      );
    }

    const optionalBuilderCode =
      typeof body.builderCode === "string" && body.builderCode.trim()
        ? sanitizeBuilderCode(body.builderCode)
        : null;

    const updated = await unlockMiniAppBuilderCode({
      slug: app.slug,
      ownerAddress,
      txHash,
      builderCode: optionalBuilderCode,
    });

    return NextResponse.json({ success: true, app: updated });
  } catch (err) {
    if (err instanceof MiniAppStoreError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: "Failed to verify Pro unlock payment." }, { status: 500 });
  }
}
