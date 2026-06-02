/* ============================================================
   AURUM — shared UI primitives (ported from ui.jsx).
   ============================================================ */
import type { CSSProperties, ReactNode, ButtonHTMLAttributes } from 'react';
import { Icon, type IconName } from '@/lib/icons';

type Variant = 'gold' | 'ghost' | 'outline';

export interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm';
  block?: boolean;
}
export function Btn({ variant = 'gold', size, block, children, className = '', ...rest }: BtnProps) {
  const cls = [
    'btn',
    `btn-${variant}`,
    size === 'sm' ? 'btn-sm' : '',
    block ? 'btn-block' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button className={cls} {...rest}>
      {children}
    </button>
  );
}

export type PillTone = 'gold' | 'win' | 'loss' | 'info' | 'muted';
export function Pill({
  tone = 'muted',
  live,
  children,
  style,
}: {
  tone?: PillTone;
  live?: boolean;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <span className={`pill pill-${tone} ${live ? 'pill-live' : ''}`} style={style}>
      {(live || tone === 'win' || tone === 'loss') && <span className="dot" />}
      {children}
    </span>
  );
}

export function Chip({
  active,
  children,
  onClick,
  style,
}: {
  active?: boolean;
  children: ReactNode;
  onClick?: () => void;
  style?: CSSProperties;
}) {
  return (
    <button className={`chip ${active ? 'is-active' : ''}`} onClick={onClick} style={style}>
      {children}
    </button>
  );
}

export function Card({
  pad,
  className = '',
  children,
  style,
}: {
  pad?: boolean;
  className?: string;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div className={`card ${pad ? 'card-pad' : ''} ${className}`} style={style}>
      {children}
    </div>
  );
}

export function Avatar({
  name,
  size = 28,
  style,
}: {
  name: string;
  size?: number;
  style?: CSSProperties;
}) {
  const ch =
    (name || '?')
      .replace(/[^a-z0-9]/gi, '')
      .slice(0, 2)
      .toUpperCase() || '?';
  return (
    <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.4, ...style }}>
      {ch}
    </div>
  );
}

export interface SegOption<T extends string> {
  v: T;
  label: string;
}
export function Seg<T extends string>({
  options,
  value,
  onChange,
}: {
  options: SegOption<T>[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.v} className={value === o.v ? 'on' : ''} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      className={`switch ${on ? 'on' : ''}`}
      onClick={() => onChange(!on)}
      aria-pressed={on}
    />
  );
}

export function Skeleton({
  w = '100%',
  h = 14,
  r,
  style,
}: {
  w?: number | string;
  h?: number | string;
  r?: number;
  style?: CSSProperties;
}) {
  return <div className="skel" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

export function FairBadge({ onClick, small }: { onClick?: () => void; small?: boolean }) {
  return (
    <button className="pill pill-info" onClick={onClick} style={{ height: small ? 22 : 26, cursor: 'pointer' }}>
      <Icon name="shield" size={small ? 12 : 14} stroke={2} />
      Provably Fair
    </button>
  );
}

export function Readout({ items }: { items: Array<{ k: string; v: ReactNode; win?: boolean }> }) {
  return (
    <div className="readout">
      {items.map((it) => (
        <div className="ro" key={it.k}>
          <div className="k">{it.k}</div>
          <div className={`v ${it.win ? 'win' : ''}`}>{it.v}</div>
        </div>
      ))}
    </div>
  );
}

export function ScreenHeader({
  title,
  sub,
  onBack,
  right,
}: {
  title: string;
  sub?: string;
  onBack?: () => void;
  right?: ReactNode;
}) {
  return (
    <div className="row-between" style={{ padding: '8px 0 14px' }}>
      <div className="center" style={{ gap: 10 }}>
        {onBack && (
          <button className="tg-iconbtn" onClick={onBack} style={{ marginLeft: -6 }}>
            <Icon name="chevL" size={22} />
          </button>
        )}
        <div>
          <div style={{ fontWeight: 700, fontSize: 'var(--t-h2)', letterSpacing: '-0.01em' }}>
            {title}
          </div>
          {sub && (
            <div className="muted" style={{ fontSize: 'var(--t-xs)', marginTop: 1 }}>
              {sub}
            </div>
          )}
        </div>
      </div>
      {right}
    </div>
  );
}

export function EmptyState({
  icon = 'clock',
  title,
  body,
}: {
  icon?: IconName;
  title: string;
  body?: string;
}) {
  return (
    <div className="empty">
      <div className="ic">
        <Icon name={icon} size={34} />
      </div>
      <div style={{ fontWeight: 700, color: 'var(--text-sec)', marginBottom: 4 }}>{title}</div>
      {body && <div style={{ fontSize: 'var(--t-sm)' }}>{body}</div>}
    </div>
  );
}
