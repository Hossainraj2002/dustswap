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
  MoreIcon,
  ProfileIcon,
  ShieldIcon,
  SpinIcon,
  StudioIcon,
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
  normalizeReferralCode,
  setReferralOnboardingDismissed,
  storePendingReferralCode,
} from '@/lib/referrals';

interface AppShellProps {
  children: ReactNode;
  initialIsTenant?: boolean;
}

interface NavItem {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  label: string;
  route: string;
  description?: string;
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

// Primary navigation order puts Dust Sweep first, followed by Wallet Shield & Onchain Studio.
const PRIMARY_NAV_ITEMS: NavItem[] = [
  { icon: DustSweepIcon, label: 'Dust Sweep', route: '/dustsweep', brand: true },
  { icon: ShieldIcon, label: 'Shield', route: '/revoke' },
  { icon: StudioIcon, label: 'Studio', route: '/studio' },
  { icon: SwapIcon, label: 'Swap', route: '/swap' },
  { icon: SpinIcon, label: 'Spin', route: '/spin' },
  { icon: ProfileIcon, label: 'Profile', route: '/profile' },
];

// Secondary links tucked cleanly under the expandable "More" nav menu (both Desktop & Mobile, Light & Dark).
const MORE_NAV_ITEMS: NavItem[] = [
  { icon: ClaimIcon, label: 'Claim', route: '/claim', description: 'Rewards & drops' },
  {
    icon: MemeFunIcon,
    label: 'MemeFun',
    route: 'https://memefun.dustswap.wtf/',
    description: 'Token launchpad',
    external: true,
  },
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
  const walletList =
    isActiveRoute(pathname, '/dustsweep') ||
    isActiveRoute(pathname, '/revoke') ||
    isActiveRoute(pathname, '/studio')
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
  const walletList =
    isActiveRoute(pathname, '/dustsweep') ||
    isActiveRoute(pathname, '/revoke') ||
    isActiveRoute(pathname, '/studio')
      ? DUST_SWEEP_PRIVY_WALLET_LIST
      : undefined;

  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreActive = MORE_NAV_ITEMS.some((item) => !item.external && isActiveRoute(pathname, item.route));

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  return (
    <header className="sticky top-0 z-50 hidden border-b border-[var(--ds-border-soft)] bg-[#F4EFE6]/95 backdrop-blur-md dark:bg-[#12110F]/95 lg:block">
      <div className="mx-auto flex h-[var(--ds-desktop-header-height)] w-full max-w-[1200px] items-center justify-between gap-2 px-4 xl:gap-4 xl:px-6">
        <Link
          href="/dustsweep"
          className="inline-flex shrink-0 items-center transition-opacity hover:opacity-85"
          aria-label="DustSwap home"
        >
          <ThemeLongLogo
            alt="DustSwap"
            width={154}
            height={38}
            className="h-auto w-[114px] xl:w-[132px]"
            priority
          />
        </Link>

        {/* Centered Warm Stone Segmented Pill Navigation */}
        <nav
          aria-label="Primary navigation"
          className="flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--ds-border-soft)] bg-[var(--ds-bg-muted)] p-1 xl:gap-1"
        >
          {PRIMARY_NAV_ITEMS.map((item) => {
            const active = isActiveRoute(pathname, item.route);
            return (
              <Link
                key={item.route}
                href={item.route}
                target={item.external ? '_blank' : undefined}
                rel={item.external ? 'noopener noreferrer' : undefined}
                prefetch={item.external ? false : undefined}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12.5px] font-medium transition-all duration-150 xl:px-3.5 xl:text-[13px] ${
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
              </Link>
            );
          })}

          {/* Expandable More menu (Claim + MemeFun) */}
          <div ref={moreRef} className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((open) => !open)}
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              aria-controls="desktop-more-nav-menu"
              className={`inline-flex min-h-0 min-w-0 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12.5px] font-medium transition-all duration-150 xl:px-3.5 xl:text-[13px] ${
                moreActive || moreOpen
                  ? 'bg-[var(--ds-bg-elevated)] font-semibold text-[var(--ds-text-primary)] shadow-[0_1px_2px_rgba(22,21,19,0.08)] ring-1 ring-[var(--ds-border-soft)]'
                  : 'text-[var(--ds-text-secondary)] hover:text-[var(--ds-text-primary)]'
              }`}
            >
              {moreActive && (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-[var(--ds-accent)]"
                />
              )}
              <span>More</span>
              <svg
                viewBox="0 0 16 16"
                className={`h-3.5 w-3.5 opacity-75 transition-transform duration-150 ${moreOpen ? 'rotate-180' : ''}`}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m4 6 4 4 4-4" />
              </svg>
            </button>

            {moreOpen && (
              <div
                id="desktop-more-nav-menu"
                role="menu"
                aria-label="More navigation"
                className="ds-menu-drop absolute right-0 top-[calc(100%+10px)] z-50 w-[224px] origin-top-right overflow-hidden rounded-[20px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] p-1.5 shadow-[0_4px_0_var(--ds-border-soft),0_18px_40px_rgba(22,21,19,0.16)] dark:shadow-[0_4px_0_#0A0908,0_20px_44px_rgba(0,0,0,0.52)]"
              >
                {MORE_NAV_ITEMS.map((item) => {
                  const active = !item.external && isActiveRoute(pathname, item.route);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.route}
                      role="menuitem"
                      href={item.route}
                      target={item.external ? '_blank' : undefined}
                      rel={item.external ? 'noopener noreferrer' : undefined}
                      prefetch={item.external ? false : undefined}
                      onClick={() => setMoreOpen(false)}
                      className={`group flex items-center gap-3 rounded-[14px] px-2.5 py-2 transition-colors ${
                        active
                          ? 'bg-[var(--ds-bg-soft)] text-[var(--ds-text-primary)]'
                          : 'text-[var(--ds-text-primary)] hover:bg-[var(--ds-bg-muted)]'
                      }`}
                    >
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                          active
                            ? 'border-[#1B4BFF] bg-[#1B4BFF] text-white dark:border-[#4F7BFF] dark:bg-[#4F7BFF]'
                            : 'border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-secondary)] group-hover:border-[var(--ds-border-strong)] group-hover:text-[var(--ds-text-primary)]'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-[13px] font-semibold leading-tight text-[var(--ds-text-primary)]">
                          <span>{item.label}</span>
                          {item.external && (
                            <svg
                              viewBox="0 0 16 16"
                              className="h-3 w-3 opacity-60"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.75"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M6 4h6v6M12 4 5 11" />
                            </svg>
                          )}
                        </span>
                        {item.description && (
                          <span className="mt-0.5 block text-[11px] leading-tight text-[var(--ds-text-muted)]">
                            {item.description}
                          </span>
                        )}
                      </span>
                      {active && (
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full bg-[var(--ds-accent)]"
                        />
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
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
  const [moreOpen, setMoreOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const moreActive = MORE_NAV_ITEMS.some((item) => !item.external && isActiveRoute(pathname, item.route));

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!navRef.current?.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  return (
    <nav
      ref={navRef}
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-[var(--ds-border-soft)] bg-[#FCFBF8]/95 backdrop-blur-md dark:bg-[#1A1815]/95 lg:hidden"
      style={navStyle}
      aria-label="Primary navigation"
    >
      {/* Expandable More tray floating cleanly above the mobile bottom bar */}
      {moreOpen && (
        <div
          id="mobile-more-nav-menu"
          role="menu"
          aria-label="More navigation"
          className="ds-card-rise absolute bottom-[calc(100%+10px)] right-3 z-50 w-[230px] overflow-hidden rounded-[20px] border border-[var(--ds-border-strong)] bg-[var(--ds-bg-elevated)] p-1.5 shadow-[0_4px_0_var(--ds-border-soft),0_18px_40px_rgba(22,21,19,0.22)] dark:shadow-[0_4px_0_#0A0908,0_20px_44px_rgba(0,0,0,0.58)]"
        >
          {MORE_NAV_ITEMS.map((item) => {
            const active = !item.external && isActiveRoute(pathname, item.route);
            const Icon = item.icon;
            return (
              <Link
                key={item.route}
                role="menuitem"
                href={item.route}
                target={item.external ? '_blank' : undefined}
                rel={item.external ? 'noopener noreferrer' : undefined}
                prefetch={item.external ? false : undefined}
                onClick={() => setMoreOpen(false)}
                className={`group flex items-center gap-3 rounded-[14px] px-2.5 py-2.5 transition-colors ${
                  active
                    ? 'bg-[var(--ds-bg-soft)] text-[var(--ds-text-primary)]'
                    : 'text-[var(--ds-text-primary)] active:bg-[var(--ds-bg-muted)]'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                    active
                      ? 'border-[#1B4BFF] bg-[#1B4BFF] text-white dark:border-[#4F7BFF] dark:bg-[#4F7BFF]'
                      : 'border-[var(--ds-border-soft)] bg-[var(--ds-bg-app)] text-[var(--ds-text-secondary)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold leading-tight text-[var(--ds-text-primary)]">
                    <span>{item.label}</span>
                    {item.external && (
                      <svg
                        viewBox="0 0 16 16"
                        className="h-3 w-3 opacity-60"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M6 4h6v6M12 4 5 11" />
                      </svg>
                    )}
                  </span>
                  {item.description && (
                    <span className="mt-0.5 block text-[11px] leading-tight text-[var(--ds-text-muted)]">
                      {item.description}
                    </span>
                  )}
                </span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-[var(--ds-accent)]"
                  />
                )}
              </Link>
            );
          })}
        </div>
      )}

      <div className="flex h-[70px] w-full items-start gap-0.5 overflow-x-auto px-1.5 pt-[7px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {PRIMARY_NAV_ITEMS.map((item) => {
          const active = isActiveRoute(pathname, item.route);
          const Icon = item.icon;

          return (
            <Link
              key={item.route}
              href={item.route}
              target={item.external ? '_blank' : undefined}
              rel={item.external ? 'noopener noreferrer' : undefined}
              prefetch={item.external ? false : undefined}
              className="group flex min-w-[50px] flex-1 flex-col items-center justify-start gap-1 transition-transform active:scale-95"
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

        <button
          type="button"
          onClick={() => setMoreOpen((open) => !open)}
          aria-expanded={moreOpen}
          aria-haspopup="menu"
          aria-controls="mobile-more-nav-menu"
          className="group flex min-h-0 min-w-[50px] flex-1 flex-col items-center justify-start gap-1 transition-transform active:scale-95"
        >
          <AppShellIcon Icon={MoreIcon} active={moreActive || moreOpen} />
          <span
            className={`min-w-0 truncate text-center text-[10px] leading-[1.1] tracking-[-0.01em] ${
              moreActive || moreOpen
                ? 'font-semibold text-[var(--ds-accent)]'
                : 'font-medium text-[var(--ds-text-muted)]'
            }`}
          >
            More
          </span>
        </button>
      </div>
    </nav>
  );
}

export function AppShell({ children, initialIsTenant = false }: AppShellProps) {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const refParam = new URLSearchParams(window.location.search).get('ref');
    if (refParam && refParam.trim().length >= 3 && refParam.trim().length <= 32) {
      storePendingReferralCode(normalizeReferralCode(refParam));
    }
  }, [pathname]);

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
  const isTenantMiniApp = initialIsTenant || pathname.startsWith('/m/');
  const isShelllessPage = isMaintenancePage || isTenantMiniApp;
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
      className="relative flex min-h-screen flex-col bg-[var(--ds-bg-app)] text-[var(--ds-text-primary)]"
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
