/* ============================================================
   AURUM — app shell: status bar, header w/ balance pill, online
   banner, toast host, scroll viewport, tab bar, sheet overlays.
   Mirrors the prototype's app.jsx, replatformed onto zustand stores.
   ============================================================ */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/lib/icons';
import { TgStatusBar, TgHeader, TabBar } from '@/components/chrome';
import { ToastHost } from '@/components/Sheet';
import { useGameCtx } from '@/hooks/useGameCtx';
import { useAuth } from '@/hooks/useAuth';
import { useTelegram } from '@/telegram/useTelegram';
import { useAppStore, useCurrentScreen, type ScreenId } from '@/store/appStore';
import { usePrefsStore } from '@/store/prefsStore';

import { Onboarding } from '@/screens/Onboarding';
import { Lobby, GamesTab } from '@/screens/Lobby';
import { LobbySkeleton } from '@/screens/LobbySkeleton';
import { Wallet, DepositSheet, WithdrawSheet } from '@/screens/Wallet';
import { Profile } from '@/screens/Profile';
import { Fairness } from '@/screens/Fairness';
import { Leaderboard } from '@/screens/Leaderboard';
import { History } from '@/screens/History';
import { Crash } from '@/screens/Crash';
import { Mines } from '@/screens/Mines';
import { Dice } from '@/screens/Dice';
import { Coinflip } from '@/screens/Coinflip';
import { Plinko } from '@/screens/Plinko';
import { Roulette } from '@/screens/Roulette';
import { Slots } from '@/screens/Slots';
import { MenuSheet } from '@/screens/MenuSheet';

function Screen({ id }: { id: ScreenId }) {
  switch (id) {
    case 'lobby':
      return <Lobby />;
    case 'games':
      return <GamesTab />;
    case 'wallet':
      return <Wallet />;
    case 'profile':
      return <Profile />;
    case 'fairness':
      return <Fairness />;
    case 'leaderboard':
      return <Leaderboard />;
    case 'history':
      return <History />;
    case 'crash':
      return <Crash />;
    case 'mines':
      return <Mines />;
    case 'dice':
      return <Dice />;
    case 'coinflip':
      return <Coinflip />;
    case 'plinko':
      return <Plinko />;
    case 'roulette':
      return <Roulette />;
    case 'slots':
      return <Slots />;
    default:
      return <Lobby />;
  }
}

export function App() {
  const ctx = useGameCtx();
  const { ready } = useAuth();
  const { inTelegram } = useTelegram();

  const theme = useAppStore((s) => s.theme);
  const tab = useAppStore((s) => s.tab);
  const stack = useAppStore((s) => s.stack);
  const sheet = useAppStore((s) => s.sheet);
  const toasts = useAppStore((s) => s.toasts);
  const online = useAppStore((s) => s.online);
  const balance = useAppStore((s) => s.balance);
  const nav = useAppStore((s) => s.nav);
  const openSheet = useAppStore((s) => s.openSheet);
  const closeSheet = useAppStore((s) => s.closeSheet);
  const toast = useAppStore((s) => s.toast);

  const onboarded = usePrefsStore((s) => s.onboarded);
  const current = useCurrentScreen();

  const [booting, setBooting] = useState(true);
  const bootedOnce = useRef(false);
  useEffect(() => {
    if (bootedOnce.current) return;
    bootedOnce.current = true;
    const id = setTimeout(() => setBooting(false), ready ? 600 : 850);
    return () => clearTimeout(id);
  }, [ready]);

  const showTabBar = stack.length === 0 && onboarded;

  return (
    <div className="tg-app" data-theme={theme}>
      <TgStatusBar />
      {onboarded && (
        <TgHeader
          onMenu={() => openSheet('menu')}
          onClose={() => toast('Closing mini app…', 'info')}
          balancePill={
            <button
              className="pill pill-gold"
              style={{ height: 26, cursor: 'pointer' }}
              onClick={() => nav('wallet')}
            >
              <Icon name="wallet" size={13} stroke={2} />
              <span className="mono">{ctx.fmtBalNum(balance)}</span>
            </button>
          }
        />
      )}

      {!online && (
        <div className="banner banner-warn" style={{ margin: '0 16px', borderRadius: 12, animation: 'scr-in .2s' }}>
          <span className="spinner" style={{ borderTopColor: 'var(--warn)' }} />
          Connection lost — reconnecting to the round…
        </div>
      )}

      <ToastHost toasts={toasts} />

      <div className="tg-scroll noscroll">
        {!onboarded ? (
          <Onboarding />
        ) : booting && current === 'lobby' && stack.length === 0 ? (
          <LobbySkeleton />
        ) : (
          <Screen id={current} />
        )}
      </div>

      {showTabBar && <TabBar tab={tab} onTab={nav} />}

      {sheet === 'menu' && <MenuSheet onClose={closeSheet} />}
      {sheet === 'deposit' && <DepositSheet onClose={closeSheet} />}
      {sheet === 'withdraw' && <WithdrawSheet onClose={closeSheet} />}

      {/* `inTelegram` informs the phone frame in main.tsx; referenced here
          to keep the hook active and lint-clean. */}
      <span hidden data-in-telegram={inTelegram} />
    </div>
  );
}
