/* ============================================================
   AURUM — Leaderboard. Window (day/week/all) × metric (profit/wager).
   ============================================================ */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fmt } from '@/lib/format';
import { Card, Avatar, Seg, Skeleton, ScreenHeader, EmptyState } from '@/components/primitives';
import { useGameCtx } from '@/hooks/useGameCtx';
import { api } from '@/api';
import type { LeaderboardWindow, LeaderboardMetric } from '@/api/types';

export function Leaderboard() {
  const ctx = useGameCtx();
  const [window, setWindow] = useState<LeaderboardWindow>('week');
  const [metric, setMetric] = useState<LeaderboardMetric>('profit');

  const { data, isLoading } = useQuery({
    queryKey: ['leaderboard', window, metric],
    queryFn: () => api.leaderboard(window, metric),
  });

  return (
    <div className="tg-page fade-in">
      <ScreenHeader title="Leaderboard" sub="Top players" onBack={ctx.back} />

      <Seg
        options={[
          { v: 'day', label: 'Today' },
          { v: 'week', label: 'Week' },
          { v: 'all', label: 'All time' },
        ]}
        value={window}
        onChange={setWindow}
      />
      <div style={{ marginTop: 8 }}>
        <Seg
          options={[
            { v: 'profit', label: 'Profit' },
            { v: 'wager', label: 'Wagered' },
          ]}
          value={metric}
          onChange={setMetric}
        />
      </div>

      <Card style={{ marginTop: 14, padding: '2px 14px' }}>
        {isLoading ? (
          <div className="list" style={{ padding: '10px 0' }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="tx-row" style={{ gap: 11 }}>
                <Skeleton w={18} h={18} r={4} />
                <Skeleton w={30} h={30} r={99} />
                <div style={{ flex: 1 }}>
                  <Skeleton w={120} h={12} />
                  <Skeleton w={80} h={10} style={{ marginTop: 6 }} />
                </div>
                <Skeleton w={50} h={14} />
              </div>
            ))}
          </div>
        ) : !data || data.length === 0 ? (
          <EmptyState icon="trophy" title="No players yet" body="Be the first on the board." />
        ) : (
          <div className="list">
            {data.map((r) => (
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
                <Avatar name={r.username} size={30} />
                <div className="tx-main">
                  <div className="t1">{r.username}</div>
                  <div className="t2 mono">Wagered {fmt.usdt(Number(r.wagered), 0)}</div>
                </div>
                <span className="tx-amt in">
                  {metric === 'profit'
                    ? `+${fmt.usdt(Number(r.profit), 0)}`
                    : fmt.usdt(Number(r.wagered), 0)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
