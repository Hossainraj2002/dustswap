import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAddress, isAddress, type Address } from "viem";
import { BUILDER_CODE } from "@/lib/builderCode";
import { SWEEP_CHAINS, getSweepChain } from "@/config/sweepChainConfig";
import {
  StudioLiveAppClient,
  type DeploymentMeta,
} from "@/components/studio/StudioLiveAppClient";

const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://app.dustswap.wtf").replace(/\/+$/, "");
const apiBaseUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001")
  .replace(/\/+$/, "")
  .replace(/\/api(?:\/.*)?$/, "");

async function fetchDeploymentServer(chainId: number, address: Address): Promise<DeploymentMeta | null> {
  try {
    const resp = await fetch(`${apiBaseUrl}/api/studio/deployments/${chainId}/${address}`, {
      next: { revalidate: 30 },
      signal: AbortSignal.timeout(4_000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { success?: boolean; deployment?: DeploymentMeta | null };
    return data.success && data.deployment ? data.deployment : null;
  } catch {
    return null;
  }
}

type RouteParams = { chainId: string; address: string };

export async function generateMetadata({
  params,
}: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const resolved = await params;
  const chainId = Number(resolved.chainId);
  if (!Number.isFinite(chainId) || !isAddress(resolved.address)) {
    return { title: "Onchain Studio App | DustSwap" };
  }

  const checksum = getAddress(resolved.address);
  const chain = getSweepChain(chainId);
  const deployment = await fetchDeploymentServer(chainId, checksum);

  const title = deployment?.title || `Live Onchain App on ${chain.label}`;
  const subtitle =
    deployment?.subtitle || `Interact live with ${checksum.slice(0, 6)}…${checksum.slice(-4)} on ${chain.label}.`;
  const moduleType = deployment?.module_type || "guestbook";
  const theme = deployment?.theme || "cobalt";

  const meta = deployment?.metadata || {};
  let s1l = "STATUS";
  let s1v = deployment?.interaction_count ? `${deployment.interaction_count} tx live` : "Live Onchain";
  if (moduleType === "token" && typeof meta.symbol === "string" && meta.symbol.trim()) {
    s1l = "TICKER";
    s1v = meta.symbol.trim().toUpperCase().slice(0, 12);
  } else if (moduleType === "edition" && meta.maxSupply) {
    s1l = "EDITION CAP";
    s1v = `${Number(meta.maxSupply).toLocaleString("en-US")} prints`;
  } else if (moduleType === "poll" && Array.isArray(meta.options)) {
    s1l = "OPTIONS";
    s1v = `${meta.options.length} choices`;
  } else if (moduleType === "guestbook") {
    s1l = "GM WALL";
    s1v = deployment?.interaction_count ? `${deployment.interaction_count} signed` : "Open Wall";
  } else if (moduleType === "tipjar") {
    s1l = "PAY LINK";
    s1v = "Native + ERC-20";
  }

  const ogQs = new URLSearchParams({
    module: moduleType,
    title,
    subtitle,
    chain: chain.label,
    address: checksum,
    creator: deployment?.creator_address || "",
    theme,
    s1l,
    s1v,
    builder: BUILDER_CODE,
  });
  const ogUrl = `${siteUrl}/api/og/studio.png?${ogQs.toString()}`;

  return {
    title: `${title} | DustSwap Onchain Studio`,
    description: subtitle,
    openGraph: {
      title: `${title} — Live on ${chain.label}`,
      description: subtitle,
      url: `${siteUrl}/studio/app/${chainId}/${checksum}`,
      images: [{ url: ogUrl, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} — Live on ${chain.label}`,
      description: subtitle,
      images: [ogUrl],
    },
  };
}

export default async function StudioLiveAppPage({
  params,
}: {
  params: Promise<RouteParams>;
}) {
  const resolved = await params;
  const chainId = Number(resolved.chainId);
  const supportedChain = SWEEP_CHAINS.some((c) => c.id === chainId);
  if (!Number.isFinite(chainId) || !supportedChain || !isAddress(resolved.address)) {
    notFound();
  }

  const checksum = getAddress(resolved.address);
  const deployment = await fetchDeploymentServer(chainId, checksum);

  return (
    <StudioLiveAppClient
      chainId={chainId}
      contractAddress={checksum}
      initialDeployment={deployment}
    />
  );
}
