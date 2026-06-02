/* ============================================================
   AURUM — Crash hero. SVG curve (area/neon/ribbon), state machine
   driven by the typed crash WebSocket client (mock or real), auto-
   cashout, live players, history row.

   Outcomes are server-authoritative: the UI displays the live
   multiplier from `tick` events and credits the balance from the
   server's `cashout` event payload — it never computes its own payout.
   ============================================================ */
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/lib/icons';
import { fmt } from '@/lib/format';
import { PLAYERS, applyAmountChip } from '@/lib/games';
import {
  Card,
  Avatar,
  Pill,
  Seg,
  FairBadge,
  ScreenHeader,
} from '@/components/primitives';
import { AmountField } from '@/components/AmountField';
import { MainButton, type MainButtonConfig } from '@/components/chrome';
import { useGameCtx } from '@/hooks/useGameCtx';
import { usePrefsStore } from '@/store/prefsStore';
import { haptic } from '@/telegram/telegram';
import { createCrashClient } from '@/ws/crashClient';
import type { CrashPhase, CrashPlayerInfo } from '@/ws/crashEvents';

type CurveVariant = 'area' | 'neon' | 'ribbon';
interface Pt {
  m: number;
}

const W = 320;
const H = 188;

function buildCurve(pts: Pt[], maxM: number) {
  if (pts.length < 2) return { line: '', area: '', hx: 0, hy: H };
  const pad = 8;
  const top = 14;
  const bot = H - 10;
  const xAt = (i: number) => pad + (i / (pts.length - 1)) * (W - pad * 2);
  const yAt = (m: number) => {
    const lo = Math.log(1);
    const hi = Math.log(Math.max(maxM, 1.6));
    const f = (Math.log(m) - lo) / (hi - lo || 1);
    return bot - f * (bot - top);
  };
  let line = '';
  pts.forEach((p, i) => {
    line += (i === 0 ? 'M' : 'L') + xAt(i).toFixed(1) + ' ' + yAt(p.m).toFixed(1) + ' ';
  });
  const last = pts.length - 1;
  const area = line + `L${xAt(last).toFixed(1)} ${bot} L${xAt(0).toFixed(1)} ${bot} Z`;
  return { line, area, hx: xAt(last), hy: yAt(pts[last].m) };
}

function CrashCurve({
  pts,
  mult,
  phase,
  variant,
  color,
}: {
  pts: Pt[];
  mult: number;
  phase: CrashPhase;
  variant: CurveVariant;
  color: string;
}) {
  const maxM = Math.max(mult * 1.05, 1.8);
  const { line, area, hx, hy } = buildCurve(pts, maxM);
  const crashed = phase === 'crashed';
  const stroke = crashed ? 'var(--loss)' : color;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      height={H}
      preserveAspectRatio="none"
      style={{ display: 'block' }}
    >
      <defs>
        <linearGradient id="crFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.34" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="crStroke" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#3fcf8e" />
          <stop offset="55%" stopColor="var(--gold-bright)" />
          <stop offset="100%" stopColor="#ff7a45" />
        </linearGradient>
        <filter id="crGlow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="3.4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {variant === 'neon' &&
        [0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" y1={H * f} x2={W} y2={H * f} stroke="var(--border)" strokeWidth="1" />
        ))}

      {(variant === 'area' || variant === 'ribbon') && <path d={area} fill="url(#crFill)" />}

      <path
        d={line}
        fill="none"
        stroke={crashed ? 'var(--loss)' : variant === 'neon' ? 'url(#crStroke)' : stroke}
        strokeWidth={variant === 'ribbon' ? 5 : 3}
        strokeLinecap="round"
        strokeLinejoin="round"
        filter={variant === 'neon' ? 'url(#crGlow)' : undefined}
        style={{ transition: 'stroke .15s' }}
      />

      {!crashed && pts.length > 1 && (
        <g>
          <circle cx={hx} cy={hy} r={variant === 'neon' ? 9 : 6} fill={stroke} opacity="0.25">
            <animate
              attributeName="r"
              values={variant === 'neon' ? '7;13;7' : '5;9;5'}
              dur="1.1s"
              repeatCount="indefinite"
            />
          </circle>
          <circle cx={hx} cy={hy} r={variant === 'neon' ? 4.5 : 4} fill={variant === 'neon' ? '#fff' : stroke} />
        </g>
      )}
      {crashed && pts.length > 1 && (
        <text
          x={hx}
          y={Math.max(hy - 10, 16)}
          textAnchor="end"
          fill="var(--loss)"
          fontFamily="var(--font-mono)"
          fontWeight="800"
          fontSize="13"
        >
          ✕ {fmt.mult(mult)}
        </text>
      )}
    </svg>
  );
}

function HistoryRow({ history }: { history: number[] }) {
  return (
    <div className="center noscroll" style={{ gap: 6, overflowX: 'auto', padding: '2px 0' }}>
      {history.map((h, i) => (
        <span
          key={i}
          className="mono"
          style={{
            flex: '0 0 auto',
            fontSize: 11,
            fontWeight: 700,
            padding: '4px 8px',
            borderRadius: 7,
            background: h >= 2 ? 'var(--win-soft)' : 'var(--bg-3)',
            color: h >= 2 ? 'var(--win)' : 'var(--text-muted)',
          }}
        >
          {h.toFixed(2)}×
        </span>
      ))}
    </div>
  );
}

export function Crash() {
  const ctx = useGameCtx();
  const haptics = usePrefsStore((s) => s.haptics);

  const [variant, setVariant] = useState<CurveVariant>('area');
  const [phase, setPhase] = useState<CrashPhase>('betting');
  const [mult, setMult] = useState(1.0);
  const [count, setCount] = useState(5.0);
  const [pts, setPts] = useState<Pt[]>([{ m: 1 }]);
  const [history, setHistory] = useState<number[]>([]);
  const [players, setPlayers] = useState<CrashPlayerInfo[]>(
    PLAYERS.map((p) => ({ username: p.n, bet: p.bet, cashed_at: p.cashed })),
  );
  const [bet, setBet] = useState('25');
  const [auto, setAuto] = useState('2.00');
  const [placed, setPlaced] = useState(false);
  const [cashedAt, setCashedAt] = useState<number | null>(null);
  const [lastWin, setLastWin] = useState<number | null>(null);

  const clientRef = useRef(createCrashClient());
  const placedRef = useRef(false);
  const betRef = useRef(25);
  betRef.current = parseFloat(bet) || 0;

  useEffect(() => {
    const client = clientRef.current;
    const offEvent = client.onEvent((ev) => {
      switch (ev.type) {
        case 'round_state':
          setPhase(ev.phase);
          setHistory(ev.history);
          if (ev.phase === 'betting') {
            setMult(1);
            setPts([{ m: 1 }]);
            setCashedAt(null);
            setLastWin(null);
            placedRef.current = false;
            setPlaced(false);
            if (ev.countdown !== undefined) setCount(ev.countdown);
          } else if (ev.phase === 'running') {
            setMult(ev.multiplier ?? 1);
            setPts([{ m: 1 }]);
          } else if (ev.phase === 'crashed') {
            setMult(ev.multiplier ?? 1);
            setPts((p) => [...p, { m: ev.multiplier ?? 1 }]);
          }
          break;
        case 'tick':
          setMult(ev.multiplier);
          setPts((p) => (p.length > 240 ? p : [...p, { m: ev.multiplier }]));
          break;
        case 'bet_accepted':
          placedRef.current = true;
          setPlaced(true);
          break;
        case 'cashout': {
          // Server-authoritative payout.
          setCashedAt(ev.multiplier);
          setLastWin(Number(ev.payout));
          ctx.setBalance((b) => b + Number(ev.payout));
          if (haptics) haptic.notify('success');
          ctx.toast(`Cashed out at ${fmt.mult(ev.multiplier)} · +${ctx.fmtBalNum(Number(ev.payout))}`, 'win');
          break;
        }
        case 'players':
          setPlayers(ev.list);
          break;
        case 'round_result':
          // history is updated via round_state; nothing else needed here.
          break;
      }
    });
    client.connect();
    return () => {
      offEvent();
      client.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- connect once on mount
  }, []);

  // Notify a loss when the round crashes with an un-cashed placed bet.
  const prevPhase = useRef<CrashPhase>('betting');
  useEffect(() => {
    if (phase === 'crashed' && prevPhase.current !== 'crashed') {
      if (placedRef.current && cashedAt == null) {
        if (haptics) haptic.notify('error');
        ctx.toast('Crashed — bet lost', 'loss');
      }
    }
    prevPhase.current = phase;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const n = parseFloat(bet) || 0;
  const insufficient = n > ctx.balance;
  const liveColor = mult >= 5 ? '#ff7a45' : mult >= 2 ? 'var(--gold-bright)' : '#3fcf8e';

  function placeBet() {
    if (insufficient || placed) return;
    ctx.setBalance((b) => b - n);
    if (haptics) haptic.impact('medium');
    clientRef.current.send({
      type: 'place_bet',
      amount: String(n),
      ...(parseFloat(auto) > 0 ? { auto_cashout: parseFloat(auto) } : {}),
    });
  }
  function cashout() {
    clientRef.current.send({ type: 'cashout' });
  }

  let mb: MainButtonConfig;
  if (phase === 'betting') {
    mb = {
      label: placed ? 'Bet placed · waiting' : 'Place bet',
      sub: placed ? null : ctx.fmtBalNum(n),
      disabled: insufficient || placed,
      icon: placed ? 'check' : 'bolt',
      onClick: placeBet,
    };
  } else if (phase === 'running' && placed && cashedAt == null) {
    mb = {
      label: 'Cash out',
      sub: ctx.fmtBalNum(n * mult),
      tone: 'win',
      icon: 'arrowUp',
      onClick: cashout,
    };
  } else if (phase === 'running') {
    mb = cashedAt
      ? { label: `Cashed ${fmt.mult(cashedAt)}`, disabled: true, tone: 'win' }
      : { label: 'Round in progress', disabled: true };
  } else {
    mb = { label: 'Round over', disabled: true };
  }

  return (
    <div className="tg-page has-mainbtn fade-in">
      <ScreenHeader
        title="Crash"
        sub="0.01 – 1000 USDT"
        onBack={ctx.back}
        right={
          <div className="center" style={{ gap: 6 }}>
            <Pill tone="loss" live>
              Live
            </Pill>
            <FairBadge small onClick={() => ctx.nav('fairness')} />
          </div>
        }
      />

      <Card style={{ padding: 12, position: 'relative', overflow: 'hidden' }}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              phase === 'crashed'
                ? 'radial-gradient(80% 80% at 50% 30%, var(--loss-soft), transparent 70%)'
                : 'radial-gradient(90% 90% at 50% 20%, rgba(212,175,55,0.08), transparent 70%)',
            pointerEvents: 'none',
            transition: 'background .3s',
          }}
        />
        <div style={{ position: 'relative', textAlign: 'center', paddingTop: 6 }}>
          {phase === 'betting' ? (
            <>
              <div
                className="muted"
                style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}
              >
                Next round in
              </div>
              <div
                className="mono"
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: 800,
                  fontSize: 52,
                  letterSpacing: '-0.03em',
                  lineHeight: 1.05,
                }}
              >
                {count.toFixed(1)}s
              </div>
            </>
          ) : (
            <div
              className="mono"
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
                fontSize: 56,
                letterSpacing: '-0.03em',
                lineHeight: 1,
                color: phase === 'crashed' ? 'var(--loss)' : liveColor,
                transition: 'color .2s',
                textShadow: phase === 'running' ? '0 0 30px rgba(212,175,55,0.4)' : 'none',
              }}
            >
              {fmt.mult(mult)}
            </div>
          )}
        </div>
        <div style={{ marginTop: 6 }}>
          <CrashCurve pts={pts} mult={mult} phase={phase} variant={variant} color="var(--gold-bright)" />
        </div>
        {cashedAt && phase === 'running' && (
          <div
            className="banner banner-win"
            style={{ position: 'absolute', left: 12, right: 12, bottom: 12, justifyContent: 'center' }}
          >
            <Icon name="check" size={16} />
            Cashed out at {fmt.mult(cashedAt)} · +{ctx.fmtBalNum(lastWin ?? 0)}
          </div>
        )}
      </Card>

      <div className="center" style={{ gap: 8, marginTop: 12 }}>
        <span
          className="muted"
          style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}
        >
          Curve
        </span>
        <Seg<CurveVariant>
          options={[
            { v: 'area', label: 'Area' },
            { v: 'neon', label: 'Neon' },
            { v: 'ribbon', label: 'Ribbon' },
          ]}
          value={variant}
          onChange={setVariant}
        />
      </div>

      <div style={{ marginTop: 12 }}>
        <HistoryRow history={history} />
      </div>

      <div className="flex" style={{ gap: 10, marginTop: 14 }}>
        <div style={{ flex: 1 }}>
          <AmountField
            label="Bet"
            value={bet}
            onChange={setBet}
            unit={ctx.currency.code}
            chips={['½', '2×', 'Max']}
            onChip={(c) => setBet(applyAmountChip(c, n, ctx.balance))}
          />
        </div>
        <div style={{ flex: 1 }}>
          <div className="field">
            <div className="flabel">Auto cash-out</div>
            <div className="finput">
              <input
                inputMode="decimal"
                value={auto}
                onChange={(e) => setAuto(e.target.value.replace(/[^0-9.]/g, ''))}
                aria-label="Auto cash-out"
              />
              <span className="unit">×</span>
            </div>
          </div>
          <div className="readout" style={{ marginTop: 8 }}>
            <div className="ro">
              <div className="k">Win chance</div>
              <div className="v">
                {auto ? Math.min(99, 99 / (parseFloat(auto) || 2)).toFixed(1) : '—'}%
              </div>
            </div>
          </div>
        </div>
      </div>
      {insufficient && (
        <div className="banner banner-loss" style={{ marginTop: 12 }}>
          <Icon name="warn" size={18} />
          Insufficient balance for this bet.
        </div>
      )}

      <div className="section-title">
        <h2 style={{ fontSize: 15 }}>Live players</h2>
        <span className="muted" style={{ fontSize: 12 }}>
          {players.length} in round
        </span>
      </div>
      <Card style={{ padding: '2px 14px' }}>
        <div className="list">
          {players.map((p) => {
            const out = p.cashed_at != null;
            return (
              <div className="li tx-row" key={p.username} style={{ padding: '9px 2px' }}>
                <Avatar name={p.username} size={28} />
                <div className="tx-main">
                  <div className="t1" style={{ fontSize: 13 }}>
                    {p.username}
                  </div>
                </div>
                {out ? (
                  <Pill tone="win">{fmt.mult(p.cashed_at ?? 0)}</Pill>
                ) : (
                  <Pill tone="muted">
                    <span className="spinner" style={{ width: 9, height: 9, borderWidth: 1.5 }} />
                    in
                  </Pill>
                )}
                <span
                  className="tx-amt mono"
                  style={{ fontSize: 13, color: out ? 'var(--win)' : 'var(--text-sec)', minWidth: 56 }}
                >
                  {out ? '+' + ctx.fmtBalNum(p.bet * (p.cashed_at ?? 0)) : ctx.fmtBalNum(p.bet)}
                </span>
              </div>
            );
          })}
        </div>
      </Card>

      <MainButton config={mb} />
    </div>
  );
}
