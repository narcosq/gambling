/* ============================================================
   AURUM — Plinko. Ball drop animated along the fairness-derived path
   into the correct bucket. Uses the published multiplier tables.
   ============================================================ */
import { useRef, useState } from 'react';
import { Card, Seg } from '@/components/primitives';
import { AmountField } from '@/components/AmountField';
import { MainButton } from '@/components/chrome';
import { GameTop } from './Mines';
import { fmt } from '@/lib/format';
import { applyAmountChip } from '@/lib/games';
import { useGameCtx } from '@/hooks/useGameCtx';
import { usePrefsStore } from '@/store/prefsStore';
import { haptic } from '@/telegram/telegram';
import { api } from '@/api';
import { PLINKO_TABLES, type PlinkoRisk, type PlinkoResult } from '@/lib/fairness';

const ROWS = 10;

export function Plinko() {
  const ctx = useGameCtx();
  const haptics = usePrefsStore((s) => s.haptics);
  const [risk, setRisk] = useState<PlinkoRisk>('med');
  const [bet, setBet] = useState('25');
  const [ball, setBall] = useState<{ col: number; row: number } | null>(null);
  const [landed, setLanded] = useState<number | null>(null);
  const [dropping, setDropping] = useState(false);
  const ivRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const mults = PLINKO_TABLES[ROWS][risk];
  const n = parseFloat(bet) || 0;

  async function drop() {
    if (dropping || n > ctx.balance) return;
    setDropping(true);
    setLanded(null);
    if (haptics) haptic.impact('medium');

    const res = await api.betPlinko({ amount: String(n), rows: ROWS, risk });
    const result = res.result as PlinkoResult;
    const path = result.path;
    const payout = Number(res.payout);
    const settledBalance = Number(res.balance);
    const mult = Number(result.multiplier);

    let row = 0;
    let col = 0;
    setBall({ col: 0, row: 0 });
    ivRef.current = setInterval(() => {
      col += path[row] ?? 0;
      row += 1;
      if (row >= ROWS) {
        if (ivRef.current) clearInterval(ivRef.current);
        setBall(null);
        finish(result.bucket, mult, payout, settledBalance);
      } else {
        setBall({ col, row });
      }
    }, 90);
  }

  function finish(bucket: number, mult: number, payout: number, settledBalance: number) {
    setLanded(bucket);
    setDropping(false);
    ctx.setBalance(settledBalance);
    if (haptics) haptic.notify(mult >= 1 ? 'success' : 'error');
    ctx.toast(`${fmt.mult(mult)} · ${mult >= 1 ? '+' : ''}${ctx.fmtBalNum(payout)}`, mult >= 1 ? 'win' : 'loss');
  }

  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop title="Plinko" sub="Drop & multiply" />
      <Card pad style={{ position: 'relative' }}>
        <div style={{ position: 'relative', height: 196 }}>
          {Array.from({ length: ROWS }).map((_, r) => (
            <div
              key={r}
              style={{
                position: 'absolute',
                top: `${(r / (ROWS - 1)) * 88}%`,
                left: '50%',
                transform: 'translateX(-50%)',
                display: 'flex',
                gap: 16,
              }}
            >
              {Array.from({ length: r + 2 }).map((_, c) => {
                const isBall = ball && ball.row === r && ball.col === c;
                return (
                  <span
                    key={c}
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 9,
                      background: isBall ? 'transparent' : 'var(--border-strong)',
                      position: 'relative',
                    }}
                  >
                    {isBall && (
                      <span
                        style={{
                          position: 'absolute',
                          inset: -5,
                          borderRadius: 9,
                          background: 'var(--gold-bright)',
                          boxShadow: 'var(--glow-gold)',
                        }}
                      />
                    )}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex" style={{ gap: 3, marginTop: 4 }}>
          {mults.map((m, i) => (
            <div
              key={i}
              style={{
                flex: 1,
                textAlign: 'center',
                padding: '6px 0',
                borderRadius: 7,
                fontSize: 10,
                fontWeight: 800,
                fontFamily: 'var(--font-mono)',
                background:
                  landed === i ? 'var(--gold)' : m >= 5 ? 'var(--loss-soft)' : m >= 1 ? 'var(--bg-4)' : 'var(--bg-3)',
                color:
                  landed === i ? '#0a0d12' : m >= 5 ? 'var(--loss)' : m >= 1 ? 'var(--text-pri)' : 'var(--text-muted)',
                transition: 'all .2s',
                transform: landed === i ? 'translateY(-3px)' : 'none',
              }}
            >
              {m}×
            </div>
          ))}
        </div>
      </Card>

      <div className="section-title">
        <h2 style={{ fontSize: 15 }}>Risk</h2>
      </div>
      <Seg<PlinkoRisk>
        options={[
          { v: 'low', label: 'Low' },
          { v: 'med', label: 'Medium' },
          { v: 'high', label: 'High' },
        ]}
        value={risk}
        onChange={setRisk}
      />
      <div style={{ marginTop: 14 }}>
        <AmountField
          label="Bet"
          value={bet}
          onChange={setBet}
          unit={ctx.currency.code}
          chips={['½', '2×', 'Max']}
          onChip={(c) => setBet(applyAmountChip(c, n, ctx.balance))}
        />
      </div>
      <MainButton
        config={{
          label: dropping ? 'Dropping…' : 'Drop ball',
          sub: dropping ? null : ctx.fmtBalNum(n),
          icon: 'bolt',
          loading: dropping,
          disabled: n > ctx.balance,
          onClick: drop,
        }}
      />
    </div>
  );
}
