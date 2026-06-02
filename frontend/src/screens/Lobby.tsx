/* ============================================================
   AURUM — Lobby + shared lobby widgets.
   ============================================================ */
import { useEffect, useState } from 'react';
import { Icon } from '@/lib/icons';
import { fmt } from '@/lib/format';
import { strings } from '@/lib/i18n';
import { GAMES, WINS, CRASH_HISTORY, LEADERBOARD, type GameMeta } from '@/lib/games';
import { Btn, Card, Avatar, Pill, FairBadge, ScreenHeader } from '@/components/primitives';
import { useGameCtx } from '@/hooks/useGameCtx';

export function BalanceHeader() {
  const ctx = useGameCtx();
  return (
    <div className="balance-head fade-in">
      <div className="balance-row">
        <div>
          <div className="balance-label">{strings.common.totalBalance}</div>
          <div className="balance-amt">
            <span className="num mono">{ctx.fmtBalNum(ctx.balance)}</span>
            <span className="cur">{ctx.currency.code}</span>
          </div>
        </div>
        <FairBadge small onClick={() => ctx.nav('fairness')} />
      </div>
      <div className="balance-actions">
        <Btn variant="gold" block onClick={() => ctx.openSheet('deposit')}>
          <Icon name="plus" size={18} stroke={2.2} />
          {strings.common.deposit}
        </Btn>
        <Btn variant="ghost" block onClick={() => ctx.openSheet('withdraw')}>
          <Icon name="arrowUp" size={18} stroke={2.2} />
          {strings.common.withdraw}
        </Btn>
      </div>
    </div>
  );
}

export function WinsTicker() {
  const items = [...WINS, ...WINS];
  return (
    <div className="ticker" style={{ margin: '16px -16px 0', padding: '0 16px' }}>
      <div className="ticker-track">
        {items.map((w, i) => (
          <div className="ticker-item" key={i}>
            <span className="av">{w.n.slice(0, 1).toUpperCase()}</span>
            <span className="sec">{w.n}</span>
            <span className="muted" style={{ fontSize: 10 }}>
              {w.game}
            </span>
            <span className="mx">{fmt.mult(w.mult)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function GameCard({ g, onClick }: { g: GameMeta; onClick: () => void }) {
  return (
    <button className="game-card" onClick={onClick}>
      <div
        className="game-thumb"
        style={{
          background: `radial-gradient(120% 100% at 50% 0%, oklch(0.5 0.12 ${g.hue} / 0.45), var(--bg-2) 70%)`,
        }}
      >
        {g.live && (
          <span className="badge-tl">
            <Pill tone="loss" live>
              {strings.common.live}
            </Pill>
          </span>
        )}
        {g.tag === 'hot' && !g.live && (
          <span className="badge-tl">
            <Pill tone="gold">Hot</Pill>
          </span>
        )}
        {g.tag === 'new' && (
          <span className="badge-tl">
            <Pill tone="gold">New</Pill>
          </span>
        )}
        <span className="glyph">{g.glyph}</span>
      </div>
      <div className="meta">
        <div className="nm">{g.name}</div>
        <div className="row">
          <span className="muted" style={{ fontSize: 11 }}>
            {g.desc}
          </span>
          <span className="rtp">RTP {g.rtp}</span>
        </div>
      </div>
    </button>
  );
}

/** Lightweight live crash widget for the lobby (local animation). */
export function CrashWidget() {
  const ctx = useGameCtx();
  const [m, setM] = useState(1.0);
  const [busted, setBusted] = useState(false);

  useEffect(() => {
    let t0 = performance.now();
    let bust = 1.5 + Math.random() * 4;
    let stopped = false;
    const iv = setInterval(() => {
      if (stopped) return;
      const dt = (performance.now() - t0) / 1000;
      const val = Math.pow(1.07, dt * 14);
      if (val >= bust) {
        setM(bust);
        setBusted(true);
        stopped = true;
        setTimeout(() => {
          t0 = performance.now();
          bust = 1.5 + Math.random() * 4;
          setBusted(false);
          stopped = false;
        }, 1400);
      } else {
        setM(val);
      }
    }, 60);
    return () => clearInterval(iv);
  }, []);

  return (
    <button
      className="card"
      onClick={() => ctx.nav('crash')}
      style={{ width: '100%', padding: 14, textAlign: 'left', overflow: 'hidden', position: 'relative' }}
    >
      <div className="row-between">
        <div className="center" style={{ gap: 8 }}>
          <span style={{ fontSize: 20 }}>🚀</span>
          <span style={{ fontWeight: 700 }}>Crash</span>
          <Pill tone="loss" live>
            {strings.common.live}
          </Pill>
        </div>
        <Icon name="chevR" size={18} className="muted" />
      </div>
      <div className="center" style={{ gap: 12, marginTop: 10 }}>
        <div
          className="mono"
          style={{
            fontFamily: 'var(--font-display)',
            fontWeight: 800,
            fontSize: 40,
            letterSpacing: '-0.03em',
            color: busted ? 'var(--loss)' : 'var(--gold-bright)',
            transition: 'color .2s',
          }}
        >
          {fmt.mult(m)}
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          {busted ? 'Busted — next round…' : 'Round in progress'}
        </div>
      </div>
      <div className="center" style={{ gap: 5, marginTop: 12, flexWrap: 'wrap' }}>
        {CRASH_HISTORY.slice(0, 8).map((h, i) => (
          <span
            key={i}
            className="mono"
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: '3px 7px',
              borderRadius: 7,
              background: 'var(--bg-3)',
              color: h >= 2 ? 'var(--win)' : 'var(--text-muted)',
            }}
          >
            {h.toFixed(2)}×
          </span>
        ))}
      </div>
    </button>
  );
}

export function Lobby() {
  const ctx = useGameCtx();
  return (
    <div className="tg-page fade-in">
      <BalanceHeader />
      <WinsTicker />

      <div className="section-title">
        <h2>{strings.lobby.liveNow}</h2>
      </div>
      <CrashWidget />

      <div className="section-title">
        <h2>{strings.lobby.games}</h2>
        <span className="link" onClick={() => ctx.nav('games')}>
          All
        </span>
      </div>
      <div className="game-grid">
        {GAMES.map((g) => (
          <GameCard key={g.id} g={g} onClick={() => ctx.nav(g.id)} />
        ))}
      </div>

      <div className="section-title">
        <h2>{strings.lobby.leaderboard}</h2>
        <span className="link" onClick={() => ctx.nav('leaderboard')}>
          Weekly
        </span>
      </div>
      <Card>
        <div className="list" style={{ padding: '2px 14px' }}>
          {LEADERBOARD.slice(0, 4).map((r) => (
            <div className="li tx-row" key={r.rank} style={{ gap: 11 }}>
              <span
                className="mono"
                style={{
                  width: 18,
                  fontWeight: 800,
                  color: r.rank === 1 ? 'var(--gold-bright)' : 'var(--text-muted)',
                }}
              >
                {r.rank}
              </span>
              <Avatar name={r.n} size={30} />
              <div className="tx-main">
                <div className="t1">{r.n}</div>
                <div className="t2 mono">Wagered {fmt.usdt(r.wagered, 0)}</div>
              </div>
              <span className="tx-amt in">+{fmt.usdt(r.profit, 0)}</span>
            </div>
          ))}
        </div>
      </Card>

      <p
        className="muted"
        style={{ fontSize: 11, textAlign: 'center', marginTop: 24, lineHeight: 1.5 }}
      >
        {strings.lobby.footer}
      </p>
    </div>
  );
}

export function GamesTab() {
  const ctx = useGameCtx();
  return (
    <div className="tg-page fade-in">
      <ScreenHeader
        title="Games"
        sub="7 originals · all provably fair"
        right={<FairBadge small onClick={() => ctx.nav('fairness')} />}
      />
      <div className="game-grid">
        {GAMES.map((g) => (
          <GameCard key={g.id} g={g} onClick={() => ctx.nav(g.id)} />
        ))}
      </div>
    </div>
  );
}
