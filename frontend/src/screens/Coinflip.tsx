/* ============================================================
   AURUM — Coinflip. Heads/tails pick; the coin spins and then
   settles HONESTLY onto the server-determined face (no fake
   near-miss). Payout ~1.98×; streak tracker; verify hand-off.
   ============================================================ */
import { useEffect, useRef, useState } from 'react';
import { Card, Readout } from '@/components/primitives';
import { AmountField } from '@/components/AmountField';
import { MainButton } from '@/components/chrome';
import { GameTop } from './Mines';
import { fmt } from '@/lib/format';
import { applyAmountChip } from '@/lib/games';
import { useGameCtx } from '@/hooks/useGameCtx';
import { usePrefsStore } from '@/store/prefsStore';
import { useVerifyStore } from '@/store/verifyStore';
import { haptic } from '@/telegram/telegram';
import { api } from '@/api';
import type { CoinflipResult } from '@/lib/fairness';

type Side = 'heads' | 'tails';

/** ~1.98× on a 50/50 flip (1% house edge), matching the fairness module. */
const COINFLIP_MULT = 1.98;

/** Resolve a side to its resting X-rotation. Heads faces front (0°), tails
    is flipped to its back face (180°). Honest: we rotate TO the result. */
function faceDeg(side: Side): number {
  return side === 'heads' ? 0 : 180;
}

export function Coinflip() {
  const ctx = useGameCtx();
  const haptics = usePrefsStore((s) => s.haptics);
  const setPending = useVerifyStore((s) => s.setPending);

  const [pick, setPick] = useState<Side>('heads');
  const [bet, setBet] = useState('25');
  const [flipping, setFlipping] = useState(false);
  const [deg, setDeg] = useState(0);
  const [landed, setLanded] = useState<Side | null>(null);
  const [won, setWon] = useState<boolean | null>(null);
  const [streak, setStreak] = useState(0);
  const [best, setBest] = useState(0);
  const [round, setRound] = useState<CoinflipResult | null>(null);
  const fairnessRef = useRef<{ seedHash: string; clientSeed?: string; nonce: number } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const n = parseFloat(bet) || 0;
  const overBalance = n > ctx.balance;

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  async function doFlip() {
    if (flipping || overBalance || n <= 0) return;
    setFlipping(true);
    setWon(null);
    setLanded(null);
    if (haptics) haptic.impact('medium');

    // Authoritative outcome from the API (fairness-derived). The server
    // returns the settled balance; we reconcile to it after the animation.
    const res = await api.betCoinflip({ amount: String(n), side: pick });
    const result = res.result as CoinflipResult;
    const final = result.landed;
    const payout = Number(res.payout);
    const settledBalance = Number(res.balance);
    fairnessRef.current = {
      seedHash: res.fairness.seed_hash,
      clientSeed: res.fairness.client_seed,
      nonce: res.fairness.nonce,
    };

    // Spin for a fixed number of whole turns, then come to rest on the
    // SERVER face. No mid-flight bias toward the player's pick.
    const SPINS = 5;
    setDeg((prev) => {
      const base = Math.ceil(prev / 360) * 360;
      return base + SPINS * 360 + faceDeg(final);
    });

    timerRef.current = setTimeout(() => {
      finish(result, payout, settledBalance);
    }, 1700);
  }

  function finish(result: CoinflipResult, payout: number, settledBalance: number) {
    const final = result.landed;
    const win = payout > 0;
    setFlipping(false);
    setLanded(final);
    setWon(win);
    setRound(result);
    ctx.setBalance(settledBalance);

    setStreak((prev) => {
      const next = win ? prev + 1 : 0;
      setBest((b) => Math.max(b, next));
      return next;
    });

    if (win) {
      if (haptics) haptic.notify('success');
      ctx.toast(`${final === 'heads' ? 'Heads' : 'Tails'} · +${ctx.fmtBalNum(payout)}`, 'win');
    } else {
      if (haptics) haptic.notify('error');
      ctx.toast(`${final === 'heads' ? 'Heads' : 'Tails'} · lost`, 'loss');
    }
  }

  function verifyRound() {
    const f = fairnessRef.current;
    if (!round || !f) return;
    setPending({
      game: 'coinflip',
      seedHash: f.seedHash,
      clientSeed: f.clientSeed,
      nonce: f.nonce,
      params: { side: round.side },
      outcomeLabel: `${round.landed} · ${won ? 'win' : 'loss'}`,
      recordedMultiplier: won ? round.multiplier : '0',
    });
    ctx.nav('fairness');
  }

  const faceColor =
    landed == null
      ? 'var(--gold-bright)'
      : won === true
        ? 'var(--win)'
        : 'var(--loss)';

  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop title="Coinflip" sub="Heads or tails · 50/50" />

      <Card pad style={{ overflow: 'hidden' }}>
        {/* Coin stage */}
        <div
          style={{
            perspective: 700,
            display: 'grid',
            placeItems: 'center',
            padding: '14px 0 18px',
          }}
        >
          <div
            style={{
              width: 116,
              height: 116,
              position: 'relative',
              transformStyle: 'preserve-3d',
              transform: `rotateX(${deg}deg)`,
              transition: flipping
                ? 'transform 1.7s cubic-bezier(0.16, 1, 0.3, 1)'
                : 'transform 0.5s var(--ease-spring)',
            }}
          >
            {/* Heads face (front, 0°) */}
            <CoinFace label="H" front color={faceColor} />
            {/* Tails face (back, 180°) */}
            <CoinFace label="T" color={faceColor} />
          </div>
        </div>

        <div style={{ textAlign: 'center', marginTop: 2 }}>
          <div
            className="mono"
            style={{
              fontWeight: 800,
              fontSize: 15,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color:
                landed == null
                  ? 'var(--text-muted)'
                  : won
                    ? 'var(--win)'
                    : 'var(--loss)',
              transition: 'color .2s',
            }}
          >
            {flipping
              ? 'Flipping…'
              : landed == null
                ? 'Pick a side'
                : `Landed ${landed === 'heads' ? 'Heads' : 'Tails'}`}
          </div>
        </div>
      </Card>

      {/* Side picker */}
      <div className="flex" style={{ gap: 10, marginTop: 12 }}>
        {(['heads', 'tails'] as Side[]).map((s) => {
          const active = pick === s;
          return (
            <button
              key={s}
              onClick={() => {
                if (flipping) return;
                setPick(s);
                if (haptics) haptic.selection();
              }}
              style={{
                flex: 1,
                padding: '14px 0',
                borderRadius: 'var(--r-lg)',
                display: 'grid',
                placeItems: 'center',
                gap: 6,
                background: active ? 'var(--gold)' : 'var(--bg-3)',
                border: '1px solid ' + (active ? 'var(--gold-bright)' : 'var(--border)'),
                color: active ? '#0a0d12' : 'var(--text-sec)',
                fontWeight: 800,
                fontSize: 14,
                transition: 'all .15s var(--ease-spring)',
              }}
            >
              <span style={{ fontSize: 26 }}>{s === 'heads' ? '🪙' : '⚪'}</span>
              {s === 'heads' ? 'Heads' : 'Tails'}
            </button>
          );
        })}
      </div>

      {/* Streak tracker */}
      <div className="row-between" style={{ marginTop: 12 }}>
        <div className="center" style={{ gap: 7 }}>
          <span className="muted" style={{ fontSize: 12 }}>
            Win streak
          </span>
          <span
            className="mono"
            style={{ fontWeight: 800, fontSize: 14, color: streak > 0 ? 'var(--gold-bright)' : 'var(--text-muted)' }}
          >
            {streak}
          </span>
        </div>
        <span className="muted mono" style={{ fontSize: 11 }}>
          Best {best}
        </span>
      </div>

      <div style={{ marginTop: 12 }}>
        <Readout
          items={[
            { k: 'Multiplier', v: fmt.mult(COINFLIP_MULT) },
            { k: 'Win chance', v: '50%' },
            { k: 'Payout', v: ctx.fmtBalNum(n * COINFLIP_MULT), win: true },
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

      {overBalance && (
        <div className="banner banner-loss" style={{ marginTop: 12 }}>
          Insufficient balance for this bet.
        </div>
      )}

      {/* Verify link for the just-played round */}
      {round && !flipping && (
        <button
          onClick={verifyRound}
          className="center"
          style={{
            width: '100%',
            justifyContent: 'center',
            gap: 6,
            marginTop: 14,
            color: 'var(--gold-text)',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          Verify this round (nonce {fairnessRef.current?.nonce}) →
        </button>
      )}

      <MainButton
        config={{
          label: flipping ? 'Flipping…' : 'Flip coin',
          sub: flipping ? null : ctx.fmtBalNum(n),
          icon: 'refresh',
          loading: flipping,
          disabled: overBalance || n <= 0,
          onClick: doFlip,
        }}
      />
    </div>
  );
}

/** A single coin face. The back face is pre-rotated 180° so it shows when
    the coin rests on tails. */
function CoinFace({ label, front, color }: { label: string; front?: boolean; color: string }) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        borderRadius: '50%',
        backfaceVisibility: 'hidden',
        transform: front ? 'rotateX(0deg)' : 'rotateX(180deg)',
        background: 'radial-gradient(60% 60% at 38% 32%, var(--gold-bright), var(--gold) 60%, var(--gold-deep) 100%)',
        boxShadow: 'var(--glow-gold), inset 0 0 0 4px rgba(0,0,0,0.18)',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <span
        style={{
          fontFamily: 'var(--font-display)',
          fontWeight: 800,
          fontSize: 46,
          lineHeight: 1,
          color: '#0a0d12',
        }}
      >
        {label}
      </span>
      <span
        aria-hidden
        style={{
          position: 'absolute',
          inset: 9,
          borderRadius: '50%',
          border: '2px dashed rgba(0,0,0,0.22)',
          // Tie the ring tint to win/loss without overpowering the gold face.
          boxShadow: color === 'var(--gold-bright)' ? 'none' : `0 0 0 2px ${color}`,
        }}
      />
    </div>
  );
}
