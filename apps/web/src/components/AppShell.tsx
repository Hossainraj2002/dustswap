'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  type ComponentType,
  type CSSProperties,
  type ReactNode,
  type SVGProps,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useAccount } from 'wagmi';
import {
  ClaimIcon,
  DustSweepIcon,
  ProfileIcon,
  SpinIcon,
  SwapIcon,
} from '@/components/NavIcons';
import { BaseAppPinPrompt } from '@/components/notifications/BaseAppPinPrompt';
import { ReferralOnboardingModal } from '@/components/referrals/ReferralOnboardingModal';
import { ThemeLongLogo } from '@/components/ThemeLongLogo';
import { useTheme } from '@/components/theme/ThemeProvider';
import { WalletConnectButton } from '@/components/wallet/WalletConnectButton';
import { DUST_SWEEP_PRIVY_WALLET_LIST } from '@/hooks/useWalletConnection';
import { clearPointsSummaryCache, fetchPointsSummary } from '@/lib/points';
import {
  getPendingReferralCode,
  isReferralOnboardingDismissed,
  setReferralOnboardingDismissed,
} from '@/lib/referrals';

interface AppShellProps {
  children: ReactNode;
}

interface NavItem {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  label: string;
  route: string;
  external?: boolean;
  brand?: boolean;
}

function MemeFunIcon() {
  return (
    <Image
      src="/memefun-logo.png"
      alt=""
      width={24}
      height={24}
      priority
      className="h-5 w-5 rounded-md"
    />
  );
}

// Primary navigation order puts Dust Sweep first to anchor the Swiss editorial top pill bar.
const NAV_ITEMS: NavItem[] = [
  { icon: DustSweepIcon, label: 'Dust Sweep', route: '/dustsweep', brand: true },
  { icon: ProfileIcon, label: 'Profile', route: '/profile' },
  { icon: SpinIcon, label: 'Spin', route: '/spin' },
  { icon: SwapIcon, label: 'Swap', route: '/swap' },
  { icon: ClaimIcon, label: 'Claim', route: '/claim' },
  { icon: MemeFunIcon, label: 'MemeFun', route: 'https://memefun.dustswap.wtf/', external: true },
];

function isActiveRoute(pathname: string, route: string) {
  return pathname === route || pathname.startsWith(`${route}/`);
}

function AppShellIcon({
  Icon,
  active,
  brand,
}: {
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  active: boolean;
  brand?: boolean;
}) {
  const tileClassName = `flex h-9 w-9 items-center justify-center rounded-xl border transition-all duration-150 ${
    active
      ? 'border-[#1B4BFF] bg-[#1B4BFF] text-white shadow-[0_2px_0_#102A7A] dark:border-[#4F7BFF] dark:bg-[#4F7BFF]'
      : 'border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] text-[var(--ds-text-secondary)] group-hover:border-[var(--ds-border-strong)] group-hover:text-[var(--ds-text-primary)]'
  }`;

  return (
    <span className={tileClassName}>
      {brand ? (
        <Image
          src="/dustsweep-mark-blue.png"
          alt=""
          width={20}
          height={20}
          priority
          className={`h-[18px] w-[18px] ${active ? 'brightness-0 invert' : ''}`}
        />
      ) : (
        <Icon className="h-4 w-4" />
      )}
    </span>
  );
}

function ThemeQuickToggle() {
  const { resolvedTheme, setPreference } = useTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <button
      type="button"
      onClick={() => setPreference(isDark ? 'light' : 'dark')}
      aria-label={isDark ? 'Switch to Warm Paper light theme' : 'Switch to Warm Obsidian dark theme'}
      title={isDark ? 'Switch to Warm Paper' : 'Switch to Dark mode'}
      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-elevated)] text-[var(--ds-text-secondary)] shadow-[0_1px_0_var(--ds-border-soft)] transition-colors hover:border-[var(--ds-border-strong)] hover:text-[var(--ds-text-primary)]"
    >
      {isDark ? (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </button>
  );
}

function MobileEditorialHeader({ pathname }: { pathname: string }) {
  const walletList = isActiveRoute(pathname, '/dustsweep')
    ? DUST_SWEEP_PRIVY_WALLET_LIST
    : undefined;

  return (
    <header className="sticky top-0 z-50 border-b border-[var(--ds-border-soft)] bg-[#F4EFE6]/95 backdrop-blur-md dark:bg-[#12110F]/95 lg:hidden">
      <div className="mx-auto flex h-[60px] w-full items-center justify-between gap-2 px-3 sm:px-5">
        <Link
          href="/dustsweep"
          className="inline-flex min-h-0 min-w-0 shrink-0 items-center transition-opacity hover:opacity-85"
          aria-label="DustSwap home"
        >
          <ThemeLongLogo
            alt="DustSwap"
            width={154}
            height={38}
            className="h-auto w-[116px] sm:w-[128px]"
            priority
          />
        </Link>

        <div className="flex shrink-0 items-center gap-2">
          <ThemeQuickToggle />
          <WalletConnectButton
            showDisconnect
            connectLabel="Connect"
            walletList={walletList}
          />
        </div>
      </div>
    </header>
  );
}

function DesktopEditorialHeader({ pathname }: { pathname: string }) {
  const walletList = isActiveRoute(pathname, '/dustsweep')
    ? DUST_SWEEP_PRIVY_WALLET_LIST
    : undefined;

  return (
    <header className="sticky top-0 z-50 hidden border-b border-[var(--ds-border-soft)] bg-[#F4EFE6]/95 backdrop-blur-md dark:bg-[#12110F]/95 lg:block">
      <div className="mx-auto flex h-[var(--ds-desktop-header-height)] w-full max-w-[1200px] items-center justify-between gap-4 px-6">
        <Link
          href="/dustsweep"
          className="inline-flex shrink-0 items-center transition-opacity hover:opacity-85"
          aria-label="DustSwap home"
        >
          <ThemeLongLogo
            alt="DustSwap"
            width={154}
            height={38}
            className="h-auto w-[132px]"
            priority
          />
        </Link>

        {/* Centered Warm Stone Segmented Pill Navigation */}
        <nav
          aria-label="Primary navigation"
          className="flex shrink-0 items-center gap-1 rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] p-1"
        >
          {NAV_ITEMS.map((item) => {
            const active = isActiveRoute(pathname, item.route);
            return (
              <Link
                key={item.route}
                href={item.route}
                target={item.external ? '_blank' : undefined}
                rel={item.external ? 'noopener noreferrer' : undefined}
                prefetch={item.external ? false : undefined}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 text-[13px] font-medium transition-all duration-150 ${
                  active
                    ? 'bg-[var(--ds-bg-elevated)] font-semibold text-[var(--ds-text-primary)] shadow-[0_1px_2px_rgba(22,21,19,0.08)] ring-1 ring-[var(--ds-border-soft)]'
                    : 'text-[var(--ds-text-secondary)] hover:text-[var(--ds-text-primary)]'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-[var(--ds-accent)]"
                  />
                )}
                <span>{item.label}</span>
                {item.external && (
                  <svg viewBox="0 0 16 16" className="h-3 w-3 opacity-60" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 4h6v6M12 4 5 11" />
                  </svg>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Right Controls: Theme Toggle + Crisp Charcoal Wallet Pill */}
        <div className="flex shrink-0 items-center gap-2.5">
          <ThemeQuickToggle />
          <WalletConnectButton showDisconnect walletList={walletList} />
        </div>
      </div>
    </header>
  );
}

function MobileShellNav({ pathname }: { pathname: string }) {
  const navStyle: CSSProperties = { paddingBottom: 'var(--safe-area-bottom)' };
  const navRowStyle: CSSProperties = {
    gridTemplateColumns: `repeat(${NAV_ITEMS.length}, minmax(0, 1fr))`,
  };

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-[var(--ds-border-soft)] bg-[#FCFBF8]/95 backdrop-blur-md dark:bg-[#1A1815]/95 lg:hidden"
      style={navStyle}
      aria-label="Primary navigation"
    >
      <div className="grid h-[70px] w-full items-start gap-0.5 px-1.5 pt-[7px]" style={navRowStyle}>
        {NAV_ITEMS.map((item) => {
          const active = isActiveRoute(pathname, item.route);
          const Icon = item.icon;

          return (
            <Link
              key={item.route}
              href={item.route}
              target={item.external ? '_blank' : undefined}
              rel={item.external ? 'noopener noreferrer' : undefined}
              prefetch={item.external ? false : undefined}
              className="group flex min-w-0 flex-col items-center justify-start gap-1 transition-transform active:scale-95"
            >
              <AppShellIcon Icon={Icon} active={active} brand={item.brand} />
              <span
                className={`min-w-0 truncate text-center text-[10px] leading-[1.1] tracking-[-0.01em] ${
                  active
                    ? 'font-semibold text-[var(--ds-accent)]'
                    : 'font-medium text-[var(--ds-text-muted)]'
                }`}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
      const hasInjected = !!(
        (window as any).ethereum ||
        (window as any).web3 ||
        (window as any).trustWallet ||
        (window as any).okxwallet ||
        (window as any).rainbow
      );
      const hasWalletUA = /Coinbase|Rainbow|MetaMask|OKApp|TokenPocket/i.test(navigator.userAgent);
      if (isMobile && (hasInjected || hasWalletUA)) {
        document.documentElement.style.setProperty('--safe-area-bottom', '0px');
      }
    }
  }, []);

  const isLandingPage = pathname === '/';
  const isMaintenancePage = pathname === '/maintenance';
  const isShelllessPage = isMaintenancePage;
  const { address, isConnected } = useAccount();
  const [showReferralModal, setShowReferralModal] = useState(false);
  const checkedRef = useRef<string | null>(null);

  const checkReferralEligibility = useCallback(async (addr: string) => {
    if (typeof window === 'undefined') return;
    if (getPendingReferralCode()) return;
    if (isReferralOnboardingDismissed(addr)) return;

    try {
      const summary = await fetchPointsSummary(addr);
      if (summary?.success && summary.referral?.hasReferrer === false) {
        setShowReferralModal(true);
      }
    } catch {
      // Keep the shell resilient even if the profile summary request fails.
    }
  }, []);

  useEffect(() => {
    if (
      isLandingPage ||
      isShelllessPage ||
      pathname === '/profile' ||
      pathname.startsWith('/profile/') ||
      pathname.startsWith('/admin') ||
      pathname.startsWith('/partner') ||
      pathname.startsWith('/ref/')
    ) {
      checkedRef.current = null;
      setShowReferralModal(false);
      return;
    }

    if (!isConnected || !address) {
      checkedRef.current = null;
      setShowReferralModal(false);
      return;
    }

    const normalizedAddress = address.toLowerCase();
    if (checkedRef.current === normalizedAddress) return;
    checkedRef.current = normalizedAddress;

    const timerId = window.setTimeout(
      () => void checkReferralEligibility(address),
      1200
    );

    return () => window.clearTimeout(timerId);
  }, [
    address,
    checkReferralEligibility,
    isLandingPage,
    isConnected,
    isShelllessPage,
    pathname,
  ]);

  const handleReferralApplied = useCallback(() => {
    setShowReferralModal(false);
    if (address) {
      clearPointsSummaryCache(address);
    }
  }, [address]);

  const handleReferralDismiss = useCallback(() => {
    if (address) {
      setReferralOnboardingDismissed(address);
    }
    setShowReferralModal(false);
  }, [address]);

  const rootStyle = {
    '--ds-mobile-fixed-bottom-offset': 'calc(78px + var(--safe-area-bottom))',
  } as CSSProperties;

  const mainShellClassName = isShelllessPage
    ? ''
    : 'pb-[calc(78px+var(--safe-area-bottom))] lg:pb-8';

  return (
    <div
      className="relative flex min-h-screen flex-col bg-[var(--ds-bg-app)] text-[var(--ds-text-primary)] transition-colors duration-200"
      style={rootStyle}
      data-shell-mode="editorial-top"
    >
      {!isShelllessPage && <MobileEditorialHeader pathname={pathname} />}
      {!isShelllessPage && <DesktopEditorialHeader pathname={pathname} />}

      <main className={`relative min-w-0 flex-1 ${mainShellClassName}`}>
        {children}
      </main>

      {!isShelllessPage && <MobileShellNav pathname={pathname} />}

      {showReferralModal && address && (
        <ReferralOnboardingModal
          address={address}
          onApplied={handleReferralApplied}
          onDismiss={handleReferralDismiss}
        />
      )}

      {!showReferralModal && !isShelllessPage && <BaseAppPinPrompt />}
    </div>
  );
}
