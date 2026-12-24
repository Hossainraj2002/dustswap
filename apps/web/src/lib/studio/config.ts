import {
  concat,
  encodeDeployData,
  getAddress,
  getCreate2Address,
  keccak256,
  parseEther,
  toHex,
  type Abi,
  type Address,
  type Hex,
  type WalletClient,
} from "viem";
import { CREATE2_DEPLOYER_ADDRESS, STUDIO_ARTIFACTS } from "@/lib/studio/artifacts";
import { appendBuilderCodeToData, DATA_SUFFIX, type BuilderCodeMode } from "@/lib/builderCode";
import {
  buildWalletSendCallsPayload,
  requestWalletSendCalls,
  type WalletRpcRequest,
} from "@/lib/dustsweep-wallet-rpc";
import { buildBasePaymasterCapabilities, isUserRejectedRequest } from "@/lib/paymaster";
import { BASE_CHAIN_ID } from "@/config/sweepChainConfig";
import {
  getReliablePublicClient,
  sendAttributedTxAndWait,
  waitForWalletBatchConfirmed,
  type PublicClientLike,
} from "@/lib/walletTx";

export type StudioPublicClientLike = PublicClientLike;

const MAX_TOKEN_WHOLE_SUPPLY = 1_000_000_000_000_000n; // 1 quadrillion whole tokens (safe under uint256 * 1e18)

/** Strip quotes, backslashes, and XML angle/amp chars so on-chain JSON/SVG tokenURI() is always valid. */
export function sanitizeOnchainSvgText(raw: string, maxLen: number): string {
  return raw
    .replace(/["\\<>&]/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

export function parseSafeTokenSupply(raw: string): bigint {
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return 1_000_000n;
  try {
    const val = BigInt(digits);
    if (val <= 0n) return 1n;
    return val > MAX_TOKEN_WHOLE_SUPPLY ? MAX_TOKEN_WHOLE_SUPPLY : val;
  } catch {
    return 1_000_000n;
  }
}

export type StudioModuleType = "guestbook" | "tipjar" | "token" | "edition" | "poll";
export type StudioThemeKey = "cobalt" | "obsidian" | "forest" | "terracotta";

export interface StudioModuleSpec {
  id: StudioModuleType;
  label: string;
  shortLabel: string;
  tagline: string;
  badge: string;
  contractName: keyof typeof STUDIO_ARTIFACTS;
  ctaLabel: string;
}

export const STUDIO_MODULES: StudioModuleSpec[] = [
  {
    id: "guestbook",
    label: "Onchain Guestbook & GM Wall",
    shortLabel: "Guestbook",
    tagline: "Launch a permanent GM wall where anyone can sign & tip onchain.",
    badge: "Viral Wall",
    contractName: "DustGuestbook",
    ctaLabel: "Deploy Guestbook",
  },
  {
    id: "edition",
    label: "100% Onchain SVG Edition",
    shortLabel: "SVG Edition",
    tagline: "Mintable ERC-721 commemorative print with pure Solidity SVG art.",
    badge: "Zero IPFS",
    contractName: "DustEditionNFT",
    ctaLabel: "Deploy Edition NFT",
  },
  {
    id: "tipjar",
    label: "Personal Tip Jar & Pay Link",
    shortLabel: "Tip Jar",
    tagline: "Non-custodial creator pay link accepting native & ERC-20 tips with notes.",
    badge: "Creator Pay",
    contractName: "DustTipJar",
    ctaLabel: "Deploy Tip Jar",
  },
  {
    id: "token",
    label: "ERC-20 Token Studio",
    shortLabel: "ERC-20 Token",
    tagline: "Zero-tax OpenZeppelin token with custom decimals, burn & lockable mint.",
    badge: "OpenZeppelin",
    contractName: "DustStudioToken",
    ctaLabel: "Deploy ERC-20 Token",
  },
  {
    id: "poll",
    label: "Onchain Community Poll",
    shortLabel: "Onchain Poll",
    tagline: "Verifiable 1-wallet-1-vote onchain signal box with live tally bars.",
    badge: "Governance",
    contractName: "DustOnchainPoll",
    ctaLabel: "Deploy Onchain Poll",
  },
];

export const STUDIO_THEMES: Record<
  StudioThemeKey,
  { label: string; bg: string; card: string; border: string; ink: string; muted: string; accent: string; soft: string; artStyle: number }
> = {
  cobalt: {
    label: "Cobalt",
    bg: "#F4EFE6",
    card: "#FCFBF8",
    border: "#DDD5C7",
    ink: "#161513",
    muted: "#57524A",
    accent: "#1B4BFF",
    soft: "#E8EEFF",
    artStyle: 0,
  },
  obsidian: {
    label: "Obsidian",
    bg: "#12110F",
    card: "#1A1815",
    border: "#2E2A24",
    ink: "#F4EFE6",
    muted: "#BFB8AC",
    accent: "#4F7BFF",
    soft: "#1E2A4A",
    artStyle: 1,
  },
  forest: {
    label: "Forest",
    bg: "#F4EFE6",
    card: "#FCFBF8",
    border: "#DDD5C7",
    ink: "#161513",
    muted: "#57524A",
    accent: "#157347",
    soft: "#DFF2E8",
    artStyle: 2,
  },
  terracotta: {
    label: "Terracotta",
    bg: "#F4EFE6",
    card: "#FCFBF8",
    border: "#DDD5C7",
    ink: "#161513",
    muted: "#57524A",
    accent: "#C2410C",
    soft: "#FDECE4",
    artStyle: 3,
  },
};

export interface StudioFormState {
  // Shared
  theme: StudioThemeKey;
  // Guestbook
  gbTitle: string;
  gbGreeting: string;
  gbSignFee: string; // native units string e.g. "0"
  // TipJar
  tipCreatorName: string;
  tipBio: string;
  // Token
  tokenName: string;
  tokenSymbol: string;
  tokenDecimals: 6 | 18;
  tokenSupply: string;
  tokenMintable: boolean;
  tokenBurnable: boolean;
  // Edition NFT
  edName: string;
  edSymbol: string;
  edDescription: string;
  edMaxSupply: string;
  edMintPrice: string;
  edMaxPerWallet: string;
  // Poll
  pollQuestion: string;
  pollOptions: string[];
  pollDurationDays: number;
}

export const DEFAULT_STUDIO_FORM: StudioFormState = {
  theme: "cobalt",
  gbTitle: "Base Builders Guestbook",
  gbGreeting: "Leave your permanent GM signature onchain.",
  gbSignFee: "0",
  tipCreatorName: "Support My Onchain Work",
  tipBio: "Non-custodial tips straight to my contract. Leave a note on the wall.",
  tokenName: "Dust Studio Coin",
  tokenSymbol: "STUDIO",
  tokenDecimals: 18,
  tokenSupply: "1000000",
  tokenMintable: false,
  tokenBurnable: true,
  edName: "Genesis Studio Print",
  edSymbol: "GSP",
  edDescription: "100% onchain generative editorial SVG edition minted via DustSwap Studio.",
  edMaxSupply: "500",
  edMintPrice: "0",
  edMaxPerWallet: "5",
  pollQuestion: "Which tool should DustSwap ship next?",
  pollOptions: ["Onchain Portfolio Flex Card", "Base Gasless Claim Drop", "Multi-Chain Token Locker"],
  pollDurationDays: 7,
};

export function getNativeCurrencySymbol(chainId: number): string {
  if (chainId === 56) return "BNB";
  if (chainId === 5042) return "USDC";
  return "ETH";
}

export function getModuleSpec(moduleType: StudioModuleType): StudioModuleSpec {
  return STUDIO_MODULES.find((m) => m.id === moduleType) ?? STUDIO_MODULES[0];
}

export function getModuleArtifact(moduleType: StudioModuleType): { abi: Abi; bytecode: Hex } {
  const spec = getModuleSpec(moduleType);
  const art = STUDIO_ARTIFACTS[spec.contractName];
  return { abi: art.abi as unknown as Abi, bytecode: art.bytecode as Hex };
}

function parseStrictNativeAmount(raw: string, label: string): bigint {
  const clean = raw.trim().replace(/,/g, ".");
  if (!clean || clean === "0") return 0n;
  if (!/^\d+(\.\d{1,18})?$/.test(clean)) {
    throw new Error(`${label} must be a valid non-negative decimal amount (e.g. 0 or 0.001).`);
  }
  try {
    const val = parseEther(clean);
    if (val < 0n) throw new Error();
    return val;
  } catch {
    throw new Error(`${label} must be a valid non-negative decimal amount (e.g. 0 or 0.001).`);
  }
}

export function buildStudioDeploymentSummary(moduleType: StudioModuleType, form: StudioFormState, chainId: number) {
  const nativeSym = getNativeCurrencySymbol(chainId);
  if (moduleType === "guestbook") {
    return {
      title: form.gbTitle.trim() || "Onchain Guestbook",
      subtitle: form.gbGreeting.trim() || "Sign permanently onchain.",
      statLabel: "SIGN FEE",
      statValue: Number(form.gbSignFee || 0) > 0 ? `${form.gbSignFee} ${nativeSym}` : "Free GM",
      metadata: { signFee: form.gbSignFee || "0", greeting: form.gbGreeting.trim() },
    };
  }
  if (moduleType === "tipjar") {
    return {
      title: form.tipCreatorName.trim() || "Personal Tip Jar",
      subtitle: form.tipBio.trim() || "Non-custodial creator pay link.",
      statLabel: "PAY LINK",
      statValue: `Native + ERC-20`,
      metadata: { bio: form.tipBio.trim() },
    };
  }
  if (moduleType === "token") {
    const sym = (form.tokenSymbol.trim() || "TOKEN").toUpperCase().slice(0, 12);
    const supplyBig = parseSafeTokenSupply(form.tokenSupply);
    return {
      title: form.tokenName.trim() || "Studio Token",
      subtitle: `${supplyBig.toLocaleString("en-US")} ${sym} · ${form.tokenDecimals} decimals · ${form.tokenMintable ? "Mintable" : "Fixed Supply"}`,
      statLabel: "TICKER",
      statValue: sym,
      metadata: {
        symbol: sym,
        decimals: form.tokenDecimals,
        initialSupply: supplyBig.toString(),
        mintable: form.tokenMintable,
        burnable: form.tokenBurnable,
      },
    };
  }
  if (moduleType === "edition") {
    const maxSupply = Math.max(1, Math.min(1_000_000, Number(form.edMaxSupply || "500") || 500));
    const price = Number(form.edMintPrice || 0);
    return {
      title: form.edName.trim() || "Onchain SVG Edition",
      subtitle: form.edDescription.trim() || "100% onchain generative SVG edition.",
      statLabel: "EDITION CAP",
      statValue: `${maxSupply.toLocaleString("en-US")} · ${price > 0 ? `${form.edMintPrice} ${nativeSym}` : "Free Mint"}`,
      metadata: {
        symbol: (form.edSymbol.trim() || "EDN").toUpperCase().slice(0, 10),
        maxSupply,
        mintPrice: form.edMintPrice || "0",
        maxPerWallet: Math.max(1, Number(form.edMaxPerWallet || "5") || 5),
        artStyle: STUDIO_THEMES[form.theme].artStyle,
      },
    };
  }
  const cleanOpts = form.pollOptions.map((o) => o.trim()).filter(Boolean).slice(0, 4);
  return {
    title: form.pollQuestion.trim() || "Onchain Community Poll",
    subtitle: `${cleanOpts.length} options · Open for ${form.pollDurationDays} day${form.pollDurationDays === 1 ? "" : "s"}`,
    statLabel: "OPTIONS",
    statValue: `${cleanOpts.length} choices`,
    metadata: { options: cleanOpts, durationDays: form.pollDurationDays },
  };
}

export function encodeStudioInitCode(
  moduleType: StudioModuleType,
  owner: Address,
  form: StudioFormState,
): Hex {
  const { abi, bytecode } = getModuleArtifact(moduleType);
  const checksumOwner = getAddress(owner);

  if (moduleType === "guestbook") {
    return encodeDeployData({
      abi,
      bytecode,
      args: [
        checksumOwner,
        form.gbTitle.trim() || "Onchain Guestbook",
        form.gbGreeting.trim() || "Leave your permanent GM onchain.",
        form.theme,
        parseStrictNativeAmount(form.gbSignFee, "Sign fee"),
      ],
    });
  }

  if (moduleType === "tipjar") {
    return encodeDeployData({
      abi,
      bytecode,
      args: [
        checksumOwner,
        form.tipCreatorName.trim() || "Personal Tip Jar",
        form.tipBio.trim() || "Send native or ERC-20 tips with an onchain note.",
        form.theme,
      ],
    });
  }

  if (moduleType === "token") {
    const cleanSupply = parseSafeTokenSupply(form.tokenSupply);
    return encodeDeployData({
      abi,
      bytecode,
      args: [
        checksumOwner,
        form.tokenName.trim() || "Dust Studio Coin",
        (form.tokenSymbol.trim() || "STUDIO").toUpperCase().slice(0, 12),
        form.tokenDecimals,
        cleanSupply,
        form.tokenMintable,
        form.tokenBurnable,
      ],
    });
  }

  if (moduleType === "edition") {
    const maxSupply = BigInt(Math.max(1, Math.min(1_000_000, Math.floor(Number(form.edMaxSupply) || 500))));
    const maxPerWallet = BigInt(Math.max(1, Math.min(100, Math.floor(Number(form.edMaxPerWallet) || 5))));
    const cleanName = sanitizeOnchainSvgText(form.edName, 40) || "Genesis Studio Print";
    const cleanSymbol = sanitizeOnchainSvgText(form.edSymbol, 10).toUpperCase() || "GSP";
    const cleanDesc =
      sanitizeOnchainSvgText(form.edDescription, 160) || "100 percent onchain generative SVG edition.";
    return encodeDeployData({
      abi,
      bytecode,
      args: [
        checksumOwner,
        cleanName,
        cleanSymbol,
        cleanDesc,
        maxSupply,
        parseStrictNativeAmount(form.edMintPrice, "Mint price"),
        maxPerWallet,
        STUDIO_THEMES[form.theme].artStyle,
      ],
    });
  }

  // poll
  const cleanOptions = form.pollOptions.map((o) => o.trim()).filter(Boolean).slice(0, 4);
  if (cleanOptions.length < 2) {
    throw new Error("Poll needs at least 2 non-empty options.");
  }
  const durationSeconds = BigInt(Math.max(1, Math.min(90, form.pollDurationDays)) * 86400);
  return encodeDeployData({
    abi,
    bytecode,
    args: [
      checksumOwner,
      form.pollQuestion.trim() || "Onchain Community Poll",
      cleanOptions,
      durationSeconds,
    ],
  });
}

function createRandomSalt(): Hex {
  const bytes = new Uint8Array(32);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 32; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return toHex(bytes);
}

function extractBatchId(raw: unknown): string | null {
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  if (raw && typeof raw === "object" && "id" in raw && typeof (raw as { id?: unknown }).id === "string") {
    return (raw as { id: string }).id;
  }
  return null;
}

export async function deployStudioContract(args: {
  moduleType: StudioModuleType;
  form: StudioFormState;
  chainId: number;
  account: Address;
  walletClient: WalletClient | undefined;
  publicClient: StudioPublicClientLike | undefined;
  walletRequest: WalletRpcRequest | null;
  preferCreate2SmartWallet: boolean;
  isCoinbaseSmartWallet?: boolean;
  onStage?: (stage: "encoding" | "signing" | "confirming" | "indexing") => void;
}): Promise<{ contractAddress: Address; txHash: Hex; mode: "create2" | "create" }> {
  const {
    moduleType,
    form,
    chainId,
    account,
    walletClient,
    publicClient,
    walletRequest,
    preferCreate2SmartWallet,
    isCoinbaseSmartWallet = false,
    onStage,
  } = args;

  onStage?.("encoding");
  const initCode = encodeStudioInitCode(moduleType, account, form);
  const salt = createRandomSalt();
  const create2Addr = getCreate2Address({
    from: CREATE2_DEPLOYER_ADDRESS,
    salt,
    bytecodeHash: keccak256(initCode),
  });
  const create2AddrWithSuffix = getCreate2Address({
    from: CREATE2_DEPLOYER_ADDRESS,
    salt,
    bytecodeHash: keccak256(concat([initCode, DATA_SUFFIX])),
  });
  const create2AddrWithDoubleSuffix = getCreate2Address({
    from: CREATE2_DEPLOYER_ADDRESS,
    salt,
    bytecodeHash: keccak256(concat([initCode, DATA_SUFFIX, DATA_SUFFIX])),
  });
  const create2Calldata = concat([salt, initCode]);
  const attributedCreate2Calldata = appendBuilderCodeToData(create2Calldata) as Hex;
  const reliablePublic = getReliablePublicClient(chainId, publicClient);

  // Detect on-chain Smart Contract Wallets (e.g. Safe / Base Account connected via WalletConnect)
  // while distinguishing EIP-7702 delegated EOAs (bytecode prefix 0xef0100).
  const [accountCode, deployerCode] = await Promise.all([
    reliablePublic.getBytecode({ address: getAddress(account) }).catch(() => undefined),
    reliablePublic.getBytecode({ address: CREATE2_DEPLOYER_ADDRESS }).catch(() => undefined),
  ]);
  const isOnchainSmartContractWallet = Boolean(
    accountCode && accountCode !== "0x" && accountCode.length > 4 && !accountCode.toLowerCase().startsWith("0xef0100"),
  );
  const hasCreate2Deployer = Boolean(deployerCode && deployerCode !== "0x" && deployerCode.length > 4);
  const shouldUseCreate2 = hasCreate2Deployer && (preferCreate2SmartWallet || isOnchainSmartContractWallet);

  const pollCreate2DeployedAddress = async (): Promise<Address | null> => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const [codeSuffixed, codeClean, codeDouble] = await Promise.all([
        reliablePublic.getBytecode({ address: create2AddrWithSuffix }).catch(() => undefined),
        reliablePublic.getBytecode({ address: create2Addr }).catch(() => undefined),
        reliablePublic.getBytecode({ address: create2AddrWithDoubleSuffix }).catch(() => undefined),
      ]);
      if (codeSuffixed && codeSuffixed !== "0x" && codeSuffixed.length > 4) return create2AddrWithSuffix;
      if (codeClean && codeClean !== "0x" && codeClean.length > 4) return create2Addr;
      if (codeDouble && codeDouble !== "0x" && codeDouble.length > 4) return create2AddrWithDoubleSuffix;
      await new Promise((r) => window.setTimeout(r, 1200));
    }
    return null;
  };

  // Path A: Smart Wallet / Base Account (ERC-5792 wallet_sendCalls -> Create2Deployer + ERC-8021 attribution)
  if (shouldUseCreate2 && walletRequest) {
    let batchSubmitted = false;
    try {
      onStage?.("signing");
      const capabilities =
        chainId === BASE_CHAIN_ID && isCoinbaseSmartWallet
          ? buildBasePaymasterCapabilities()
          : { dataSuffix: { value: DATA_SUFFIX, optional: true } };
      const payload = buildWalletSendCallsPayload({
        account: getAddress(account),
        chainId,
        calls: [{ to: CREATE2_DEPLOYER_ADDRESS, data: attributedCreate2Calldata, value: 0n }],
        atomicRequired: false,
        capabilities,
      });
      const rawBatch = await requestWalletSendCalls(walletRequest, payload);
      const batchId = extractBatchId(rawBatch);
      if (batchId) {
        batchSubmitted = true;
        onStage?.("confirming");
        const { txHash } = await waitForWalletBatchConfirmed({
          walletRequest,
          batchId,
          timeoutMs: chainId === 1 ? 120_000 : 75_000,
          expectedCalls: 1,
        });

        const resolvedAddr = await pollCreate2DeployedAddress();
        if (!resolvedAddr) {
          throw new Error("Smart wallet deployment did not produce contract bytecode at the expected address.");
        }
        return { contractAddress: resolvedAddr, txHash, mode: "create2" };
      }
    } catch (err) {
      if (isUserRejectedRequest(err)) {
        throw new Error("Deployment cancelled in wallet.");
      }
      // NEVER double-deploy if a batch was already submitted on-chain!
      if (batchSubmitted) {
        throw err;
      }
      // Wallet lacked ERC-5792 wallet_sendCalls before submission -> fall through cleanly.
    }
  }

  // Path A2: On-chain Smart Contract Wallet without ERC-5792 (e.g. Safe over WalletConnect) ->
  // route through Create2Deployer via standard sendTransaction (direct `to: undefined` CREATE fails on smart wallets!).
  if (isOnchainSmartContractWallet && hasCreate2Deployer) {
    try {
      onStage?.("signing");
      const { txHash } = await sendAttributedTxAndWait({
        chainId,
        account,
        to: CREATE2_DEPLOYER_ADDRESS,
        data: create2Calldata,
        value: 0n,
        walletClient,
        walletRequest,
        publicClient: reliablePublic,
        onSubmitted: () => onStage?.("confirming"),
      });
      const resolvedAddr = await pollCreate2DeployedAddress();
      if (!resolvedAddr) {
        throw new Error("Smart wallet CREATE2 deployment confirmed, but contract bytecode was not detected.");
      }
      return { contractAddress: resolvedAddr, txHash, mode: "create2" };
    } catch (err) {
      if (isUserRejectedRequest(err)) {
        throw new Error("Deployment cancelled in wallet.");
      }
      throw err;
    }
  }

  // Path B: Direct EOA CREATE with ERC-8021 Base Builder Code (bc_tpolfjho) appended cleanly.
  // Works reliably even immediately after a cross-chain switch via live EIP-1193 provider fallback.
  try {
    onStage?.("signing");
    const { txHash, contractAddress } = await sendAttributedTxAndWait({
      chainId,
      account,
      to: undefined,
      data: initCode,
      value: 0n,
      walletClient,
      walletRequest,
      publicClient: reliablePublic,
      onSubmitted: () => onStage?.("confirming"),
    });

    if (!contractAddress) {
      throw new Error("Deployment confirmed, but contract address was not returned in receipt.");
    }

    return { contractAddress, txHash, mode: "create" };
  } catch (err) {
    if (isUserRejectedRequest(err)) {
      throw new Error("Deployment cancelled in wallet.");
    }
    throw err;
  }
}

export async function sendBuilderAttributedCall(args: {
  chainId: number;
  account: Address;
  to: Address;
  data: Hex;
  value?: bigint;
  walletClient: WalletClient | undefined;
  walletRequest?: WalletRpcRequest | null;
  publicClient: StudioPublicClientLike | undefined;
  builderCode?: string | null;
  builderCodeMode?: BuilderCodeMode;
}): Promise<Hex> {
  const { txHash } = await sendAttributedTxAndWait({
    chainId: args.chainId,
    account: args.account,
    to: args.to,
    data: args.data,
    value: args.value ?? 0n,
    walletClient: args.walletClient,
    walletRequest: args.walletRequest,
    publicClient: args.publicClient,
    builderCode: args.builderCode,
    builderCodeMode: args.builderCodeMode,
  });
  return txHash;
}
