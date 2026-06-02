/* ============================================================
   AURUM — Mines (5×5). Stateful round via the API (open → reveal →
   cashout). Outcomes are server-derived from the fairness module.
   ============================================================ */
import { useState } from 'react';
import { fmt } from '@/lib/format';
import { applyAmountChip } from '@/lib/games';
import { Card, Chip, FairBadge, Pill, ScreenHeader } from '@/components/primitives';
import { AmountField } from '@/components/AmountField';
import { MainButton, type MainButtonConfig } from '@/components/chrome';
import { Icon } from '@/lib/icons';
import { useGameCtx } from '@/hooks/useGameCtx';
import { usePrefsStore } from '@/store/prefsStore';
import { haptic } from '@/telegram/telegram';
import { api } from '@/api';
import type { MinesRoundState } from '@/api/client';

const SIZE = 25;
type Cell = null | 'gem' | 'mine' | 'mine-rev';

function GameTop({ title, sub }: { title: string; sub: string }) {
  const ctx = useGameCtx();
  return (
    <ScreenHeader
      title={title}
      sub={sub}
      onBack={ctx.back}
      right={
        <div className="center" style={{ gap: 6 }}>
          <Pill tone="muted" style={{ height: 22 }}>
            RTP 99%
          </Pill>
          <FairBadge small onClick={() => ctx.nav('fairness')} />
        </div>
      }
    />
  );
}
export { GameTop };

export function Mines() {
  const ctx = useGameCtx();
  const haptics = usePrefsStore((s) => s.haptics);
  const [mines, setMines] = useState(3);
  const [bet, setBet] = useState('25');
  const [round, setRound] = useState<MinesRoundState | null>(null);
  const [cells, setCells] = useState<Cell[]>(Array<Cell>(SIZE).fill(null));
  const [busy, setBusy] = useState(false);

  const n = parseFloat(bet) || 0;
  const active = round?.active ?? false;
  const picks = round?.picks.length ?? 0;
  const curMult = round ? Number(round.multiplier) : 1;
  const nextMult = round ? Number(round.next_multiplier) : 1;

  async function start() {
    if (busy || n > ctx.balance) return;
    setBusy(true);
    try {
      const r = await api.openMines({ amount: String(n), mines });
      ctx.setBalance(Number(r.balance));
      setRound(r);
      setCells(Array<Cell>(SIZE).fill(null));
      if (haptics) haptic.impact('medium');
    } finally {
      setBusy(false);
    }
  }

  async function pick(i: number) {
    if (!round || !round.active || busy || cells[i]) return;
    setBusy(true);
    try {
      const r = await api.revealMines(round.round_id, i);
      ctx.setBalance(Number(r.balance));
      setRound(r);
      if (r.exploded) {
        const next = cells.slice();
        next[i] = 'mine';
        (r.mine_positions ?? []).forEach((m) => {
          if (!next[m]) next[m] = 'mine-rev';
        });
        setCells(next);
        if (haptics) haptic.notify('error');
        ctx.toast('Hit a mine — bet lost', 'loss');
      } else {
        setCells((prev) => {
          const next = prev.slice();
          next[i] = 'gem';
          return next;
        });
        if (haptics) haptic.selection();
      }
    } finally {
      setBusy(false);
    }
  }

  async function cashout() {
    if (!round || busy) return;
    setBusy(true);
    try {
      const r = await api.cashoutMines(round.round_id);
      const win = n * Number(r.multiplier);
      ctx.setBalance(Number(r.balance));
      setRound(r);
      setCells((prev) => {
        const next = prev.slice();
        (r.mine_positions ?? []).forEach((m) => {
          if (!next[m]) next[m] = 'mine-rev';
        });
        return next;
      });
      if (haptics) haptic.notify('success');
      ctx.toast(`Cashed out · +${ctx.fmtBalNum(win)}`, 'win');
    } finally {
      setBusy(false);
    }
  }

  const mb: MainButtonConfig = active
    ? picks > 0
      ? { label: 'Cash out', sub: ctx.fmtBalNum(n * curMult), tone: 'win', icon: 'arrowUp', onClick: cashout }
      : { label: 'Pick a tile…', disabled: true }
    : { label: 'Place bet & start', sub: ctx.fmtBalNum(n), icon: 'bolt', disabled: n > ctx.balance, onClick: start };

  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop title="Mines" sub="Find the gems" />
      <Card pad>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <div
              className="muted"
              style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}
            >
              Multiplier
            </div>
            <div
              className="mono"
              style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 30, color: 'var(--gold-bright)' }}
            >
              {fmt.mult(active ? curMult : 1)}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="muted" style={{ fontSize: 11 }}>
              Next tile
            </div>
            <div className="mono win" style={{ fontWeight: 700, fontSize: 15 }}>
              {fmt.mult(active ? nextMult : 1)}
            </div>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: 8 }}>
          {cells.map((c, i) => (
            <button
              key={i}
              onClick={() => pick(i)}
              disabled={!active}
              style={{
                aspectRatio: '1',
                borderRadius: 12,
                border: '1px solid var(--border)',
                display: 'grid',
                placeItems: 'center',
                fontSize: 24,
                background:
                  c === 'gem'
                    ? 'var(--win-soft)'
                    : c === 'mine'
                      ? 'var(--loss-soft)'
                      : c === 'mine-rev'
                        ? 'rgba(255,255,255,0.03)'
                        : 'var(--bg-3)',
                borderColor:
                  c === 'gem'
                    ? 'oklch(0.78 0.13 158 / 0.5)'
                    : c === 'mine'
                      ? 'oklch(0.68 0.18 22 / 0.6)'
                      : 'var(--border)',
                transition: 'all .15s var(--ease-spring)',
                opacity: !active && !c ? 0.5 : 1,
              }}
            >
              {c === 'gem' ? '💎' : c === 'mine' || c === 'mine-rev' ? '💣' : ''}
            </button>
          ))}
        </div>
      </Card>

      {!active && (
        <>
          <div className="section-title">
            <h2 style={{ fontSize: 15 }}>Mines</h2>
            <span className="mono sec">{mines}</span>
          </div>
          <div className="chip-row">
            {[1, 3, 5, 10].map((m) => (
              <Chip key={m} active={mines === m} onClick={() => setMines(m)}>
                {m}
              </Chip>
            ))}
          </div>
        </>
      )}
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
      {n > ctx.balance && (
        <div className="banner banner-loss" style={{ marginTop: 12 }}>
          <Icon name="warn" size={18} />
          Insufficient balance for this bet.
        </div>
      )}
      <MainButton config={mb} />
    </div>
  );
}
