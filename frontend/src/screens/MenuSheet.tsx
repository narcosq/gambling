/* ============================================================
   AURUM — menu bottom sheet (links + theme toggle + dev disconnect).
   ============================================================ */
import { Icon, type IconName } from '@/lib/icons';
import { Btn } from '@/components/primitives';
import { Sheet } from '@/components/Sheet';
import { useGameCtx } from '@/hooks/useGameCtx';
import { useAppStore } from '@/store/appStore';

export function MenuSheet({ onClose }: { onClose: () => void }) {
  const ctx = useGameCtx();
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const setOnline = useAppStore((s) => s.setOnline);

  function simulateDisconnect() {
    setOnline(false);
    setTimeout(() => {
      setOnline(true);
      ctx.toast('Reconnected — round resumed', 'win');
    }, 3200);
  }

  const items: Array<{ ic: IconName; t: string; go: () => void }> = [
    { ic: 'shield', t: 'Provably fair', go: () => { onClose(); ctx.nav('fairness'); } },
    { ic: 'clock', t: 'Round history', go: () => { onClose(); ctx.nav('history'); } },
    { ic: 'trophy', t: 'Leaderboard', go: () => { onClose(); ctx.nav('leaderboard'); } },
    { ic: 'gift', t: 'Refer & earn', go: () => { onClose(); ctx.nav('profile'); } },
    { ic: 'lock', t: 'Responsible gaming', go: () => { onClose(); ctx.nav('profile'); } },
    { ic: 'bolt', t: 'Simulate disconnect', go: () => { onClose(); simulateDisconnect(); } },
    { ic: 'info', t: 'Support & FAQ', go: onClose },
  ];

  return (
    <Sheet open onClose={onClose} title="Menu">
      <div className="list">
        {items.map((it) => (
          <button
            key={it.t}
            className="li tx-row"
            onClick={it.go}
            style={{ width: '100%', textAlign: 'left' }}
          >
            <div className="tx-ic">
              <Icon name={it.ic} size={20} style={{ color: 'var(--gold-text)' }} />
            </div>
            <div className="tx-main">
              <div className="t1">{it.t}</div>
            </div>
            <Icon name="chevR" size={18} className="muted" />
          </button>
        ))}
      </div>
      <div className="center" style={{ gap: 8, marginTop: 14 }}>
        <Btn
          variant="ghost"
          block
          onClick={() => {
            onClose();
            setTheme(theme === 'dark' ? 'light' : 'dark');
          }}
        >
          <Icon name="info" size={18} />
          {theme === 'dark' ? 'Light theme' : 'Dark theme'}
        </Btn>
      </div>
    </Sheet>
  );
}
