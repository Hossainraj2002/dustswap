"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { useWalletConnection } from "@/hooks/useWalletConnection";
import { BASE_CHAIN_ID, NATIVE_ETH, USDC_ADDRESS } from "@/lib/tokens";

const OPENOCEAN_REFERRER_ADDRESS =
  process.env.NEXT_PUBLIC_OPENOCEAN_REFERRER_ADDRESS ||
  "0x0fd79f3ceaE7ddA5cFC15b35188E67EFAc542573";

const WIDGET_BASE_CONFIG = {
  variant: "compact",
  subvariant: "default",
  slippage: 0.01,
  fromChain: BASE_CHAIN_ID,
  toChain: BASE_CHAIN_ID,
  fromToken: NATIVE_ETH,
  toToken: USDC_ADDRESS,
  defaultChain: BASE_CHAIN_ID,
  defaultFromToken: NATIVE_ETH,
  defaultToToken: USDC_ADDRESS,
} as const;

const DUSTSWAP_OPENOCEAN_LIGHT_THEME = {
  palette: {
    primary: {
      main: "#1B4BFF",
    },
    secondary: {
      main: "#157347",
    },
    background: {
      default: "#FCFBF8",
      paper: "#EFE9DC",
    },
    text: {
      primary: "#161513",
      secondary: "#57524A",
    },
    grey: {
      200: "#EFE9DC",
      300: "#DDD5C7",
      700: "#57524A",
      800: "#161513",
    },
  },
  shape: {
    borderRadius: 12,
    borderRadiusSecondary: 12,
    borderRadiusTertiary: 18,
  },
  typography: {
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
  },
  container: {
    border: "1px solid #DDD5C7",
    boxShadow: "0 2px 0 #DDD5C7, 0 12px 28px rgba(22, 21, 19, 0.05)",
    borderRadius: "18px",
  },
  playground: {
    background: "#F4EFE6",
  },
  components: {
    MuiCard: {
      defaultProps: { variant: "filled" },
    },
    MuiTabs: {
      styleOverrides: {
        root: {
          backgroundColor: "#EFE9DC",
          ".MuiTabs-indicator": {
            backgroundColor: "#FCFBF8",
          },
        },
      },
    },
  },
} as const;

const DUSTSWAP_OPENOCEAN_DARK_THEME = {
  palette: {
    primary: {
      main: "#4F7BFF",
    },
    secondary: {
      main: "#4ADE80",
    },
    background: {
      default: "#1A1815",
      paper: "#23201B",
    },
    text: {
      primary: "#F4EFE6",
      secondary: "#BFB8AC",
    },
    grey: {
      200: "#2E2A24",
      300: "#433E35",
      700: "#8D8579",
      800: "#23201B",
    },
  },
  shape: {
    borderRadius: 12,
    borderRadiusSecondary: 12,
    borderRadiusTertiary: 18,
  },
  typography: {
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
  },
  container: {
    border: "1px solid #2E2A24",
    boxShadow: "0 2px 0 #0A0908, 0 18px 40px rgba(0, 0, 0, 0.36)",
    borderRadius: "18px",
  },
  playground: {
    background: "#12110F",
  },
  components: {
    MuiCard: {
      defaultProps: { variant: "filled" },
    },
    MuiTabs: {
      styleOverrides: {
        root: {
          backgroundColor: "#23201B",
          ".MuiTabs-indicator": {
            backgroundColor: "#1A1815",
          },
        },
      },
    },
  },
} as const;

function OpenOceanWidgetLoading() {
  return (
    <div className="w-full rounded-[18px] border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] p-6 shadow-[var(--ds-shadow-card)]">
      <div className="mb-8 h-8 w-24 rounded-xl bg-[var(--ds-bg-muted)]" />
      <div className="space-y-5">
        <div className="h-28 rounded-2xl bg-[var(--ds-bg-muted)]" />
        <div className="mx-auto h-11 w-11 rounded-full bg-[var(--ds-bg-muted)]" />
        <div className="h-28 rounded-2xl bg-[var(--ds-bg-muted)]" />
        <div className="h-14 rounded-2xl bg-[var(--ds-bg-soft)]" />
      </div>
      <div className="mx-auto mt-8 h-4 w-40 rounded-full bg-[var(--ds-bg-muted)]" />
    </div>
  );
}

const OpenOceanWidget = dynamic<{ integrator: string; config: any }>(
  () => import("@openocean.finance/widget").then((mod) => mod.OpenOceanWidget as any),
  {
    ssr: false,
    loading: () => <OpenOceanWidgetLoading />,
  }
);

export default function SwapPageClient() {
  const { openWalletModal } = useWalletConnection();
  const { resolvedTheme } = useTheme();

  const config = useMemo(
    () => ({
      ...WIDGET_BASE_CONFIG,
      appearance: resolvedTheme,
      theme:
        resolvedTheme === "dark"
          ? DUSTSWAP_OPENOCEAN_DARK_THEME
          : DUSTSWAP_OPENOCEAN_LIGHT_THEME,
      referrer: {
        address: OPENOCEAN_REFERRER_ADDRESS,
        fee: "0.25",
      },
      walletConfig: {
        onConnect: () => {
          void openWalletModal("Connect your wallet to swap on DustSwap.");
        },
        usePartialWalletManagement: true,
      },
    }),
    [openWalletModal, resolvedTheme]
  );

  return (
    <div
      className="flex flex-col items-center justify-center overflow-x-hidden bg-[var(--ds-bg-app)] px-3 py-6 sm:px-6 sm:py-10"
      style={{ minHeight: "calc(100dvh - 100px)" }}
    >
      <div className="mb-6 text-center">
        <h1 className="font-editorial text-[34px] font-semibold leading-[1.08] tracking-[-0.025em] text-[var(--ds-text-primary)] sm:text-[42px]">
          Swap &amp; Bridge
        </h1>
        <p className="mt-1.5 text-sm text-[var(--ds-text-secondary)]">
          Best-route swaps across Base and supported chains with OpenOcean routing.
        </p>
      </div>
      <div className="mx-auto flex w-full max-w-[432px] justify-center">
        <div className="dustswap-openocean-widget w-full min-w-0">
          <OpenOceanWidget
            key={resolvedTheme}
            integrator="DustSwap"
            config={config as any}
          />
        </div>
      </div>
      <style jsx global>{`
        @media (max-width: 640px) {
          .dustswap-openocean-widget .MuiInputAdornment-positionEnd {
            margin-left: 8px;
            align-self: center;
          }

          .dustswap-openocean-widget .MuiInputAdornment-positionEnd .MuiButtonBase-root,
          .dustswap-openocean-widget .MuiInputAdornment-positionEnd .MuiButton-root,
          .dustswap-openocean-widget .MuiInputAdornment-positionEnd button {
            min-width: 0 !important;
            min-height: 0 !important;
            width: auto !important;
            height: 32px !important;
            padding: 0 10px !important;
            border-radius: 10px !important;
            font-size: 11px !important;
            line-height: 1 !important;
          }

          .dustswap-openocean-widget .MuiFormHelperText-root {
            margin-left: 0 !important;
            white-space: nowrap !important;
          }
        }
      `}</style>
    </div>
  );
}
