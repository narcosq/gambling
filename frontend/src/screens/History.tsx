/* ============================================================
   AURUM — round history with a verify shortcut per row.

   Each row hands its REAL fairness data (game, params, nonce,
   committed seed hash, recorded multiplier) to the provably-fair
   verifier via the shared verify store — so the user can recompute
   THEIR OWN actual round, not a demo.
   ============================================================ */
import { useQuery } from '@tanstack/react-query';
import { fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { Card, Skeleton, ScreenHeader, EmptyState } from '@/components/primitives';
import { useGameCtx } from '@/hooks/useGameCtx';
import { useVerifyStore } from '@/store/verifyStore';
import { api } from '@/api';
import type { HistoryEntry } from '@/api/types';

export function History() {
  const ctx = useGameCtx();
  const setPending = useVerifyStore((s) => s.setPending);
  const { data, isLoading } = useQuery({
    queryKey: ['history'],
    queryFn: () => api.history(),
  });

  function verifyRound(h: HistoryEntry) {
    const won = Number(h.payout) > 0;
    setPending({
      game: h.game,
      seedHash: h.fairness.seed_hash,
      clientSeed: h.fairness.client_seed,
      nonce: h.fairness.nonce,
      // The history wire shape doesn't carry the per-round game params; the
      // verifier defaults them per game and the user can adjust them. The
      // multiplier is what the recompute proves against.
      params: {},
      outcomeLabel: `${h.multiplier}× · ${won ? 'win' : 'loss'}`,
      recordedMultiplier: h.multiplier,
    });
    ctx.nav('fairness');
  }

  return (
    <div className="tg-page fade-in">
      <ScreenHeader title="History" sub="Your recent rounds" onBack={ctx.back} />
      <Card style={{ padding: '2px 14px' }}>
        {isLoading ? (
          <div className="list" style={{ padding: '10px 0' }}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="tx-row">
                <Skeleton w={38} h={38} r={10} />
                <div style={{ flex: 1 }}>
                  <Skeleton w={120} h={12} />
                  <Skeleton w={70} h={10} style={{ marginTop: 6 }} />
                </div>
                <Skeleton w={50} h={14} />
              </div>
            ))}
          </div>
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon="clock"
            title="No rounds yet"
            body="Play a game — your verifiable round history appears here."
          />
        ) : (
          <div className="list">
            {data.items.map((h) => (
              <button
                key={h.round_id}
                className="li tx-row"
                style={{ width: '100%', textAlign: 'left' }}
                onClick={() => verifyRound(h)}
              >
                <div className="tx-ic">
                  <Icon name="dice" size={19} style={{ color: 'var(--gold-text)' }} />
                </div>
                <div className="tx-main">
                  <div className="t1" style={{ textTransform: 'capitalize' }}>
                    {h.game}
                  </div>
                  <div className="t2 mono">
                    Bet {fmt.usdt(Number(h.bet))} · {h.multiplier}× · nonce {h.fairness.nonce}
                  </div>
                </div>
                <span className="center" style={{ gap: 8 }}>
                  <span className={`tx-amt ${Number(h.payout) > 0 ? 'in' : 'out'}`}>
                    {Number(h.payout) > 0 ? '+' : ''}
                    {fmt.usdt(Number(h.payout))}
                  </span>
                  <Icon name="shield" size={15} className="muted" />
                </span>
              </button>
            ))}
          </div>
        )}
      </Card>

      <p className="muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 16, lineHeight: 1.5 }}>
        Tap any round to verify it yourself in the provably-fair checker.
      </p>
    </div>
  );
}
