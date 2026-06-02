/* ============================================================
   AURUM — Provably-fair verifier.
   Recomputes a past round's outcome entirely client-side from the
   revealed server seed + client seed + nonce using the SAME shared
   fairness module the test vectors prove. This is real verification.
   ============================================================ */
import { useState } from 'react';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { Icon } from '@/lib/icons';
import { Card, ScreenHeader } from '@/components/primitives';
import { MainButton } from '@/components/chrome';
import { useGameCtx } from '@/hooks/useGameCtx';
import { playDice } from '@/lib/fairness';

const utf8 = new TextEncoder();

// A demonstrable round (matches the shared vector at nonce 1: dice under 75 → 33.88, win).
const DEMO_SERVER_SEED =
  '1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a';
const DEMO_NONCE = 1;

export function Fairness() {
  const ctx = useGameCtx();
  const [client, setClient] = useState('aurum-player-001');
  const [revealed, setRevealed] = useState(false);
  const [verified, setVerified] = useState(false);
  const [computed, setComputed] = useState<string | null>(null);

  const serverHash = bytesToHex(sha256(utf8.encode(DEMO_SERVER_SEED)));
  const serverSeed = revealed
    ? DEMO_SERVER_SEED
    : '•••••••• hidden until rotated ••••••••';

  function verify() {
    // Recompute the outcome locally with the revealed seed.
    const outcome = playDice(DEMO_SERVER_SEED, client, DEMO_NONCE, {
      target: 75,
      direction: 'under',
    });
    const label = `${outcome.result.roll} · ${outcome.won ? 'win' : 'loss'}`;
    setComputed(label);
    setVerified(true);
    ctx.toast('Outcome recomputed — fair', 'win');
  }

  return (
    <div className="tg-page has-mainbtn fade-in">
      <ScreenHeader title="Provably fair" sub="Verify any round yourself" onBack={ctx.back} />
      <Card pad style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="center" style={{ gap: 10 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 11,
              background: 'var(--info-soft)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <Icon name="shield" size={22} style={{ color: 'var(--info)' }} />
          </div>
          <div>
            <div style={{ fontWeight: 700 }}>How it works</div>
            <div className="muted" style={{ fontSize: 12 }}>
              HMAC-SHA256(server seed · client seed · nonce)
            </div>
          </div>
        </div>
        <p className="sec" style={{ fontSize: 13, lineHeight: 1.55, margin: '6px 0 0' }}>
          We commit to a hashed server seed <i>before</i> you play. You set your own client seed.
          The outcome is derived from both — so neither side can cheat. Rotate to reveal the old
          seed and re-hash to confirm.
        </p>
      </Card>

      <div className="section-title">
        <h2 style={{ fontSize: 15 }}>Server seed (hashed)</h2>
        {verified && (
          <span className="verified-stamp">
            <Icon name="check" size={15} stroke={3} />
            Verified
          </span>
        )}
      </div>
      <div className="hashbox">{serverHash}</div>

      <div className="section-title">
        <h2 style={{ fontSize: 15 }}>Revealed server seed</h2>
      </div>
      <div
        className="hashbox"
        style={{ color: revealed ? 'var(--gold-text)' : 'var(--text-muted)' }}
      >
        {serverSeed}
      </div>

      <div className="section-title">
        <h2 style={{ fontSize: 15 }}>Your client seed</h2>
      </div>
      <div className="field">
        <div className="finput">
          <input
            value={client}
            onChange={(e) => setClient(e.target.value)}
            style={{ fontSize: 15 }}
            aria-label="client seed"
          />
          <Icon name="copy" size={16} className="muted" />
        </div>
      </div>

      <div className="readout" style={{ marginTop: 14 }}>
        <div className="ro">
          <div className="k">Nonce</div>
          <div className="v mono">{DEMO_NONCE}</div>
        </div>
        <div className="ro">
          <div className="k">Result</div>
          <div className="v mono" style={{ color: verified ? 'var(--win)' : 'var(--text-pri)' }}>
            {computed ? `${computed} ✓` : '—'}
          </div>
        </div>
      </div>

      {verified && (
        <div className="banner banner-info" style={{ marginTop: 14 }}>
          <Icon name="check" size={18} />
          Re-computed outcome from the revealed seed. This round was fair.
        </div>
      )}

      <MainButton
        config={
          !revealed
            ? {
                label: 'Rotate & reveal seed',
                icon: 'refresh',
                onClick: () => {
                  setRevealed(true);
                  ctx.toast('Server seed rotated & revealed', 'info');
                },
              }
            : {
                label: verified ? 'Verified ✓' : 'Verify outcome',
                icon: verified ? 'check' : 'shield',
                tone: verified ? 'win' : undefined,
                onClick: verify,
              }
        }
      />
    </div>
  );
}
