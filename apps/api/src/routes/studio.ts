import { Hono } from "hono";
import { decodeAbiParameters, getAddress, isAddress, type Hex } from "viem";
import { getSweepChainConfig } from "../config/sweepChains";
import { chainRpcRequest } from "../utils/chainRpc";
import { postgresDb } from "../services/postgres";
import { runtimeCache } from "../utils/runtimeCache";

const studioRoutes = new Hono();
const OWNER_SELECTOR = "0x8da5cb5b"; // owner() on OpenZeppelin Ownable
const OWNERSHIP_TRANSFERRED_TOPIC0 =
  "0x8be0079c531659141344cd1fd0a4f28419497f9722a3daafe3b4186f6b6457e0";
const ZERO_TOPIC =
  "0x0000000000000000000000000000000000000000000000000000000000000000";

const MODULE_ONCHAIN_PROBES: Record<string, { verifySelector: Hex; titleSelector: Hex }> = {
  guestbook: { verifySelector: "0xdc51fb28", titleSelector: "0x4a79d50c" }, // signFee(), title()
  tipjar: { verifySelector: "0x1f6f90bd", titleSelector: "0x1f6f90bd" }, // creatorName()
  token: { verifySelector: "0x4bf365df", titleSelector: "0x06fdde03" }, // mintable(), name()
  edition: { verifySelector: "0xbfeb0c2c", titleSelector: "0x06fdde03" }, // artStyle(), name()
  poll: { verifySelector: "0x39a3a99a", titleSelector: "0x3fad9ae0" }, // closesAt(), question()
};

function decodeAbiStringSafe(raw: string | null | undefined): string | null {
  if (!raw || raw === "0x" || raw.length < 130) return null;
  try {
    const [val] = decodeAbiParameters([{ type: "string" }], raw as Hex);
    const clean = String(val || "").trim();
    return clean ? clean.slice(0, 80) : null;
  } catch {
    return null;
  }
}

function sanitizeMetadata(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  try {
    const serialized = JSON.stringify(input);
    if (serialized.length > 8_192) return {};
    return JSON.parse(serialized) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const VALID_MODULES = new Set(["guestbook", "tipjar", "token", "edition", "poll"]);
const VALID_THEMES = new Set(["cobalt", "obsidian", "forest", "terracotta"]);

studioRoutes.get("/deployments", async (c) => {
  const chainIdParam = c.req.query("chainId");
  const moduleParam = (c.req.query("module") || "").toLowerCase();
  const creatorParam = c.req.query("creator") || "";
  const limit = Math.max(1, Math.min(50, Number.parseInt(c.req.query("limit") || "24", 10) || 24));

  try {
    let query = postgresDb
      .from("studio_deployments")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);

    if (chainIdParam && Number.isFinite(Number(chainIdParam))) {
      query = query.eq("chain_id", Number(chainIdParam));
    }
    if (moduleParam && VALID_MODULES.has(moduleParam)) {
      query = query.eq("module_type", moduleParam);
    }
    if (creatorParam && isAddress(creatorParam)) {
      query = query.ilike("creator_address", creatorParam.toLowerCase());
    }

    const { data, error } = await query;
    if (error) throw error;

    return c.json({
      success: true,
      deployments: Array.isArray(data) ? data : [],
    });
  } catch (err) {
    console.warn("[studio/deployments] read failed:", err instanceof Error ? err.message : err);
    return c.json({ success: true, deployments: [] });
  }
});

studioRoutes.get("/deployments/:chainId/:address", async (c) => {
  const chainId = Number(c.req.param("chainId"));
  const rawAddr = c.req.param("address") || "";
  if (!Number.isFinite(chainId) || !isAddress(rawAddr)) {
    return c.json({ success: false, error: "Invalid chainId or contract address" }, 400);
  }
  const address = getAddress(rawAddr);
  const chain = getSweepChainConfig(chainId);
  if (!chain) {
    return c.json({ success: false, error: `Unsupported chainId ${chainId}` }, 400);
  }

  try {
    const { data } = await postgresDb
      .from("studio_deployments")
      .select("*")
      .eq("chain_id", chainId)
      .ilike("contract_address", address.toLowerCase())
      .maybeSingle();

    return c.json({
      success: true,
      chainName: chain.name,
      explorerUrl: chain.explorerUrl,
      deployment: data || null,
    });
  } catch {
    return c.json({
      success: true,
      chainName: chain.name,
      explorerUrl: chain.explorerUrl,
      deployment: null,
    });
  }
});

studioRoutes.post("/deployments", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    chainId?: number;
    contractAddress?: string;
    txHash?: string;
    creatorAddress?: string;
    moduleType?: string;
    title?: string;
    subtitle?: string;
    theme?: string;
    metadata?: Record<string, unknown>;
  };

  const chainId = Number(body.chainId || 8453);
  if (!getSweepChainConfig(chainId)) {
    return c.json({ success: false, error: `Unsupported chainId ${chainId}` }, 400);
  }

  if (!body.contractAddress || !isAddress(body.contractAddress)) {
    return c.json({ success: false, error: "Invalid contractAddress" }, 400);
  }
  if (!body.creatorAddress || !isAddress(body.creatorAddress)) {
    return c.json({ success: false, error: "Invalid creatorAddress" }, 400);
  }
  if (!body.txHash || !/^0x[a-fA-F0-9]{64}$/.test(body.txHash)) {
    return c.json({ success: false, error: "Invalid txHash" }, 400);
  }
  const moduleType = String(body.moduleType || "").toLowerCase();
  if (!VALID_MODULES.has(moduleType)) {
    return c.json({ success: false, error: "Invalid moduleType" }, 400);
  }

  const contractAddress = getAddress(body.contractAddress);
  const creatorAddress = getAddress(body.creatorAddress);
  let title = String(body.title || "Onchain Creation").trim().slice(0, 80);
  const subtitle = String(body.subtitle || "").trim().slice(0, 180);
  const theme = VALID_THEMES.has(String(body.theme || "").toLowerCase())
    ? String(body.theme).toLowerCase()
    : "cobalt";

  // Verify on-chain (with brief retry for fresh-block RPC propagation lag):
  // (1) contract has deployed bytecode, (2) deployment tx created it or emitted OwnershipTransferred(0x0, creator),
  // (3) creatorAddress owns the deployed contract, and (4) contract matches claimed moduleType.
  let hasBytecode = false;
  let txVerified = false;
  let ownershipVerified = false;
  let moduleVerified = false;

  const probe = MODULE_ONCHAIN_PROBES[moduleType];
  const addrLower = contractAddress.toLowerCase();
  const creatorLower = creatorAddress.toLowerCase();
  const creatorTopic = `0x000000000000000000000000${creatorLower.slice(2)}`;

  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const [code, receipt, ownerRaw, verifyRaw, titleRaw] = await Promise.all([
        chainRpcRequest<string>(chainId, "eth_getCode", [contractAddress, "latest"]).catch(() => "0x"),
        chainRpcRequest<{
          status?: string;
          from?: string;
          contractAddress?: string | null;
          logs?: Array<{ address?: string; topics?: string[] }>;
        } | null>(chainId, "eth_getTransactionReceipt", [body.txHash]).catch(() => null),
        chainRpcRequest<string>(chainId, "eth_call", [
          { to: contractAddress, data: OWNER_SELECTOR },
          "latest",
        ]).catch(() => "0x"),
        chainRpcRequest<string>(chainId, "eth_call", [
          { to: contractAddress, data: probe.verifySelector },
          "latest",
        ]).catch(() => "0x"),
        chainRpcRequest<string>(chainId, "eth_call", [
          { to: contractAddress, data: probe.titleSelector },
          "latest",
        ]).catch(() => "0x"),
      ]);

      hasBytecode = Boolean(code && code !== "0x" && code.length > 4);

      if (receipt?.status === "0x1") {
        const createdByReceipt = receipt.contractAddress?.toLowerCase() === addrLower;
        // For Create2Deployer / Smart Wallet deploys (receipt.contractAddress is null), require
        // constructor-emitted OwnershipTransferred(address(0), creator) so old interaction txs cannot be replayed.
        const emittedCreationOwnership =
          Array.isArray(receipt.logs) &&
          receipt.logs.some(
            (log) =>
              log.address?.toLowerCase() === addrLower &&
              Array.isArray(log.topics) &&
              log.topics[0]?.toLowerCase() === OWNERSHIP_TRANSFERRED_TOPIC0 &&
              log.topics[1]?.toLowerCase() === ZERO_TOPIC &&
              log.topics[2]?.toLowerCase() === creatorTopic,
          );
        txVerified = createdByReceipt || emittedCreationOwnership;
      }

      if (ownerRaw && ownerRaw.length >= 66) {
        const decodedOwner = `0x${ownerRaw.slice(26, 66)}`.toLowerCase();
        if (decodedOwner === creatorLower) {
          ownershipVerified = true;
        }
      }
      if (
        !ownershipVerified &&
        receipt?.status === "0x1" &&
        receipt.contractAddress?.toLowerCase() === addrLower &&
        receipt.from?.toLowerCase() === creatorLower
      ) {
        ownershipVerified = true;
      }

      moduleVerified = Boolean(verifyRaw && verifyRaw !== "0x" && verifyRaw.length >= 66);

      // Prefer canonical on-chain contract title so attackers cannot front-run Showcase with spoofed text
      const onchainTitle = decodeAbiStringSafe(titleRaw);
      if (onchainTitle) {
        title = onchainTitle;
      }

      if (hasBytecode && txVerified && ownershipVerified && moduleVerified) {
        break;
      }
      // Retry only if RPC hasn't indexed the newly mined block yet
      if (attempt < 2 && (!receipt || !hasBytecode)) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      break;
    }
  } catch {
    hasBytecode = false;
  }

  if (!hasBytecode || !txVerified || !ownershipVerified || !moduleVerified) {
    return c.json(
      {
        success: false,
        error: "Unable to verify deployment transaction, module interface, and contract ownership on-chain",
      },
      400,
    );
  }

  const record = {
    chain_id: chainId,
    contract_address: contractAddress,
    tx_hash: body.txHash.toLowerCase(),
    creator_address: creatorAddress,
    module_type: moduleType,
    title,
    subtitle,
    theme,
    metadata: sanitizeMetadata(body.metadata),
    verified_onchain: true,
    updated_at: new Date().toISOString(),
  };

  try {
    const existing = await postgresDb
      .from("studio_deployments")
      .select("*")
      .eq("chain_id", chainId)
      .ilike("contract_address", contractAddress.toLowerCase())
      .maybeSingle();

    if (existing.data) {
      return c.json({ success: true, deployment: existing.data });
    }
    const inserted = await postgresDb
      .from("studio_deployments")
      .insert(record)
      .select()
      .maybeSingle();
    return c.json({ success: true, deployment: inserted.data || record });
  } catch (err) {
    console.warn("[studio/deployments] insert warning:", err instanceof Error ? err.message : err);
    return c.json({ success: true, deployment: record });
  }
});

studioRoutes.post("/interactions", async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    chainId?: number;
    contractAddress?: string;
    txHash?: string;
  };
  const chainId = Number(body.chainId || 8453);
  if (!getSweepChainConfig(chainId)) {
    return c.json({ success: false, error: `Unsupported chainId ${chainId}` }, 400);
  }
  if (!body.contractAddress || !isAddress(body.contractAddress)) {
    return c.json({ success: false, error: "Invalid contractAddress" }, 400);
  }
  if (!body.txHash || !/^0x[a-fA-F0-9]{64}$/.test(body.txHash)) {
    return c.json({ success: false, error: "Invalid txHash" }, 400);
  }
  const address = getAddress(body.contractAddress);
  const addrLower = address.toLowerCase();
  const txLower = body.txHash.toLowerCase();

  // Deduplicate repeated interaction submissions for the same txHash
  const dedupeKey = `studio:ix:${chainId}:${addrLower}:${txLower}`;
  if (runtimeCache.get<boolean>(dedupeKey)) {
    return c.json({ success: true, deduplicated: true });
  }

  // Confirm tx succeeded on-chain, actually interacted with contractAddress, and is NOT the deploy tx itself
  try {
    let receipt: {
      status?: string;
      to?: string | null;
      contractAddress?: string | null;
      logs?: Array<{ address?: string; topics?: string[] }>;
    } | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      receipt = await chainRpcRequest<{
        status?: string;
        to?: string | null;
        contractAddress?: string | null;
        logs?: Array<{ address?: string; topics?: string[] }>;
      } | null>(chainId, "eth_getTransactionReceipt", [body.txHash]).catch(() => null);
      if (receipt) break;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 700));
    }

    const isCreateTx = receipt?.contractAddress?.toLowerCase() === addrLower;
    const contractLogs = Array.isArray(receipt?.logs)
      ? receipt.logs.filter((log) => log.address?.toLowerCase() === addrLower)
      : [];
    const isCreate2DeployOnly =
      contractLogs.length > 0 &&
      contractLogs.every(
        (log) =>
          log.topics?.[0]?.toLowerCase() === OWNERSHIP_TRANSFERRED_TOPIC0 &&
          log.topics?.[1]?.toLowerCase() === ZERO_TOPIC,
      );
    const targetedContract =
      receipt?.to?.toLowerCase() === addrLower || contractLogs.length > 0;
    if (receipt?.status !== "0x1" || !targetedContract || isCreateTx || isCreate2DeployOnly) {
      return c.json({ success: false, error: "Interaction transaction does not match this contract" }, 400);
    }
  } catch {
    return c.json({ success: false, error: "Unable to verify transaction" }, 400);
  }

  runtimeCache.set(dedupeKey, true, 24 * 60 * 60 * 1000);

  try {
    const { data } = await postgresDb
      .from("studio_deployments")
      .select("id,tx_hash,interaction_count")
      .eq("chain_id", chainId)
      .ilike("contract_address", address.toLowerCase())
      .maybeSingle();
    if (data?.id && String(data.tx_hash || "").toLowerCase() !== txLower) {
      await postgresDb
        .from("studio_deployments")
        .update({
          interaction_count: Number(data.interaction_count || 0) + 1,
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.id);
    }
  } catch {
    // Non-fatal.
  }

  return c.json({ success: true });
});

export { studioRoutes };
