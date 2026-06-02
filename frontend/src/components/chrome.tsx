/* ============================================================
   AURUM — Telegram chrome: status bar, header, MainButton, tab bar.
   Ported from chrome.jsx; MainButton fires haptics on tap.
   ============================================================ */
import type { ReactNode } from 'react';
import { Icon, type IconName } from '@/lib/icons';
import { strings } from '@/lib/i18n';
import { haptic } from '@/telegram/telegram';
import { usePrefsStore } from '@/store/prefsStore';
import type { TabId } from '@/store/appStore';

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: 8,
        background: 'var(--grad-gold)',
        display: 'grid',
        placeItems: 'center',
        boxShadow: 'var(--glow-gold)',
        flex: '0 0 auto',
      }}
    >
      <span
        style={{
          fontFamily: 'var(--font-display)',
          fontWeight: 800,
          color: '#0a0d12',
          fontSize: size * 0.56,
          lineHeight: 1,
        }}
      >
        A
      </span>
    </div>
  );
}

export function TgStatusBar() {
  return (
    <div className="tg-status">
      <span className="mono" style={{ fontWeight: 700 }}>
        9:41
      </span>
      <div className="sb-right">
        <svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor">
          <rect x="0" y="7" width="3" height="4" rx="1" />
          <rect x="4.5" y="5" width="3" height="6" rx="1" />
          <rect x="9" y="2.5" width="3" height="8.5" rx="1" />
          <rect x="13.5" y="0" width="3" height="11" rx="1" opacity="0.4" />
        </svg>
        <svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor">
          <path d="M8 2.2c2.3 0 4.4.9 6 2.4l-1.4 1.5A6.6 6.6 0 0 0 8 4.3 6.6 6.6 0 0 0 3.4 6L2 4.6A8.8 8.8 0 0 1 8 2.2Z" />
          <path d="M8 6.1c1.2 0 2.3.5 3.1 1.3L8 10.6 4.9 7.4A4.4 4.4 0 0 1 8 6.1Z" />
        </svg>
        <svg width="25" height="12" viewBox="0 0 25 12" fill="none">
          <rect x="0.5" y="0.5" width="21" height="11" rx="3" stroke="currentColor" opacity="0.4" />
          <rect x="2" y="2" width="16" height="8" rx="1.5" fill="currentColor" />
          <rect x="23" y="3.5" width="1.5" height="5" rx="0.75" fill="currentColor" opacity="0.5" />
        </svg>
      </div>
    </div>
  );
}

export function TgHeader({
  onMenu,
  onClose,
  balancePill,
}: {
  onMenu: () => void;
  onClose: () => void;
  balancePill: ReactNode;
}) {
  return (
    <div className="tg-header">
      <div className="tg-title">
        <Logo size={28} />
        <div style={{ minWidth: 0 }}>
          <div className="nm">{strings.appName}</div>
          <div className="sub">{strings.appSub}</div>
        </div>
      </div>
      <div className="center" style={{ gap: 4 }}>
        {balancePill}
        <button className="tg-iconbtn" onClick={onMenu} aria-label="menu">
          <div className="tg-dots">
            <span style={{ width: 4, height: 4, borderRadius: 9, background: 'currentColor' }} />
            <span style={{ width: 4, height: 4, borderRadius: 9, background: 'currentColor' }} />
            <span style={{ width: 4, height: 4, borderRadius: 9, background: 'currentColor' }} />
          </div>
        </button>
        <button className="tg-iconbtn" onClick={onClose} aria-label="close">
          <Icon name="close" size={20} />
        </button>
      </div>
    </div>
  );
}

export interface MainButtonConfig {
  label: string;
  sub?: string | null;
  tone?: 'win' | 'loss';
  disabled?: boolean;
  loading?: boolean;
  icon?: IconName | null;
  onClick?: () => void;
}

export function MainButton({ config }: { config: MainButtonConfig | null }) {
  const haptics = usePrefsStore((s) => s.haptics);
  if (!config) return null;
  const { label, sub, tone, disabled, loading, icon, onClick } = config;
  const cls = [
    'tg-mainbtn',
    tone === 'win' ? 'is-win' : tone === 'loss' ? 'is-loss' : '',
    disabled ? 'is-disabled' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="tg-mainbtn-wrap">
      <button
        className={cls}
        onClick={
          disabled
            ? undefined
            : () => {
                if (haptics) haptic.impact('medium');
                onClick?.();
              }
        }
      >
        {loading ? <span className="spinner" /> : icon ? <Icon name={icon} size={20} stroke={2.2} /> : null}
        <span>{label}</span>
        {sub && <span className="mb-sub">· {sub}</span>}
      </button>
    </div>
  );
}

const TABS: Array<{ id: TabId; icon: IconName; label: string }> = [
  { id: 'lobby', icon: 'home', label: strings.tabs.lobby },
  { id: 'games', icon: 'grid', label: strings.tabs.games },
  { id: 'wallet', icon: 'wallet', label: strings.tabs.wallet },
  { id: 'profile', icon: 'user', label: strings.tabs.profile },
];

export function TabBar({ tab, onTab }: { tab: TabId; onTab: (id: TabId) => void }) {
  return (
    <div className="tabbar">
      {TABS.map((t) => (
        <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => onTab(t.id)}>
          <Icon name={t.icon} size={22} stroke={tab === t.id ? 2.1 : 1.8} />
          {t.label}
        </button>
      ))}
    </div>
  );
}
