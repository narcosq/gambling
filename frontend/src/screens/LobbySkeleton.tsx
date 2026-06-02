/* ============================================================
   AURUM — first-load lobby skeleton.
   ============================================================ */
import { Skeleton } from '@/components/primitives';

export function LobbySkeleton() {
  return (
    <div className="tg-page">
      <div style={{ padding: '8px 2px' }}>
        <Skeleton w={90} h={11} />
        <Skeleton w={180} h={38} style={{ marginTop: 10 }} />
        <div className="flex" style={{ gap: 8, marginTop: 16 }}>
          <Skeleton h={44} r={14} />
          <Skeleton h={44} r={14} />
        </div>
      </div>
      <Skeleton h={120} r={18} style={{ marginTop: 20 }} />
      <div className="game-grid" style={{ marginTop: 20 }}>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} h={150} r={18} />
        ))}
      </div>
    </div>
  );
}
