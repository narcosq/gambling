/* ============================================================
   AURUM — Slots (3×5, 20 lines). Reels ease to the API-determined
   grid; winning paylines highlighted; win celebration overlay.
   ============================================================ */
import { useEffect, useRef, useState } from 'react';
import { Card } from '@/components/primitives';
import { AmountField } from '@/components/AmountField';
import { MainButton } from '@/components/chrome';
import { GameTop } from './Mines';
import { applyAmountChip } from '@/lib/games';
import { useGameCtx } from '@/hooks/useGameCtx';
import { usePrefsStore } from '@/store/prefsStore';
import { haptic } from '@/telegram/telegram';
import { api } from '@/api';
import {
  SLOT_GLYPHS,
  SLOT_PAYLINES,
  SLOT_PAYTABLE,
  type SlotSymbol,
  type SlotsResult,
} from '@/lib/fairness';

const ALL_SYMBOLS: SlotSymbol[] = ['cherry', 'lemon', 'bell', 'star', 'gem', 'seven'];
function randSym(): SlotSymbol {
  return ALL_SYMBOLS[Math.floor(Math.random() * ALL_SYMBOLS.length)];
}
function randGrid(): SlotSymbol[][] {
  return Array.from({ length: 5 }, () => [randSym(), randSym(), randSym()]);
}

export function Slots() {
  const ctx = useGameCtx();
  const haptics = usePrefsStore((s) => s.haptics);
  const [bet, setBet] = useState('25');
  const [grid, setGrid] = useState<SlotSymbol[][]>(() => randGrid());
  const [spinning, setSpinning] = useState(false);
  const [stoppedCols, setStoppedCols] = useState(5);
  const [win, setWin] = useState<number | null>(null);
  const [hotRows, setHotRows] = useState<Set<number>>(new Set());
  const ivRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const n = parseFloat(bet) || 0;

  useEffect(
    () => () => {
      if (ivRef.current) clearInterval(ivRef.current);
      timersRef.current.forEach(clearTimeout);
    },
    [],
  );

  async function spin() {
    if (spinning || n > ctx.balance) return;
    setSpinning(true);
    setWin(null);
    setHotRows(new Set());
    setStoppedCols(0);
    if (haptics) haptic.impact('medium');

    const res = await api.spinSlots({ amount: String(n) });
    const result = res.result as SlotsResult;
    const finalGrid = result.grid;
    const payout = Number(res.payout);
    const settledBalance = Number(res.balance);

    ivRef.current = setInterval(() => {
      setGrid(randGrid());
    }, 70);

    timersRef.current = [0, 1, 2, 3, 4].map((c) =>
      setTimeout(
        () => {
          setGrid((gg) => {
            const next = gg.map((col) => col.slice());
            next[c] = finalGrid[c];
            return next;
          });
          setStoppedCols(c + 1);
          if (c === 4) {
            if (ivRef.current) clearInterval(ivRef.current);
            setSpinning(false);
            // Rows that are part of a winning payline (for highlight).
            const rows = new Set<number>();
            result.win_lines.forEach((wl) => {
              const linePattern = SLOT_PAYLINES[wl.line];
              for (let reel = 0; reel < wl.count; reel++) rows.add(linePattern[reel]);
            });
            setHotRows(rows);
            if (payout > 0) {
              ctx.setBalance(settledBalance);
              setWin(payout);
              if (haptics) haptic.notify('success');
              ctx.toast(`Win · +${ctx.fmtBalNum(payout)}`, 'win');
            } else {
              ctx.setBalance(settledBalance);
              if (haptics) haptic.notify('error');
              ctx.toast('No win — spin again', 'loss');
            }
          }
        },
        450 + c * 260,
      ),
    );
  }

  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop title="Slots" sub="3×5 · 20 lines" />
      <Card pad style={{ position: 'relative', overflow: 'hidden' }}>
        {win != null && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 4,
              background: 'radial-gradient(70% 70% at 50% 40%, rgba(212,175,55,0.22), transparent 70%)',
              display: 'grid',
              placeItems: 'center',
              pointerEvents: 'none',
              animation: 'fade-in .3s',
            }}
          >
            <div style={{ textAlign: 'center' }}>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 800,
                  letterSpacing: '0.1em',
                  color: 'var(--gold-bright)',
                  textTransform: 'uppercase',
                }}
              >
                Big win
              </div>
              <div
                className="mono win"
                style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 34 }}
              >
                +{ctx.fmtBalNum(win)}
              </div>
            </div>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: 6 }}>
          {grid.map((col, ci) => (
            <div key={ci} className="stack" style={{ gap: 6 }}>
              {col.map((s, ri) => {
                const hot = hotRows.has(ri);
                return (
                  <div
                    key={ri}
                    style={{
                      aspectRatio: '1',
                      borderRadius: 11,
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: 27,
                      background: hot ? 'var(--gold)' : 'var(--bg-3)',
                      border: '1px solid ' + (hot ? 'var(--gold-bright)' : 'var(--border)'),
                      filter: ci >= stoppedCols ? 'blur(1.4px)' : 'none',
                      transition: 'background .2s, filter .1s',
                    }}
                  >
                    {SLOT_GLYPHS[s]}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </Card>

      <div className="section-title">
        <h2 style={{ fontSize: 15 }}>Paytable</h2>
        <span className="muted" style={{ fontSize: 11 }}>
          5-of-a-kind
        </span>
      </div>
      <Card pad>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10 }}>
          {ALL_SYMBOLS.map((s) => (
            <div key={s} className="center" style={{ gap: 8, justifyContent: 'center' }}>
              <span style={{ fontSize: 20 }}>{SLOT_GLYPHS[s]}</span>
              <span className="mono win" style={{ fontWeight: 700, fontSize: 13 }}>
                {SLOT_PAYTABLE[s][2]}×
              </span>
            </div>
          ))}
        </div>
      </Card>

      <div style={{ marginTop: 14 }}>
        <AmountField
          label="Bet per spin"
          value={bet}
          onChange={setBet}
          unit={ctx.currency.code}
          chips={['½', '2×', 'Max']}
          onChip={(c) => setBet(applyAmountChip(c, n, ctx.balance))}
        />
      </div>
      <MainButton
        config={{
          label: spinning ? 'Spinning…' : 'Spin',
          sub: spinning ? null : ctx.fmtBalNum(n),
          icon: 'refresh',
          loading: spinning,
          disabled: n > ctx.balance,
          onClick: spin,
        }}
      />
    </div>
  );
}
