/* ============================================================
   AURUM — Dice. Slider target + over/under; outcome via API.
   ============================================================ */
import { useRef, useState } from 'react';
import { Card, Seg, Readout } from '@/components/primitives';
import { AmountField } from '@/components/AmountField';
import { MainButton } from '@/components/chrome';
import { GameTop } from './Mines';
import { fmt } from '@/lib/format';
import { applyAmountChip } from '@/lib/games';
import { useGameCtx } from '@/hooks/useGameCtx';
import { usePrefsStore } from '@/store/prefsStore';
import { haptic } from '@/telegram/telegram';
import { api } from '@/api';
import type { DiceResult } from '@/lib/fairness';

export function Dice() {
  const ctx = useGameCtx();
  const haptics = usePrefsStore((s) => s.haptics);
  const [target, setTarget] = useState(50);
  const [over, setOver] = useState(true);
  const [bet, setBet] = useState('25');
  const [roll, setRoll] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const [won, setWon] = useState<boolean | null>(null);
  const ivRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const n = parseFloat(bet) || 0;
  const chance = over ? 100 - target : target;
  const mult = chance > 0 ? 99 / chance : 0;

  async function doRoll() {
    if (rolling || n > ctx.balance) return;
    setRolling(true);
    setWon(null);
    if (haptics) haptic.impact('medium');

    // Authoritative outcome from the API (fairness-derived). The API
    // returns the settled balance; we reconcile to it after the animation.
    const res = await api.betDice({
      amount: String(n),
      target,
      direction: over ? 'over' : 'under',
    });
    const result = res.result as DiceResult;
    const final = Number(result.roll);
    const payout = Number(res.payout);
    const settledBalance = Number(res.balance);

    let i = 0;
    ivRef.current = setInterval(() => {
      setRoll(Math.round(Math.random() * 1000) / 10);
      if (++i > 12) {
        if (ivRef.current) clearInterval(ivRef.current);
        finish(final, payout, settledBalance);
      }
    }, 45);
  }

  function finish(final: number, payout: number, settledBalance: number) {
    setRoll(final);
    setRolling(false);
    const win = payout > 0;
    setWon(win);
    ctx.setBalance(settledBalance);
    if (win) {
      if (haptics) haptic.notify('success');
      ctx.toast(`Rolled ${final.toFixed(2)} · +${ctx.fmtBalNum(payout)}`, 'win');
    } else {
      if (haptics) haptic.notify('error');
      ctx.toast(`Rolled ${final.toFixed(2)} · lost`, 'loss');
    }
  }

  const pct = target;
  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop title="Dice" sub="Roll over or under" />
      <Card pad>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div
            className="mono"
            style={{
              fontFamily: 'var(--font-display)',
              fontWeight: 800,
              fontSize: 52,
              letterSpacing: '-0.02em',
              color:
                roll == null
                  ? 'var(--text-muted)'
                  : won === true
                    ? 'var(--win)'
                    : won === false
                      ? 'var(--loss)'
                      : 'var(--text-pri)',
              transition: 'color .2s',
            }}
          >
            {roll == null ? '00.00' : roll.toFixed(2)}
          </div>
        </div>
        <div style={{ position: 'relative', height: 38, marginBottom: 6 }}>
          <div
            style={{
              position: 'absolute',
              top: 14,
              left: 0,
              right: 0,
              height: 10,
              borderRadius: 9,
              background: 'var(--bg-3)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: over ? `${pct}%` : 0,
                right: over ? 0 : `${100 - pct}%`,
                background: 'var(--win-soft)',
              }}
            />
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: over ? 0 : `${pct}%`,
                right: over ? `${100 - pct}%` : 0,
                background: 'var(--loss-soft)',
              }}
            />
          </div>
          <input
            type="range"
            min="2"
            max="98"
            value={target}
            onChange={(e) => setTarget(+e.target.value)}
            style={{ position: 'absolute', top: 8, left: 0, width: '100%', margin: 0, height: 22 }}
            aria-label="target"
          />
        </div>
        <div className="row-between mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          <span>0</span>
          <span style={{ color: 'var(--gold-text)', fontWeight: 700 }}>Target {target}</span>
          <span>100</span>
        </div>
      </Card>

      <div className="flex" style={{ gap: 10, marginTop: 12 }}>
        <Seg
          options={[
            { v: 'under', label: 'Roll Under' },
            { v: 'over', label: 'Roll Over' },
          ]}
          value={over ? 'over' : 'under'}
          onChange={(v) => setOver(v === 'over')}
        />
      </div>
      <div style={{ marginTop: 12 }}>
        <Readout
          items={[
            { k: 'Multiplier', v: fmt.mult(mult) },
            { k: 'Win chance', v: `${chance.toFixed(0)}%` },
            { k: 'Payout', v: ctx.fmtBalNum(n * mult), win: true },
          ]}
        />
      </div>
      <div style={{ marginTop: 12 }}>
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
          label: rolling ? 'Rolling…' : 'Roll dice',
          sub: rolling ? null : ctx.fmtBalNum(n),
          icon: 'dice',
          loading: rolling,
          disabled: n > ctx.balance,
          onClick: doRoll,
        }}
      />
    </div>
  );
}
