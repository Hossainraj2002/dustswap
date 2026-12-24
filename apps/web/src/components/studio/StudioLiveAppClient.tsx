"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  encodeFunctionData,
  formatEther,
  formatUnits,
  getAddress,
  isAddress,
  parseAbi,
  parseEther,
  parseUnits,
  zeroAddress,
  type Address,
} from "viem";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { SweepNetworkIcon } from "@/components/sweep/SweepNetworkIcon";
import { ShareXCardModal } from "@/components/tools/ShareXCardModal";
import { WalletConnectButton } from "@/components/wallet/WalletConnectButton";
import { getSweepChain } from "@/config/sweepChainConfig";
import { useSweepChainSwitch } from "@/hooks/useSweepChainSwitch";
import { type BuilderCodeMode } from "@/lib/builderCode";
import { type WalletRpcRequest } from "@/lib/dustsweep-wallet-rpc";
import { isUserRejectedRequest } from "@/lib/paymaster";
import { getReferralBaseUrl } from "@/lib/referrals";
import {
  getModuleArtifact,
  getModuleSpec,
  getNativeCurrencySymbol,
  sendBuilderAttributedCall,
  STUDIO_THEMES,
  type StudioModuleType,
  type StudioThemeKey,
} from "@/lib/studio/config";

export interface DeploymentMeta {
  chain_id: number;
  contract_address: string;
  creator_address: string;
  module_type: StudioModuleType;
  title: string;
  subtitle: string;
  theme: StudioThemeKey;
  interaction_count?: number;
  metadata?: Record<string, unknown>;
}

interface StudioLiveAppClientProps {
  chainId: number;
  contractAddress: Address;
  initialDeployment: DeploymentMeta | null;
  creatorBuilderCode?: string | null;
  builderCodeMode?: BuilderCodeMode;
  standaloneMode?: boolean;
}

const ERC20_META_ABI = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address owner) view returns (uint256)",
]);

function shortAddr(addr: string) {
  if (!addr || addr.length < 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function formatTs(ts: bigint | number) {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return "";
  return new Date(num * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatCompactTokenAmount(raw: bigint, decimals: number): { short: string; exact: string } {
  const num = Number(formatUnits(raw, decimals));
  if (!Number.isFinite(num)) return { short: "0", exact: "0" };
  const exact = num.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (Math.abs(num) >= 1_000_000) {
    const short = new Intl.NumberFormat("en-US", {
      notation: "compact",
      maximumFractionDigits: 2,
    }).format(num);
    return { short, exact };
  }
  return { short: exact, exact };
}

function formatPollDeadline(closesAtSec: number): string {
  if (!closesAtSec) return "";
  const diffSec = closesAtSec - Math.floor(Date.now() / 1000);
  const dateLabel = new Date(closesAtSec * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  if (diffSec <= 0) return `Closed ${dateLabel}`;
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.max(1, Math.floor((diffSec % 3600) / 60));
  const rem = days > 0 ? `${days}d ${hours}h left` : hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
  return `Closes ${dateLabel} (${rem})`;
}

function utf8ByteLength(value: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).length;
  }
  return value.length;
}

export function StudioLiveAppClient({
  chainId,
  contractAddress,
  initialDeployment,
  creatorBuilderCode = null,
  builderCodeMode = "platform",
  standaloneMode = false,
}: StudioLiveAppClientProps) {
  const { address: connectedAddress, isConnected, connector } = useAccount();
  const { data: walletClient } = useWalletClient({ chainId });
  const publicClient = usePublicClient({ chainId });
  const { isOnChain, isSwitching, switchToSweepChain } = useSweepChainSwitch(chainId);

  const sweepChain = useMemo(() => getSweepChain(chainId), [chainId]);
  const nativeSym = getNativeCurrencySymbol(chainId);

  const [deployment, setDeployment] = useState<DeploymentMeta | null>(initialDeployment);
  const [moduleType, setModuleType] = useState<StudioModuleType>(
    initialDeployment?.module_type || "guestbook",
  );
  const [detectingModule, setDetectingModule] = useState(!initialDeployment);
  const [contractNotFound, setContractNotFound] = useState(false);
  const [theme, setTheme] = useState<StudioThemeKey>(initialDeployment?.theme || "cobalt");
  const [loading, setLoading] = useState(true);
  const [txBusy, setTxBusy] = useState(false);
  const [txNotice, setTxNotice] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [copiedContract, setCopiedContract] = useState(false);
  const [watchTokenNote, setWatchTokenNote] = useState<string | null>(null);
  const stateReqIdRef = useRef(0);

  // Common onchain owner + balance
  const [ownerAddr, setOwnerAddr] = useState<Address | null>(null);
  const [contractBalanceWei, setContractBalanceWei] = useState<bigint>(0n);

  // Guestbook state
  const [gbTitle, setGbTitle] = useState(initialDeployment?.title || "Onchain Guestbook");
  const [gbGreeting, setGbGreeting] = useState(initialDeployment?.subtitle || "");
  const [gbSignFee, setGbSignFee] = useState<bigint>(0n);
  const [gbEntryCount, setGbEntryCount] = useState<number>(0);
  const [gbEntries, setGbEntries] = useState<Array<{ author: Address; timestamp: bigint; tipAmount: bigint; message: string }>>([]);
  const [gbMessage, setGbMessage] = useState("");
  const [gbExtraTip, setGbExtraTip] = useState("");

  // TipJar state
  const [tipName, setTipName] = useState(initialDeployment?.title || "Personal Tip Jar");
  const [tipBio, setTipBio] = useState(initialDeployment?.subtitle || "");
  const [tipTotalNative, setTipTotalNative] = useState<bigint>(0n);
  const [tipCount, setTipCount] = useState<number>(0);
  const [tipRecords, setTipRecords] = useState<Array<{ tipper: Address; token: Address; amount: bigint; timestamp: bigint; note: string }>>([]);
  const [tipTokenMeta, setTipTokenMeta] = useState<Record<string, { symbol: string; decimals: number; contractBalance: bigint }>>({});
  const [tipAmountInput, setTipAmountInput] = useState(chainId === 5042 ? "1" : "0.002");
  const [tipNoteInput, setTipNoteInput] = useState("");

  // Token state
  const [tokName, setTokName] = useState(initialDeployment?.title || "Studio Token");
  const [tokSymbol, setTokSymbol] = useState("TOKEN");
  const [tokDecimals, setTokDecimals] = useState(18);
  const [tokSupply, setTokSupply] = useState<bigint>(0n);
  const [tokUserBal, setTokUserBal] = useState<bigint>(0n);
  const [tokMintable, setTokMintable] = useState(false);
  const [tokBurnable, setTokBurnable] = useState(false);
  const [tokActionAmount, setTokActionAmount] = useState("100");
  const [tokMintRecipient, setTokMintRecipient] = useState("");

  // Edition NFT state
  const [edName, setEdName] = useState(initialDeployment?.title || "Onchain SVG Edition");
  const [edSymbol, setEdSymbol] = useState("EDN");
  const [edDesc, setEdDesc] = useState(initialDeployment?.subtitle || "");
  const [edMaxSupply, setEdMaxSupply] = useState<bigint>(500n);
  const [edTotalMinted, setEdTotalMinted] = useState<bigint>(0n);
  const [edMintPrice, setEdMintPrice] = useState<bigint>(0n);
  const [edMaxPerWallet, setEdMaxPerWallet] = useState<bigint>(5n);
  const [edUserMinted, setEdUserMinted] = useState<bigint>(0n);
  const [edQty, setEdQty] = useState(1);
  const [edSvgDataUri, setEdSvgDataUri] = useState<string | null>(null);

  // Poll state
  const [pollQuestion, setPollQuestion] = useState(initialDeployment?.title || "Onchain Poll");
  const [pollClosesAt, setPollClosesAt] = useState<number>(0);
  const [pollTotalVotes, setPollTotalVotes] = useState<number>(0);
  const [pollOptions, setPollOptions] = useState<string[]>([]);
  const [pollTallies, setPollTallies] = useState<number[]>([]);
  const [pollHasVoted, setPollHasVoted] = useState(false);
  const [pollChoice, setPollChoice] = useState<number>(0);

  const isOwner = Boolean(
    connectedAddress && ownerAddr && connectedAddress.toLowerCase() === ownerAddr.toLowerCase(),
  );

  // Fetch metadata from API if not SSR-hydrated; if unindexed, verify bytecode & auto-detect contract module directly on-chain!
  useEffect(() => {
    if (deployment) {
      setDetectingModule(false);
      setContractNotFound(false);
      return;
    }
    let cancelled = false;
    setDetectingModule(true);
    void (async () => {
      if (!standaloneMode) {
        try {
          const resp = await fetch(`/api/studio/deployments/${chainId}/${contractAddress}`);
          const d = (await resp.json()) as { success?: boolean; deployment?: DeploymentMeta | null };
          if (!cancelled && d.success && d.deployment) {
            setDeployment(d.deployment);
            setModuleType(d.deployment.module_type);
            setTheme(d.deployment.theme || "cobalt");
            setContractNotFound(false);
            setDetectingModule(false);
            return;
          }
        } catch {
          // Fall through to on-chain auto-detection.
        }
      }
      if (cancelled || !publicClient) {
        if (!cancelled) setDetectingModule(false);
        return;
      }
      // Verify bytecode actually exists at contractAddress before rendering interactive controls
      const code = await publicClient.getBytecode({ address: contractAddress }).catch(() => undefined);
      if (!code || code === "0x" || code.length <= 4) {
        if (!cancelled) {
          setContractNotFound(true);
          setDetectingModule(false);
          setLoading(false);
        }
        return;
      }

      // Trustless on-chain module detection via distinct read-only functions
      const probes: Array<{ mod: StudioModuleType; fn: string }> = [
        { mod: "poll", fn: "getResults" },
        { mod: "tipjar", fn: "creatorName" },
        { mod: "edition", fn: "artStyle" },
        { mod: "guestbook", fn: "signFee" },
        { mod: "token", fn: "decimals" },
      ];
      const settled = await Promise.all(
        probes.map(async (p) => {
          try {
            const { abi } = getModuleArtifact(p.mod);
            await publicClient.readContract({ address: contractAddress, abi, functionName: p.fn });
            return p.mod;
          } catch {
            return null;
          }
        }),
      );
      const detected = settled.find((m): m is StudioModuleType => m !== null);
      if (!cancelled) {
        if (detected) {
          setModuleType(detected);
          setContractNotFound(false);
        } else {
          setContractNotFound(true);
        }
        setDetectingModule(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chainId, contractAddress, deployment, publicClient, standaloneMode]);

  const readOnchainState = useCallback(async () => {
    if (!publicClient || detectingModule || contractNotFound) return;
    const reqId = ++stateReqIdRef.current;
    setLoading(true);
    try {
      const { abi } = getModuleArtifact(moduleType);
      const [bal, own] = await Promise.all([
        publicClient.getBalance({ address: contractAddress }).catch(() => 0n),
        publicClient
          .readContract({ address: contractAddress, abi, functionName: "owner" })
          .catch(() => null),
      ]);
      if (reqId !== stateReqIdRef.current) return;
      setContractBalanceWei(bal);
      if (typeof own === "string") setOwnerAddr(getAddress(own));

      if (moduleType === "guestbook") {
        const [title, greeting, fee, count, entries, contractTheme] = await Promise.all([
          publicClient.readContract({ address: contractAddress, abi, functionName: "title" }).catch(() => gbTitle),
          publicClient.readContract({ address: contractAddress, abi, functionName: "greeting" }).catch(() => gbGreeting),
          publicClient.readContract({ address: contractAddress, abi, functionName: "signFee" }).catch(() => 0n),
          publicClient.readContract({ address: contractAddress, abi, functionName: "entryCount" }).catch(() => 0n),
          publicClient.readContract({ address: contractAddress, abi, functionName: "getRecentEntries", args: [25n] }).catch(() => []),
          publicClient.readContract({ address: contractAddress, abi, functionName: "theme" }).catch(() => theme),
        ]);
        setGbTitle(String(title || gbTitle));
        setGbGreeting(String(greeting || ""));
        setGbSignFee(BigInt((fee as bigint) || 0n));
        setGbEntryCount(Number((count as bigint) || 0n));
        if (Array.isArray(entries)) {
          setGbEntries(entries as Array<{ author: Address; timestamp: bigint; tipAmount: bigint; message: string }>);
        }
        if (typeof contractTheme === "string" && contractTheme in STUDIO_THEMES) {
          setTheme(contractTheme as StudioThemeKey);
        }
      } else if (moduleType === "tipjar") {
        const [cname, bio, totalNative, count, tips, contractTheme] = await Promise.all([
          publicClient.readContract({ address: contractAddress, abi, functionName: "creatorName" }).catch(() => tipName),
          publicClient.readContract({ address: contractAddress, abi, functionName: "bio" }).catch(() => tipBio),
          publicClient.readContract({ address: contractAddress, abi, functionName: "totalNativeTips" }).catch(() => 0n),
          publicClient.readContract({ address: contractAddress, abi, functionName: "tipCount" }).catch(() => 0n),
          publicClient.readContract({ address: contractAddress, abi, functionName: "getRecentTips", args: [25n] }).catch(() => []),
          publicClient.readContract({ address: contractAddress, abi, functionName: "theme" }).catch(() => theme),
        ]);
        setTipName(String(cname || tipName));
        setTipBio(String(bio || ""));
        setTipTotalNative(BigInt((totalNative as bigint) || 0n));
        setTipCount(Number((count as bigint) || 0n));
        if (Array.isArray(tips)) {
          const typedTips = tips as Array<{ tipper: Address; token: Address; amount: bigint; timestamp: bigint; note: string }>;
          setTipRecords(typedTips);
          // Resolve ERC-20 token symbols, decimals, and live withdrawable contract balances
          const erc20Addrs = Array.from(
            new Set(
              typedTips
                .map((t) => t.token)
                .filter((addr) => addr && addr.toLowerCase() !== zeroAddress.toLowerCase())
                .map((addr) => getAddress(addr)),
            ),
          ).slice(0, 8);
          if (erc20Addrs.length > 0) {
            const resolvedEntries = await Promise.all(
              erc20Addrs.map(async (tokAddr) => {
                const [sym, dec, tokBal] = await Promise.all([
                  publicClient.readContract({ address: tokAddr, abi: ERC20_META_ABI, functionName: "symbol" }).catch(() => "ERC20"),
                  publicClient.readContract({ address: tokAddr, abi: ERC20_META_ABI, functionName: "decimals" }).catch(() => 18),
                  publicClient.readContract({ address: tokAddr, abi: ERC20_META_ABI, functionName: "balanceOf", args: [contractAddress] }).catch(() => 0n),
                ]);
                return [
                  tokAddr.toLowerCase(),
                  { symbol: String(sym || "ERC20"), decimals: Number(dec || 18), contractBalance: BigInt((tokBal as bigint) || 0n) },
                ] as const;
              }),
            );
            if (reqId === stateReqIdRef.current) {
              setTipTokenMeta(Object.fromEntries(resolvedEntries));
            }
          }
        }
        if (typeof contractTheme === "string" && contractTheme in STUDIO_THEMES) {
          setTheme(contractTheme as StudioThemeKey);
        }
      } else if (moduleType === "token") {
        const [name, symbol, decimals, supply, mintable, burnable, userBal] = await Promise.all([
          publicClient.readContract({ address: contractAddress, abi, functionName: "name" }).catch(() => tokName),
          publicClient.readContract({ address: contractAddress, abi, functionName: "symbol" }).catch(() => "TOKEN"),
          publicClient.readContract({ address: contractAddress, abi, functionName: "decimals" }).catch(() => 18),
          publicClient.readContract({ address: contractAddress, abi, functionName: "totalSupply" }).catch(() => 0n),
          publicClient.readContract({ address: contractAddress, abi, functionName: "mintable" }).catch(() => false),
          publicClient.readContract({ address: contractAddress, abi, functionName: "burnable" }).catch(() => false),
          connectedAddress
            ? publicClient.readContract({ address: contractAddress, abi, functionName: "balanceOf", args: [connectedAddress] }).catch(() => 0n)
            : Promise.resolve(0n),
        ]);
        setTokName(String(name || tokName));
        setTokSymbol(String(symbol || "TOKEN"));
        setTokDecimals(Number(decimals || 18));
        setTokSupply(BigInt((supply as bigint) || 0n));
        setTokMintable(Boolean(mintable));
        setTokBurnable(Boolean(burnable));
        setTokUserBal(BigInt((userBal as bigint) || 0n));
      } else if (moduleType === "edition") {
        const [name, symbol, desc, maxSup, totalM, price, maxPer, artStyle, userM] = await Promise.all([
          publicClient.readContract({ address: contractAddress, abi, functionName: "name" }).catch(() => edName),
          publicClient.readContract({ address: contractAddress, abi, functionName: "symbol" }).catch(() => "EDN"),
          publicClient.readContract({ address: contractAddress, abi, functionName: "description" }).catch(() => edDesc),
          publicClient.readContract({ address: contractAddress, abi, functionName: "maxSupply" }).catch(() => 500n),
          publicClient.readContract({ address: contractAddress, abi, functionName: "totalMinted" }).catch(() => 0n),
          publicClient.readContract({ address: contractAddress, abi, functionName: "mintPrice" }).catch(() => 0n),
          publicClient.readContract({ address: contractAddress, abi, functionName: "maxPerWallet" }).catch(() => 5n),
          publicClient.readContract({ address: contractAddress, abi, functionName: "artStyle" }).catch(() => 0),
          connectedAddress
            ? publicClient.readContract({ address: contractAddress, abi, functionName: "mintedByWallet", args: [connectedAddress] }).catch(() => 0n)
            : Promise.resolve(0n),
        ]);
        setEdName(String(name || edName));
        setEdSymbol(String(symbol || "EDN"));
        setEdDesc(String(desc || ""));
        setEdMaxSupply(BigInt((maxSup as bigint) || 500n));
        const mintedNum = BigInt((totalM as bigint) || 0n);
        setEdTotalMinted(mintedNum);
        setEdMintPrice(BigInt((price as bigint) || 0n));
        setEdMaxPerWallet(BigInt((maxPer as bigint) || 5n));
        setEdUserMinted(BigInt((userM as bigint) || 0n));

        const styleMap: StudioThemeKey[] = ["cobalt", "obsidian", "forest", "terracotta"];
        const mappedTheme = styleMap[Number(artStyle)] || "cobalt";
        setTheme(mappedTheme);

        if (mintedNum > 0n) {
          try {
            const uri = (await publicClient.readContract({
              address: contractAddress,
              abi,
              functionName: "tokenURI",
              args: [1n],
            })) as string;
            if (uri && uri.startsWith("data:application/json;base64,")) {
              const jsonStr = atob(uri.replace("data:application/json;base64,", ""));
              const parsed = JSON.parse(jsonStr) as { image?: string };
              if (parsed.image) setEdSvgDataUri(parsed.image);
            }
          } catch {
            // Keep inline SVG fallback.
          }
        }
      } else if (moduleType === "poll") {
        const res = (await publicClient
          .readContract({ address: contractAddress, abi, functionName: "getResults" })
          .catch(() => null)) as readonly [string, bigint, bigint, string[], bigint[]] | null;
        if (res) {
          setPollQuestion(res[0]);
          setPollClosesAt(Number(res[1]));
          setPollTotalVotes(Number(res[2]));
          setPollOptions(Array.from(res[3]));
          setPollTallies(res[4].map((v) => Number(v)));
        }
        if (connectedAddress) {
          const [voted, choice] = await Promise.all([
            publicClient.readContract({ address: contractAddress, abi, functionName: "hasVoted", args: [connectedAddress] }).catch(() => false),
            publicClient.readContract({ address: contractAddress, abi, functionName: "voterChoice", args: [connectedAddress] }).catch(() => 0),
          ]);
          setPollHasVoted(Boolean(voted));
          setPollChoice(Number(choice || 0));
        }
      }
    } finally {
      if (reqId === stateReqIdRef.current) {
        setLoading(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicClient, contractAddress, moduleType, connectedAddress, detectingModule, contractNotFound]);

  useEffect(() => {
    void readOnchainState();
  }, [readOnchainState]);

  const recordInteraction = (txHash: string) => {
    // Standalone user-hosted Mini Apps stay 100% on Cloudflare + direct RPC (0% Railway load!)
    if (standaloneMode) return;
    void fetch("/api/studio/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chainId, contractAddress, txHash }),
    }).catch(() => {});
  };

  const getWalletRequest = useCallback(async (): Promise<WalletRpcRequest | null> => {
    const provider = await connector?.getProvider?.().catch(() => null);
    if (provider && typeof (provider as { request?: unknown }).request === "function") {
      return (args) => (provider as { request: WalletRpcRequest }).request(args);
    }
    if (walletClient && typeof walletClient.request === "function") {
      return (args) =>
        (walletClient as unknown as { request: WalletRpcRequest }).request(args);
    }
    return null;
  }, [connector, walletClient]);

  const runContractWrite = async (
    functionName: string,
    args: unknown[],
    valueWei: bigint,
    successText: string,
  ): Promise<boolean> => {
    if (!connectedAddress) return false;
    setTxBusy(true);
    setTxError(null);
    setTxNotice(null);
    try {
      if (!isOnChain) {
        const switched = await switchToSweepChain();
        if (!switched) {
          throw new Error(`Switch your wallet to ${sweepChain.label} first.`);
        }
      }
      const { abi } = getModuleArtifact(moduleType);
      const data = encodeFunctionData({ abi, functionName, args });
      const walletRequest = await getWalletRequest();
      const hash = await sendBuilderAttributedCall({
        chainId,
        account: getAddress(connectedAddress),
        to: contractAddress,
        data,
        value: valueWei,
        walletClient,
        walletRequest,
        publicClient,
        builderCode: creatorBuilderCode,
        builderCodeMode,
      });
      setLastTxHash(hash);
      setTxNotice(successText);
      recordInteraction(hash);
      await readOnchainState();
      return true;
    } catch (err) {
      if (isUserRejectedRequest(err)) {
        setTxError("Transaction cancelled in wallet.");
      } else {
        setTxError(err instanceof Error ? err.message : "Transaction failed.");
      }
      return false;
    } finally {
      setTxBusy(false);
    }
  };

  const handleWatchToken = async () => {
    try {
      if (isConnected && !isOnChain) {
        await switchToSweepChain();
      }
      if (walletClient && typeof walletClient.watchAsset === "function") {
        await walletClient.watchAsset({
          type: "ERC20",
          options: { address: contractAddress, symbol: tokSymbol, decimals: tokDecimals },
        });
        setWatchTokenNote(`Added $${tokSymbol} to wallet`);
        window.setTimeout(() => setWatchTokenNote(null), 2600);
        return;
      }
      const req = await getWalletRequest();
      if (!req) return;
      await req({
        method: "wallet_watchAsset",
        params: {
          type: "ERC20",
          options: { address: contractAddress, symbol: tokSymbol, decimals: tokDecimals },
        } as unknown as unknown[],
      });
      setWatchTokenNote(`Added $${tokSymbol} to wallet`);
      window.setTimeout(() => setWatchTokenNote(null), 2600);
    } catch {
      // Wallet declined or doesn't support wallet_watchAsset.
    }
  };

  const palette = STUDIO_THEMES[theme] || STUDIO_THEMES.cobalt;
  const modSpec = getModuleSpec(moduleType);

  // Live title & live stat for X Share Card
  const liveDisplay = useMemo(() => {
    if (moduleType === "guestbook") {
      return {
        title: gbTitle,
        subtitle: gbGreeting || "Sign permanently onchain.",
        statLabel: "SIGNATURES",
        statValue: `${gbEntryCount} signed`,
      };
    }
    if (moduleType === "tipjar") {
      return {
        title: tipName,
        subtitle: tipBio || "Non-custodial onchain Tip Jar.",
        statLabel: "TOTAL TIPPED",
        statValue: `${Number(formatEther(tipTotalNative)).toFixed(4)} ${nativeSym}`,
      };
    }
    if (moduleType === "token") {
      return {
        title: tokName,
        subtitle: `${Number(formatUnits(tokSupply, tokDecimals)).toLocaleString("en-US")} ${tokSymbol} on ${sweepChain.label}`,
        statLabel: "SYMBOL",
        statValue: tokSymbol,
      };
    }
    if (moduleType === "edition") {
      return {
        title: edName,
        subtitle: edDesc || "100% Onchain SVG Edition.",
        statLabel: "MINTED",
        statValue: `${edTotalMinted.toString()} / ${edMaxSupply.toString()}`,
      };
    }
    return {
      title: pollQuestion,
      subtitle: `${pollTotalVotes} verifiable onchain vote${pollTotalVotes === 1 ? "" : "s"}`,
      statLabel: "VOTES",
      statValue: `${pollTotalVotes} votes`,
    };
  }, [
    moduleType,
    gbTitle,
    gbGreeting,
    gbEntryCount,
    tipName,
    tipBio,
    tipTotalNative,
    nativeSym,
    tokName,
    tokSupply,
    tokDecimals,
    tokSymbol,
    sweepChain.label,
    edName,
    edDesc,
    edTotalMinted,
    edMaxSupply,
    pollQuestion,
    pollTotalVotes,
  ]);

  const shareUrl = `${getReferralBaseUrl()}/studio/app/${chainId}/${contractAddress}`;
  const ogQuery = new URLSearchParams({
    module: moduleType,
    title: liveDisplay.title,
    subtitle: liveDisplay.subtitle,
    chain: sweepChain.label,
    address: contractAddress,
    creator: ownerAddr || deployment?.creator_address || "",
    s1l: liveDisplay.statLabel,
    s1v: liveDisplay.statValue,
    theme,
  }).toString();

  const pollIsOpen = pollClosesAt === 0 || Date.now() / 1000 < pollClosesAt;
  const edProgressPct =
    edMaxSupply > 0n ? Math.min(100, Number((edTotalMinted * 100n) / edMaxSupply)) : 0;

  if (contractNotFound) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 py-10 sm:px-6">
        <div className="rounded-[26px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-7 text-center shadow-[var(--ds-shadow-soft)]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] font-mono text-[18px] text-[var(--ds-text-muted)]">
            404
          </div>
          <h1 className="editorial-heading mt-4 text-[30px] font-semibold text-[var(--ds-text-primary)]">
            No Studio contract found on {sweepChain.label}
          </h1>
          <p className="mt-2 text-[14px] text-[var(--ds-text-secondary)]">
            Address <code className="font-mono text-[12px]">{shortAddr(contractAddress)}</code> does not have a verified DustSwap Studio module deployed on {sweepChain.label}.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/studio"
              className="inline-flex min-h-[46px] items-center justify-center rounded-[14px] bg-[var(--ds-accent)] px-6 py-2.5 text-[14px] font-semibold text-white shadow-[0_2px_0_var(--ds-indigo-deep)]"
            >
              Launch Your Own App in Studio →
            </Link>
            <a
              href={`${sweepChain.explorerUrl}/address/${contractAddress}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[46px] items-center justify-center rounded-[14px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-app)] px-5 py-2.5 text-[13px] font-semibold text-[var(--ds-text-primary)]"
            >
              View on {sweepChain.explorerName} ↗
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={standaloneMode ? "w-full" : "mx-auto w-full max-w-[960px] px-4 py-6 sm:px-6 sm:py-8"}>
      {/* Top Breadcrumb + Share Bar */}
      {!standaloneMode && (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/studio"
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--ds-text-secondary)] hover:border-[var(--ds-accent)] hover:text-[var(--ds-accent)]"
        >
          ← Back to Onchain Studio
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`${sweepChain.explorerUrl}/address/${contractAddress}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3.5 py-1.5 font-mono text-[11px] text-[var(--ds-text-secondary)] hover:text-[var(--ds-accent)]"
          >
            <SweepNetworkIcon chainId={chainId} className="h-3.5 w-3.5 rounded-full" decorative />
            {shortAddr(contractAddress)} ↗
          </a>

          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(contractAddress).then(() => {
                setCopiedContract(true);
                window.setTimeout(() => setCopiedContract(false), 1800);
              }).catch(() => {});
            }}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-1.5 font-mono text-[11px] font-semibold text-[var(--ds-text-secondary)] hover:border-[var(--ds-accent)] hover:text-[var(--ds-accent)]"
          >
            {copiedContract ? "✓ Copied" : "Copy CA"}
          </button>

          <Link
            href={`/studio?tab=publish&chainId=${chainId}&address=${contractAddress}&module=${moduleType}`}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[var(--ds-accent)] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:opacity-95"
          >
            Publish Web App →
          </Link>

          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#161513] px-4 py-1.5 text-[12px] font-semibold text-[#FCFBF8] dark:bg-[#F4EFE6] dark:text-[#12110F]"
          >
            Share on X
          </button>
        </div>
      </div>
      )}

      {/* Main Live Interactive App Card */}
      <section className="ds-card-rise overflow-hidden rounded-[26px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] shadow-[var(--ds-shadow-soft)]">
        <div className="h-2 w-full" style={{ backgroundColor: palette.accent }} />

        <div className="p-5 sm:p-7">
          {/* App Header — avoid flashing placeholder module/token copy while detecting an unindexed contract */}
          {detectingModule || (!deployment && loading) ? (
            <div className="space-y-3 py-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1 font-mono text-[11px] text-[var(--ds-text-muted)]">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--ds-accent)]" />
                  Inspecting {shortAddr(contractAddress)} on {sweepChain.label}…
                </span>
              </div>
              <div className="ds-shimmer-bar h-10 w-2/3 max-w-[360px] rounded-[12px] bg-[var(--ds-bg-app)]" />
              <div className="ds-shimmer-bar h-5 w-1/2 max-w-[280px] rounded-[8px] bg-[var(--ds-bg-app)]" />
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="ds-shimmer-bar h-28 rounded-[18px] bg-[var(--ds-bg-app)]" />
                <div className="ds-shimmer-bar h-28 rounded-[18px] bg-[var(--ds-bg-app)]" />
              </div>
            </div>
          ) : (
            <>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-3 py-1 font-mono text-[11px] font-semibold uppercase ${
                theme === "forest"
                  ? "bg-[var(--ds-success-bg)] text-[var(--ds-success-text)]"
                  : theme === "terracotta"
                    ? "bg-[#FDECE4] text-[#C2410C] dark:bg-[#C2410C]/20 dark:text-[#FB923C]"
                    : theme === "obsidian"
                      ? "bg-[#161513] text-[#F4EFE6] dark:bg-[#4F7BFF]/20 dark:text-[#8FB0FF]"
                      : "bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
              }`}
            >
              {modSpec.label}
            </span>
            <span className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1 font-mono text-[11px] text-[var(--ds-text-secondary)]">
              {sweepChain.label}
            </span>
            {ownerAddr && (
              <span className="rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] px-3 py-1 font-mono text-[11px] text-[var(--ds-text-muted)]">
                Owner {shortAddr(ownerAddr)}
              </span>
            )}
          </div>

          <h1 className="editorial-heading mt-3 text-[34px] font-semibold leading-[1.08] text-[var(--ds-text-primary)] sm:text-[42px]">
            {liveDisplay.title}
          </h1>
          <p className="mt-2 max-w-[660px] text-[14px] text-[var(--ds-text-secondary)] sm:text-[15px]">
            {liveDisplay.subtitle}
          </p>

          {txNotice && (
            <div className="ds-badge-pop mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#157347]/40 bg-[var(--ds-success-bg)] px-4 py-3 text-[13px] font-medium text-[var(--ds-success-text)]">
              <span>✓ {txNotice}</span>
              <div className="flex items-center gap-3">
                {lastTxHash && (
                  <a
                    href={`${sweepChain.explorerUrl}/tx/${lastTxHash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-[12px] underline"
                  >
                    View tx ↗
                  </a>
                )}
                {standaloneMode ? (
                  <a
                    href={`https://x.com/intent/tweet?text=${encodeURIComponent(`Just interacted live onchain with "${liveDisplay.title}" on ${sweepChain.label}:`)}&url=${encodeURIComponent(typeof window !== "undefined" ? window.location.href : "")}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold underline"
                  >
                    Share on X ↗
                  </a>
                ) : (
                  <button type="button" onClick={() => setShareOpen(true)} className="font-semibold underline">
                    Share on X
                  </button>
                )}
              </div>
            </div>
          )}

          {txError && (
            <div className="mt-4 rounded-[14px] border border-[#F1B4B4] bg-[var(--ds-danger-bg)] px-4 py-3 text-[13px] text-[var(--ds-danger-text)]">
              {txError}
            </div>
          )}

          {/* ==================== MODULE 1: GUESTBOOK ==================== */}
          {moduleType === "guestbook" && (
            <div className="mt-6 grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
              <div className="rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4 sm:p-5">
                <h2 className="editorial-heading text-[22px] font-semibold text-[var(--ds-text-primary)]">
                  Sign this wall permanently
                </h2>
                <p className="mt-1 text-[12px] text-[var(--ds-text-secondary)]">
                  {gbSignFee > 0n
                    ? `Minimum sign fee: ${formatEther(gbSignFee)} ${nativeSym}`
                    : `Free to sign (gas only) · optional tip goes directly to creator`}
                </p>

                <textarea
                  rows={3}
                  maxLength={280}
                  value={gbMessage}
                  onChange={(e) => setGbMessage(e.target.value)}
                  placeholder="Write your GM or permanent onchain note…"
                  className="mt-3 w-full rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                />

                <div className="mt-3">
                  <label className="mb-1 block font-mono text-[11px] uppercase text-[var(--ds-text-muted)]">
                    {gbSignFee > 0n
                      ? `Optional Extra Tip (+${formatEther(gbSignFee)} ${nativeSym} fee)`
                      : `Optional Tip (${nativeSym})`}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={gbExtraTip}
                    onChange={(e) => setGbExtraTip(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3 py-2 font-mono text-[13px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>

                <div className="mt-4">
                  {!isConnected ? (
                    <WalletConnectButton connectLabel="Connect Wallet to Sign" />
                  ) : (
                    <button
                      type="button"
                      disabled={txBusy || isSwitching || !gbMessage.trim()}
                      onClick={() => {
                        const cleanMsg = gbMessage.trim();
                        if (utf8ByteLength(cleanMsg) > 280) {
                          setTxError("Message exceeds 280 UTF-8 bytes (try shortening emojis or text).");
                          return;
                        }
                        let sendVal = gbSignFee;
                        if (gbExtraTip.trim()) {
                          try {
                            const extra = parseEther(gbExtraTip.trim().replace(/,/g, "."));
                            if (extra < 0n) {
                              setTxError("Tip amount cannot be negative.");
                              return;
                            }
                            sendVal = gbSignFee + extra;
                          } catch {
                            setTxError("Enter a valid numeric tip amount.");
                            return;
                          }
                        }
                        void runContractWrite("sign", [cleanMsg], sendVal, "Signed permanently onchain!").then(
                          (ok) => {
                            if (ok) {
                              setGbMessage("");
                              setGbExtraTip("");
                            }
                          },
                        );
                      }}
                      className="inline-flex min-h-[46px] w-full items-center justify-center rounded-[14px] px-5 py-2.5 text-[14px] font-semibold text-white shadow-[0_2px_0_rgba(0,0,0,0.2)] disabled:opacity-55"
                      style={{ backgroundColor: palette.accent }}
                    >
                      {txBusy ? "Submitting…" : !isOnChain ? `Switch to ${sweepChain.label} & Sign` : "Sign Guestbook Onchain"}
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
                    Live Onchain Wall ({gbEntryCount})
                  </span>
                </div>
                {loading ? (
                  <div className="ds-shimmer-bar h-24 rounded-[16px] bg-[var(--ds-bg-app)]" />
                ) : gbEntries.length === 0 ? (
                  <div className="rounded-[18px] border border-dashed border-[var(--ds-border-strong)] p-6 text-center text-[13px] text-[var(--ds-text-secondary)]">
                    No signatures yet — be the very first onchain signer!
                  </div>
                ) : (
                  gbEntries.map((entry, idx) => (
                    <div
                      key={`${entry.author}-${idx}`}
                      className="rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4"
                    >
                      <p className="text-[14px] leading-relaxed text-[var(--ds-text-primary)]">{entry.message}</p>
                      <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-[var(--ds-text-muted)]">
                        <span>{shortAddr(entry.author)}</span>
                        <span>
                          {entry.tipAmount > 0n ? `+${formatEther(entry.tipAmount)} ${nativeSym} · ` : ""}
                          {formatTs(entry.timestamp)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ==================== MODULE 2: TIP JAR ==================== */}
          {moduleType === "tipjar" && (
            <div className="mt-6 grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
              <div className="rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4 sm:p-5">
                <h2 className="editorial-heading text-[22px] font-semibold text-[var(--ds-text-primary)]">
                  Send a direct onchain tip
                </h2>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {(chainId === 5042 ? ["1", "5", "20"] : ["0.001", "0.005", "0.02"]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTipAmountInput(preset)}
                      className={`min-h-[40px] rounded-[12px] border font-mono text-[12px] font-semibold transition-colors ${
                        tipAmountInput === preset
                          ? "border-[var(--ds-accent)] bg-[var(--ds-bg-soft)] text-[var(--ds-accent)]"
                          : "border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] text-[var(--ds-text-primary)]"
                      }`}
                    >
                      {preset} {nativeSym}
                    </button>
                  ))}
                </div>
                <div className="mt-3">
                  <label className="mb-1 block font-mono text-[11px] uppercase text-[var(--ds-text-muted)]">
                    Tip Amount ({nativeSym})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={tipAmountInput}
                    onChange={(e) => setTipAmountInput(e.target.value)}
                    className="w-full rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3.5 py-2.5 font-mono text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>
                <div className="mt-3">
                  <label className="mb-1 block font-mono text-[11px] uppercase text-[var(--ds-text-muted)]">
                    Onchain Note
                  </label>
                  <input
                    type="text"
                    maxLength={180}
                    value={tipNoteInput}
                    onChange={(e) => setTipNoteInput(e.target.value)}
                    placeholder="Say thanks or drop your handle…"
                    className="w-full rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3.5 py-2.5 text-[14px] text-[var(--ds-text-primary)] focus:border-[var(--ds-accent)] focus:outline-none"
                  />
                </div>

                <div className="mt-4">
                  {!isConnected ? (
                    <WalletConnectButton connectLabel="Connect Wallet to Tip" />
                  ) : (
                    <button
                      type="button"
                      disabled={txBusy || isSwitching}
                      onClick={() => {
                        const cleanNote = tipNoteInput.trim() || "GM!";
                        if (utf8ByteLength(cleanNote) > 200) {
                          setTxError("Tip note exceeds 200 UTF-8 bytes.");
                          return;
                        }
                        let wei = 0n;
                        try {
                          wei = parseEther(tipAmountInput.trim() || "0");
                        } catch {
                          setTxError("Enter a valid numeric tip amount.");
                          return;
                        }
                        if (wei <= 0n) {
                          setTxError("Tip amount must be greater than 0.");
                          return;
                        }
                        void runContractWrite("tip", [cleanNote], wei, "Tip sent onchain!").then(
                          (ok) => {
                            if (ok) setTipNoteInput("");
                          },
                        );
                      }}
                      className="inline-flex min-h-[46px] w-full items-center justify-center rounded-[14px] px-5 py-2.5 text-[14px] font-semibold text-white disabled:opacity-55"
                      style={{ backgroundColor: palette.accent }}
                    >
                      {txBusy
                        ? "Sending tip…"
                        : !isOnChain
                          ? `Switch to ${sweepChain.label} & Send Tip`
                          : `Send ${tipAmountInput} ${nativeSym} Tip`}
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
                  Supporter Wall ({tipCount} tips · {Number(formatEther(tipTotalNative)).toFixed(4)} {nativeSym})
                </div>
                {tipRecords.length === 0 ? (
                  <div className="rounded-[18px] border border-dashed border-[var(--ds-border-strong)] p-6 text-center text-[13px] text-[var(--ds-text-secondary)]">
                    No tips yet — be the first supporter on the wall!
                  </div>
                ) : (
                  tipRecords.map((t, idx) => {
                    const isNative = !t.token || t.token.toLowerCase() === zeroAddress.toLowerCase();
                    const tokInfo = !isNative ? tipTokenMeta[t.token.toLowerCase()] : undefined;
                    const formattedAmt = isNative
                      ? `${Number(formatEther(t.amount)).toFixed(4)} ${nativeSym}`
                      : tokInfo
                        ? `${Number(formatUnits(t.amount, tokInfo.decimals)).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${tokInfo.symbol}`
                        : `${t.amount.toString()} ERC-20`;
                    return (
                      <div key={idx} className="rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4">
                        <div className="flex items-center justify-between font-mono text-[12px]">
                          <span className="font-semibold text-[var(--ds-text-primary)]">{shortAddr(t.tipper)}</span>
                          <span style={{ color: palette.accent }}>+{formattedAmt}</span>
                        </div>
                        {t.note && <p className="mt-1 text-[13px] text-[var(--ds-text-secondary)]">{t.note}</p>}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ==================== MODULE 3: ERC-20 TOKEN ==================== */}
          {moduleType === "token" && (() => {
            const supplyFmt = formatCompactTokenAmount(tokSupply, tokDecimals);
            const balFmt = formatCompactTokenAmount(tokUserBal, tokDecimals);
            return (
            <div className="mt-6 space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="min-w-0 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4">
                  <div className="font-mono text-[10px] uppercase text-[var(--ds-text-muted)]">Ticker</div>
                  <div className="editorial-heading mt-1 truncate text-[22px] font-semibold sm:text-[24px]" title={`$${tokSymbol}`}>
                    ${tokSymbol}
                  </div>
                </div>
                <div className="min-w-0 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4">
                  <div className="font-mono text-[10px] uppercase text-[var(--ds-text-muted)]">Total Supply</div>
                  <div
                    className="mt-1 truncate font-mono text-[15px] font-semibold sm:text-[16px]"
                    title={`${supplyFmt.exact} ${tokSymbol}`}
                  >
                    {supplyFmt.short}
                  </div>
                </div>
                <div className="min-w-0 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4">
                  <div className="font-mono text-[10px] uppercase text-[var(--ds-text-muted)]">Your Balance</div>
                  <div
                    className="mt-1 truncate font-mono text-[15px] font-semibold text-[var(--ds-accent)] sm:text-[16px]"
                    title={`${balFmt.exact} ${tokSymbol}`}
                  >
                    {balFmt.short}
                  </div>
                </div>
                <div className="min-w-0 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4">
                  <div className="font-mono text-[10px] uppercase text-[var(--ds-text-muted)]">Policy</div>
                  <div className="mt-1 truncate font-mono text-[12px] font-semibold">
                    {tokMintable ? "Mintable" : "Fixed"} · {tokBurnable ? "Burnable" : "Standard"}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void handleWatchToken()}
                  className="inline-flex min-h-[44px] items-center rounded-[14px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-app)] px-5 text-[13px] font-semibold text-[var(--ds-text-primary)] hover:border-[var(--ds-accent)]"
                >
                  {watchTokenNote || `+ Add $${tokSymbol} to Wallet`}
                </button>
              </div>

              {(tokBurnable || (isOwner && tokMintable)) && isConnected && (
                <div className="rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4 sm:p-5">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--ds-text-muted)]">
                    Token Actions
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={tokActionAmount}
                      onChange={(e) => setTokActionAmount(e.target.value)}
                      placeholder="Amount of tokens"
                      className="rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3.5 py-2.5 font-mono text-[14px]"
                    />
                    {isOwner && tokMintable && (
                      <input
                        type="text"
                        value={tokMintRecipient}
                        onChange={(e) => setTokMintRecipient(e.target.value)}
                        placeholder={`Mint to (default ${shortAddr(connectedAddress || "")})`}
                        className="rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] px-3.5 py-2.5 font-mono text-[13px]"
                      />
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2.5">
                    {tokBurnable && (
                      <button
                        type="button"
                        disabled={txBusy || isSwitching}
                        onClick={() => {
                          let units = 0n;
                          try {
                            units = parseUnits(tokActionAmount.trim().replace(/,/g, ".") || "0", tokDecimals);
                          } catch {
                            setTxError("Enter a valid numeric token amount.");
                            return;
                          }
                          if (units <= 0n) {
                            setTxError("Burn amount must be greater than 0.");
                            return;
                          }
                          if (units > tokUserBal) {
                            setTxError("Burn amount exceeds your token balance.");
                            return;
                          }
                          void runContractWrite("burn", [units], 0n, `Burned ${tokActionAmount} ${tokSymbol}!`);
                        }}
                        className="inline-flex min-h-[42px] items-center rounded-[12px] border border-[#F1B4B4] bg-[var(--ds-danger-bg)] px-4 text-[13px] font-semibold text-[var(--ds-danger-text)] disabled:opacity-55"
                      >
                        {!isOnChain ? `Switch & Burn ${tokSymbol}` : `Burn ${tokActionAmount} ${tokSymbol}`}
                      </button>
                    )}
                    {isOwner && tokMintable && (
                      <>
                        <button
                          type="button"
                          disabled={txBusy || isSwitching}
                          onClick={() => {
                            let units = 0n;
                            try {
                              units = parseUnits(tokActionAmount.trim().replace(/,/g, ".") || "0", tokDecimals);
                            } catch {
                              setTxError("Enter a valid numeric token amount.");
                              return;
                            }
                            if (units <= 0n) {
                              setTxError("Mint amount must be greater than 0.");
                              return;
                            }
                            const rawDest = tokMintRecipient.trim() || connectedAddress || "";
                            if (!isAddress(rawDest)) {
                              setTxError("Enter a valid 0x recipient address to mint to.");
                              return;
                            }
                            void runContractWrite("mint", [getAddress(rawDest), units], 0n, `Minted ${tokActionAmount} ${tokSymbol}!`);
                          }}
                          className="inline-flex min-h-[42px] items-center rounded-[12px] bg-[var(--ds-accent)] px-4 text-[13px] font-semibold text-white disabled:opacity-55"
                        >
                          {!isOnChain ? `Switch & Mint ${tokSymbol}` : `Mint ${tokActionAmount} ${tokSymbol}`}
                        </button>
                        <button
                          type="button"
                          disabled={txBusy || isSwitching}
                          onClick={() =>
                            void runContractWrite("lockMinting", [], 0n, "Minting permanently locked onchain!")
                          }
                          className="inline-flex min-h-[42px] items-center rounded-[12px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] px-4 text-[13px] font-semibold text-[var(--ds-text-primary)] disabled:opacity-55"
                        >
                          {!isOnChain ? "Switch & Lock Minting" : "Permanently Lock Minting"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
            );
          })()}

          {/* ==================== MODULE 4: ONCHAIN SVG EDITION NFT ==================== */}
          {moduleType === "edition" && (
            <div className="mt-6 grid gap-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
              <div className="mx-auto w-full max-w-[320px] overflow-hidden rounded-[22px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] shadow-sm">
                {edSvgDataUri ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={edSvgDataUri} alt={edName} className="aspect-square w-full object-cover" />
                ) : (
                  <svg viewBox="0 0 600 600" className="h-auto w-full">
                    <rect width="600" height="600" fill={palette.bg} />
                    <rect x="28" y="28" width="544" height="544" rx="28" fill="none" stroke={palette.accent} strokeWidth="2.5" opacity="0.4" />
                    <circle cx="300" cy="255" r="118" fill="none" stroke={palette.accent} strokeWidth="3.5" />
                    <circle cx="300" cy="255" r="82" fill={palette.accent} opacity="0.16" />
                    <circle cx="300" cy="255" r="44" fill={palette.accent} />
                    <text
                      x="300"
                      y="438"
                      textAnchor="middle"
                      style={{
                        fontFamily: "var(--font-editorial), Georgia, serif",
                        fontSize: edName.length > 28 ? "19px" : edName.length > 20 ? "24px" : "30px",
                        fontWeight: 600,
                      }}
                      fill={palette.ink}
                    >
                      {edName.slice(0, 40)}
                    </text>
                    <text x="300" y="482" textAnchor="middle" fontFamily="monospace" fontSize="18" fill={palette.accent}>
                      EDITION #{(edTotalMinted < edMaxSupply ? edTotalMinted + 1n : edMaxSupply).toString()} / {edMaxSupply.toString()}
                    </text>
                    <text x="300" y="534" textAnchor="middle" fontFamily="monospace" fontSize="13" fill={palette.ink} opacity="0.6">
                      DUSTSWAP ONCHAIN STUDIO
                    </text>
                  </svg>
                )}
              </div>

              <div className="rounded-[20px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-5">
                <div className="flex items-center justify-between font-mono text-[12px]">
                  <span className="text-[var(--ds-text-muted)]">MINTED PROGRESS</span>
                  <span className="font-semibold text-[var(--ds-text-primary)]">
                    {edTotalMinted.toString()} / {edMaxSupply.toString()} ({edProgressPct}%)
                  </span>
                </div>
                <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[var(--ds-border-soft)]">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${edTotalMinted > 0n ? Math.max(3, edProgressPct) : 0}%`,
                      backgroundColor: palette.accent,
                    }}
                  />
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-3">
                    <div className="font-mono text-[10px] text-[var(--ds-text-muted)]">MINT PRICE</div>
                    <div className="mt-0.5 font-mono text-[15px] font-semibold">
                      {edMintPrice > 0n ? `${formatEther(edMintPrice)} ${nativeSym}` : "FREE MINT"}
                    </div>
                  </div>
                  <div className="rounded-[14px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-3">
                    <div className="font-mono text-[10px] text-[var(--ds-text-muted)]">YOUR LIMIT</div>
                    <div className="mt-0.5 font-mono text-[15px] font-semibold">
                      {edUserMinted.toString()} / {edMaxPerWallet.toString()} minted
                    </div>
                  </div>
                </div>

                {(() => {
                  const remainingSupply = edMaxSupply > edTotalMinted ? Number(edMaxSupply - edTotalMinted) : 0;
                  const remainingWallet = edMaxPerWallet > edUserMinted ? Number(edMaxPerWallet - edUserMinted) : 0;
                  const maxMintableNow = Math.min(20, remainingSupply, remainingWallet);
                  const effectiveQty = Math.max(1, Math.min(edQty, Math.max(1, maxMintableNow)));
                  const soldOut = remainingSupply <= 0;
                  const walletCapped = !soldOut && isConnected && remainingWallet <= 0;
                  return (
                    <div className="mt-4 flex items-center gap-3">
                      <div className="inline-flex items-center rounded-[12px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)]">
                        <button
                          type="button"
                          disabled={effectiveQty <= 1 || soldOut || walletCapped}
                          onClick={() => setEdQty(Math.max(1, effectiveQty - 1))}
                          className="h-11 w-10 font-mono text-[16px] font-semibold disabled:opacity-40"
                        >
                          −
                        </button>
                        <span className="w-8 text-center font-mono text-[14px] font-semibold">{effectiveQty}</span>
                        <button
                          type="button"
                          disabled={effectiveQty >= maxMintableNow || soldOut || walletCapped}
                          onClick={() => setEdQty(Math.min(maxMintableNow, effectiveQty + 1))}
                          className="h-11 w-10 font-mono text-[16px] font-semibold disabled:opacity-40"
                        >
                          +
                        </button>
                      </div>

                      {!isConnected ? (
                        <WalletConnectButton connectLabel="Connect Wallet to Mint" />
                      ) : (
                        <button
                          type="button"
                          disabled={txBusy || isSwitching || soldOut || walletCapped}
                          onClick={() =>
                            void runContractWrite(
                              "mint",
                              [BigInt(effectiveQty)],
                              edMintPrice * BigInt(effectiveQty),
                              `Minted ${effectiveQty} ${edName} edition${effectiveQty === 1 ? "" : "s"}!`,
                            )
                          }
                          className="inline-flex min-h-[46px] flex-1 items-center justify-center rounded-[14px] px-5 py-2.5 text-[14px] font-semibold text-white disabled:opacity-55"
                          style={{ backgroundColor: palette.accent }}
                        >
                          {soldOut
                            ? "Sold Out"
                            : walletCapped
                              ? "Wallet Limit Reached"
                              : txBusy
                                ? "Minting…"
                                : !isOnChain
                                  ? `Switch to ${sweepChain.label} & Mint`
                                  : `Mint ${effectiveQty} Edition${effectiveQty === 1 ? "" : "s"}`}
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {/* ==================== MODULE 5: ONCHAIN COMMUNITY POLL ==================== */}
          {moduleType === "poll" && (
            <div className="mt-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[12px] text-[var(--ds-text-muted)]">
                <span>
                  {pollIsOpen ? "● Voting Open" : "● Voting Closed"} · {pollTotalVotes} total vote
                  {pollTotalVotes === 1 ? "" : "s"}
                </span>
                {pollClosesAt > 0 && <span>{formatPollDeadline(pollClosesAt)}</span>}
              </div>

              <div className="space-y-2.5">
                {loading && pollOptions.length === 0 ? (
                  <>
                    <div className="ds-shimmer-bar h-16 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)]" />
                    <div className="ds-shimmer-bar h-16 rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)]" />
                  </>
                ) : (
                pollOptions.map((opt, idx) => {
                  const count = pollTallies[idx] || 0;
                  const pct = pollTotalVotes > 0 ? Math.round((count / pollTotalVotes) * 100) : 0;
                  const picked = pollHasVoted && pollChoice === idx;
                  return (
                    <div
                      key={`${opt}-${idx}`}
                      className="relative overflow-hidden rounded-[16px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] p-4"
                    >
                      <div
                        className="pointer-events-none absolute inset-y-0 left-0 transition-all duration-700"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: palette.accent,
                          opacity: 0.16,
                        }}
                      />
                      <div className="relative flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                        <div>
                          <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--ds-text-primary)]">
                            <span>{opt}</span>
                            {picked && (
                              <span
                                className="rounded-full px-2 py-0.5 font-mono text-[10px] uppercase"
                                style={{ backgroundColor: palette.soft, color: palette.accent }}
                              >
                                Your Vote
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[12px] text-[var(--ds-text-muted)]">
                            {count} vote{count === 1 ? "" : "s"} · {pct}%
                          </div>
                        </div>

                        {pollIsOpen && !pollHasVoted && (
                          isConnected ? (
                            <button
                              type="button"
                              disabled={txBusy || isSwitching}
                              onClick={() =>
                                void runContractWrite("vote", [idx], 0n, `Voted for "${opt}" onchain!`)
                              }
                              className="inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-[12px] px-4 text-[13px] font-semibold text-white disabled:opacity-55"
                              style={{ backgroundColor: palette.accent }}
                            >
                              {txBusy ? "Voting…" : !isOnChain ? `Switch & Vote` : "Vote Onchain"}
                            </button>
                          ) : (
                            <WalletConnectButton connectLabel="Connect to Vote" />
                          )
                        )}
                      </div>
                    </div>
                  );
                }))}
              </div>
            </div>
          )}

          {/* Owner Withdrawal Bar (Native proceeds + ERC-20 TipJar balances) */}
          {isOwner &&
            (contractBalanceWei > 0n ||
              (moduleType === "tipjar" && Object.values(tipTokenMeta).some((m) => m.contractBalance > 0n))) &&
            (moduleType === "guestbook" || moduleType === "tipjar" || moduleType === "edition") && (
              <div className="mt-6 space-y-3 rounded-[18px] border border-[#157347]/40 bg-[var(--ds-success-bg)] p-4">
                {contractBalanceWei > 0n && (
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <div className="font-mono text-[11px] font-semibold uppercase text-[var(--ds-success-text)]">
                        Contract Owner Treasury
                      </div>
                      <div className="text-[14px] font-semibold text-[var(--ds-text-primary)]">
                        {Number(formatEther(contractBalanceWei)).toFixed(5)} {nativeSym} ready to withdraw
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={txBusy || isSwitching}
                      onClick={() =>
                        void runContractWrite(
                          moduleType === "tipjar" ? "withdrawNative" : "withdraw",
                          [connectedAddress!],
                          0n,
                          "Proceeds withdrawn directly to your wallet!",
                        )
                      }
                      className="inline-flex min-h-[42px] items-center justify-center rounded-[12px] bg-[#157347] px-5 text-[13px] font-semibold text-white disabled:opacity-55"
                    >
                      {!isOnChain ? `Switch to ${sweepChain.label} & Withdraw` : "Withdraw to Owner Wallet"}
                    </button>
                  </div>
                )}

                {moduleType === "tipjar" &&
                  Object.entries(tipTokenMeta)
                    .filter(([, meta]) => meta.contractBalance > 0n)
                    .map(([tokAddr, meta]) => (
                      <div
                        key={tokAddr}
                        className="flex flex-col justify-between gap-3 border-t border-[#157347]/20 pt-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-center"
                      >
                        <div className="text-[14px] font-semibold text-[var(--ds-text-primary)]">
                          {Number(formatUnits(meta.contractBalance, meta.decimals)).toLocaleString("en-US", {
                            maximumFractionDigits: 4,
                          })}{" "}
                          {meta.symbol} ready to withdraw
                        </div>
                        <button
                          type="button"
                          disabled={txBusy || isSwitching}
                          onClick={() =>
                            void runContractWrite(
                              "withdrawToken",
                              [getAddress(tokAddr), connectedAddress!],
                              0n,
                              `Withdrew ${meta.symbol} tips to your wallet!`,
                            )
                          }
                          className="inline-flex min-h-[40px] items-center justify-center rounded-[12px] bg-[#157347] px-4 text-[12px] font-semibold text-white disabled:opacity-55"
                        >
                          {!isOnChain ? `Switch & Withdraw ${meta.symbol}` : `Withdraw ${meta.symbol}`}
                        </button>
                      </div>
                    ))}
              </div>
            )}
            </>
          )}
        </div>
      </section>

      {!standaloneMode && (
        <ShareXCardModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          eyebrow={`${modSpec.shortLabel} Live Card`}
          heading={`Share "${liveDisplay.title}" on X`}
          subline="Links straight to this interactive onchain app with a crisp 1200×630 editorial card."
          ogImagePath={`/api/og/studio.png?${ogQuery}`}
          shareUrl={shareUrl}
          defaultTweetText={`Interact live onchain with "${liveDisplay.title}" on ${sweepChain.label} via DustSwap Studio:`}
          downloadFilename={`dustswap-${moduleType}-${contractAddress.slice(2, 8)}.png`}
        />
      )}
    </div>
  );
}
