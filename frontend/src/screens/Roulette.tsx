/* ============================================================
   AURUM — Roulette (European). Chip placement on a bet board, wheel
   spins to the API-determined pocket, payouts resolved by the API.
   ============================================================ */
import { useRef, useState } from 'react';
import { Card, Readout } from '@/components/primitives';
import { AmountField } from '@/components/AmountField';
import { MainButton } from '@/components/chrome';
import { GameTop } from './Mines';
import { applyAmountChip } from '@/lib/games';
import { useGameCtx } from '@/hooks/useGameCtx';
import { usePrefsStore } from '@/store/prefsStore';
import { haptic } from '@/telegram/telegram';
import { api } from '@/api';
import { rouletteColor, type RouletteResult, type RouletteBetKind } from '@/lib/fairness';

const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

type BoardKey = Extract<
  RouletteBetKind,
  'red' | 'black' | 'even' | 'odd' | 'low' | 'high' | 'd1' | 'd2' | 'd3'
>;

export function Roulette() {
  const ctx = useGameCtx();
  const haptics = usePrefsStore((s) => s.haptics);
  const [bet, setBet] = useState('25');
  const [chips, setChips] = useState<Partial<Record<BoardKey, number>>>({});
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const n = parseFloat(bet) || 0;
  const totalStake = Object.values(chips).reduce<number>((a, b) => a + (b ?? 0), 0);

  const seg = 360 / 37;
  const grad = WHEEL_ORDER.map((num, i) => {
    const c = rouletteColor(num);
    const col = c === 'green' ? '#1f8a5b' : c === 'red' ? '#c0392f' : '#2f3542';
    return `${col} ${i * seg}deg ${(i + 1) * seg}deg`;
  }).join(',');

  function place(key: BoardKey) {
    if (spinning || n <= 0) return;
    setChips((c) => {
      const x = { ...c };
      if (x[key]) delete x[key];
      else x[key] = n;
      return x;
    });
    if (haptics) haptic.selection();
  }

  async function spin() {
    if (spinning || totalStake === 0 || totalStake > ctx.balance) return;
    setSpinning(true);
    setResult(null);
    if (haptics) haptic.impact('medium');

    const bets = (Object.entries(chips) as Array<[BoardKey, number]>).map(([kind, amount]) => ({
      kind,
      amount: String(amount),
    }));
    const res = await api.betRoulette({ bets });
    const outcome = res.result as RouletteResult;
    const pocket = outcome.pocket;
    const payout = Number(res.payout);
    const settledBalance = Number(res.balance);

    const idx = WHEEL_ORDER.indexOf(pocket);
    const target = 360 * 5 + (360 - (idx * seg + seg / 2));
    setAngle((a) => a - (a % 360) + target);

    timerRef.current = setTimeout(() => {
      setResult(pocket);
      setSpinning(false);
      ctx.setBalance(settledBalance);
      if (payout > 0) {
        if (haptics) haptic.notify('success');
        ctx.toast(`${pocket} ${outcome.color} · +${ctx.fmtBalNum(payout)}`, 'win');
      } else {
        if (haptics) haptic.notify('error');
        ctx.toast(`${pocket} ${outcome.color} · no win`, 'loss');
      }
      setChips({});
    }, 3600);
  }

  const cell = (key: BoardKey, label: string, tone?: 'red' | 'black') => (
    <button
      onClick={() => place(key)}
      style={{
        position: 'relative',
        flex: 1,
        padding: '11px 4px',
        borderRadius: 10,
        fontWeight: 700,
        fontSize: 12,
        background:
          tone === 'red'
            ? 'rgba(179,50,47,0.22)'
            : tone === 'black'
              ? 'rgba(255,255,255,0.05)'
              : 'var(--bg-3)',
        border: '1px solid ' + (chips[key] ? 'var(--gold)' : 'var(--border)'),
        color: 'var(--text-pri)',
        transition: 'all .12s',
      }}
    >
      {label}
      {chips[key] && (
        <span
          style={{
            position: 'absolute',
            top: -7,
            right: -5,
            width: 20,
            height: 20,
            borderRadius: 9,
            background: 'var(--gold)',
            color: '#0a0d12',
            fontSize: 9,
            fontWeight: 800,
            display: 'grid',
            placeItems: 'center',
            border: '2px solid var(--bg-1)',
          }}
        >
          {chips[key]}
        </span>
      )}
    </button>
  );

  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop title="Roulette" sub="European · single zero" />
      <Card pad style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ position: 'relative', width: 188, height: 188 }}>
          <div
            style={{
              position: 'absolute',
              top: -3,
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 3,
              width: 0,
              height: 0,
              borderLeft: '8px solid transparent',
              borderRight: '8px solid transparent',
              borderTop: '13px solid var(--gold-bright)',
            }}
          />
          <div
            style={{
              width: '100%',
              height: '100%',
              borderRadius: '50%',
              background: `conic-gradient(${grad})`,
              transform: `rotate(${angle}deg)`,
              transition: spinning ? 'transform 3.5s cubic-bezier(0.15,0.6,0.2,1)' : 'none',
              boxShadow: '0 0 0 6px var(--bg-3), 0 0 0 8px var(--border-gold), var(--shadow-pop)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              inset: '32%',
              borderRadius: '50%',
              background: 'var(--bg-1)',
              border: '1px solid var(--border-gold)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <span
              className="mono"
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
                fontSize: 30,
                color:
                  result == null
                    ? 'var(--text-muted)'
                    : rouletteColor(result) === 'red'
                      ? '#e06b68'
                      : rouletteColor(result) === 'green'
                        ? 'var(--win)'
                        : 'var(--text-pri)',
              }}
            >
              {result == null ? '—' : result}
            </span>
          </div>
        </div>
      </Card>

      <div className="stack" style={{ gap: 8, marginTop: 14 }}>
        <div className="flex" style={{ gap: 6 }}>
          {cell('d1', '1st 12')}
          {cell('d2', '2nd 12')}
          {cell('d3', '3rd 12')}
        </div>
        <div className="flex" style={{ gap: 6 }}>
          {cell('low', '1-18')}
          {cell('even', 'EVEN')}
          {cell('red', 'RED', 'red')}
          {cell('black', 'BLACK', 'black')}
          {cell('odd', 'ODD')}
          {cell('high', '19-36')}
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <Readout
          items={[
            { k: 'Chip size', v: ctx.fmtBalNum(n) },
            { k: 'Total staked', v: ctx.fmtBalNum(totalStake) },
          ]}
        />
      </div>
      <div style={{ marginTop: 12 }}>
        <AmountField
          label="Chip size"
          value={bet}
          onChange={setBet}
          unit={ctx.currency.code}
          chips={['5', '25', '100']}
          onChip={(c) => setBet(applyAmountChip(c, n, ctx.balance))}
        />
      </div>
      <MainButton
        config={{
          label: spinning ? 'Spinning…' : totalStake ? 'Spin' : 'Place a chip',
          sub: spinning || !totalStake ? null : ctx.fmtBalNum(totalStake),
          icon: 'refresh',
          loading: spinning,
          disabled: !totalStake || totalStake > ctx.balance,
          onClick: spin,
        }}
      />
    </div>
  );
}
