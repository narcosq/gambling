/* ============================================================
   AURUM — round history with a verify shortcut per row.
   ============================================================ */
import { useQuery } from '@tanstack/react-query';
import { fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { Card, Skeleton, ScreenHeader, EmptyState } from '@/components/primitives';
import { useGameCtx } from '@/hooks/useGameCtx';
import { api } from '@/api';

export function History() {
  const ctx = useGameCtx();
  const { data, isLoading } = useQuery({
    queryKey: ['history'],
    queryFn: () => api.history(),
  });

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
                onClick={() => ctx.nav('fairness')}
              >
                <div className="tx-ic">
                  <Icon name="dice" size={19} style={{ color: 'var(--gold-text)' }} />
                </div>
                <div className="tx-main">
                  <div className="t1">{h.game}</div>
                  <div className="t2 mono">
                    Bet {fmt.usdt(Number(h.bet))} · {h.multiplier}×
                  </div>
                </div>
                <span className={`tx-amt ${Number(h.payout) > 0 ? 'in' : 'out'}`}>
                  {Number(h.payout) > 0 ? '+' : ''}
                  {fmt.usdt(Number(h.payout))}
                </span>
              </button>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
