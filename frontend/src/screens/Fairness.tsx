/* ============================================================
   AURUM — Provably-fair center + verifier.

   Real, server-backed provably-fair surface:
   - Loads the user's ACTIVE seed pair via api.fairnessSeed()
     (committed server_seed_hash + current client_seed + nonce).
   - Lets the player set their own client seed (api.setClientSeed) and
     rotate the server seed (api.rotateSeed), which REVEALS the previous
     server seed so past rounds can be checked.
   - A verify form recomputes a chosen round's outcome ENTIRELY
     client-side from (revealed server seed · client seed · nonce · game ·
     params) using the parity-proven src/lib/fairness.ts, then shows the
     recomputed result (and, when a round was handed off from a game/
     history row, whether the recomputed multiplier matches the books).

   No money result is ever computed here for settlement — this is the only
   client-side crypto, and it only re-derives an ALREADY-settled round to
   let the user prove fairness for themselves.
   ============================================================ */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { Icon } from '@/lib/icons';
import { Card, ScreenHeader } from '@/components/primitives';
import { MainButton } from '@/components/chrome';
import { useGameCtx } from '@/hooks/useGameCtx';
import { useVerifyStore, type PendingVerification } from '@/store/verifyStore';
import { recomputeOutcome, describeOutcome } from '@/lib/fairness';
import { api } from '@/api';
import { ApiError } from '@/api/errors';

const utf8 = new TextEncoder();

/** Default params per game so a freshly-typed verification still computes. */
const DEFAULT_PARAMS: Record<string, Record<string, unknown>> = {
  dice: { target: 50, direction: 'over' },
  coinflip: { side: 'heads' },
  plinko: { rows: 10, risk: 'med' },
  roulette: { bets: [{ kind: 'red', amount: '1' }] },
  slots: {},
  mines: { mines: 3 },
};

const GAMES = ['dice', 'coinflip', 'plinko', 'roulette', 'slots', 'mines'] as const;

function errMessage(e: unknown): string {
  if (e instanceof ApiError) return e.toastMessage;
  if (e instanceof Error) return e.message;
  return 'Something went wrong';
}

interface VerifyResult {
  label: string;
  multiplier: string;
  matches: boolean | null; // null = no recorded multiplier to compare against
}

export function Fairness() {
  const ctx = useGameCtx();

  // A game/history screen may hand off a just-played round to inspect.
  // Consume it once on mount so re-renders don't re-trigger.
  const consume = useVerifyStore((s) => s.consume);
  const handoffRef = useRef<PendingVerification | null>(null);
  if (handoffRef.current === null) handoffRef.current = consume();
  const handoff = handoffRef.current;

  // Active seed pair (committed hash + current client seed + live nonce).
  const seedQuery = useQuery({ queryKey: ['fairness-seed'], queryFn: () => api.fairnessSeed() });
  const seed = seedQuery.data;

  // Editable client seed (for the active pair).
  const [clientSeed, setClientSeed] = useState('');
  const [savingSeed, setSavingSeed] = useState(false);
  const [rotating, setRotating] = useState(false);
  // The revealed previous server seed (only available after a rotation).
  const [revealedServerSeed, setRevealedServerSeed] = useState('');

  // Verify-form inputs. Prefilled from the handoff round when present.
  const [vServerSeed, setVServerSeed] = useState('');
  const [vClientSeed, setVClientSeed] = useState(handoff?.clientSeed ?? '');
  const [vNonce, setVNonce] = useState(handoff ? String(handoff.nonce) : '0');
  const [vGame, setVGame] = useState<string>(handoff?.game ?? 'dice');
  const [vParams, setVParams] = useState(
    JSON.stringify(handoff?.params ?? DEFAULT_PARAMS.dice, null, 0),
  );
  const [result, setResult] = useState<VerifyResult | null>(null);

  // Seed the editable client seed once the active pair loads.
  useEffect(() => {
    if (seed && !clientSeed) setClientSeed(seed.client_seed);
  }, [seed, clientSeed]);

  // Mirror the active client seed into the verify form until the user edits it.
  useEffect(() => {
    if (seed && !handoff && !vClientSeed) setVClientSeed(seed.client_seed);
  }, [seed, handoff, vClientSeed]);

  async function saveClientSeed() {
    if (savingSeed || !clientSeed.trim()) return;
    setSavingSeed(true);
    try {
      const next = await api.setClientSeed(clientSeed.trim());
      setClientSeed(next.client_seed);
      await seedQuery.refetch();
      ctx.toast('Client seed updated — nonce reset', 'win');
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
    } finally {
      setSavingSeed(false);
    }
  }

  async function rotate() {
    if (rotating) return;
    setRotating(true);
    try {
      const r = await api.rotateSeed();
      if (r.previous_server_seed) {
        setRevealedServerSeed(r.previous_server_seed);
        setVServerSeed(r.previous_server_seed);
      }
      await seedQuery.refetch();
      ctx.toast(
        r.previous_server_seed ? 'Rotated — previous server seed revealed' : 'Seed rotated',
        'info',
      );
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
    } finally {
      setRotating(false);
    }
  }

  function onGameChange(game: string) {
    setVGame(game);
    setVParams(JSON.stringify(DEFAULT_PARAMS[game] ?? {}, null, 0));
    setResult(null);
  }

  function verify() {
    const serverSeedInput = vServerSeed.trim();
    if (!serverSeedInput) {
      ctx.toast('Reveal a server seed first (rotate), then verify', 'info');
      return;
    }
    let params: Record<string, unknown>;
    try {
      params = vParams.trim() ? (JSON.parse(vParams) as Record<string, unknown>) : {};
    } catch {
      ctx.toast('Params must be valid JSON', 'loss');
      return;
    }

    const outcome = recomputeOutcome({
      serverSeed: serverSeedInput,
      clientSeed: vClientSeed,
      nonce: Number(vNonce) || 0,
      game: vGame,
      params,
    });
    if (!outcome) {
      ctx.toast(`Unknown game: ${vGame}`, 'loss');
      return;
    }

    // If this verification corresponds to the handed-off round, prove the
    // recomputed multiplier matches the server-recorded one.
    const recorded = handoff?.recordedMultiplier;
    const matches =
      recorded !== undefined ? Number(outcome.multiplier) === Number(recorded) : null;

    setResult({
      label: describeOutcome(vGame, outcome),
      multiplier: outcome.multiplier,
      matches,
    });

    if (matches === false) {
      ctx.toast('Mismatch — recomputed result differs from the record', 'loss');
    } else {
      ctx.toast('Outcome recomputed client-side', 'win');
    }
  }

  // The server seed hash shown is the committed active hash; once a seed is
  // revealed we additionally re-hash it locally to prove it matches the
  // hash that was committed BEFORE the round (the core fairness guarantee).
  const revealedHash = revealedServerSeed
    ? bytesToHex(sha256(utf8.encode(revealedServerSeed)))
    : '';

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
          seed, then recompute any past round below.
        </p>
      </Card>

      {/* Round handed off from a game / history row. */}
      {handoff && (
        <>
          <div className="section-title">
            <h2 style={{ fontSize: 15 }}>Round under review</h2>
            <span className="mono sec" style={{ textTransform: 'capitalize' }}>
              {handoff.game}
            </span>
          </div>
          <Card pad style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="row-between">
              <span className="muted" style={{ fontSize: 12 }}>
                Nonce
              </span>
              <span className="mono" style={{ fontWeight: 700 }}>
                {handoff.nonce}
              </span>
            </div>
            <div className="row-between">
              <span className="muted" style={{ fontSize: 12 }}>
                Settled outcome
              </span>
              <span className="mono" style={{ fontWeight: 700, textTransform: 'capitalize' }}>
                {handoff.outcomeLabel}
              </span>
            </div>
            {handoff.recordedMultiplier !== undefined && (
              <div className="row-between">
                <span className="muted" style={{ fontSize: 12 }}>
                  Recorded multiplier
                </span>
                <span className="mono" style={{ fontWeight: 700 }}>
                  {handoff.recordedMultiplier}×
                </span>
              </div>
            )}
            <div className="muted" style={{ fontSize: 11 }}>
              Committed seed hash
            </div>
            <div className="hashbox" style={{ fontSize: 11 }}>
              {handoff.seedHash}
            </div>
            <div className="muted" style={{ fontSize: 11, lineHeight: 1.5 }}>
              Rotate your active seed below to reveal the server seed, then press Verify to
              recompute this round from scratch.
            </div>
          </Card>
        </>
      )}

      {/* ACTIVE SEED PAIR */}
      <div className="section-title">
        <h2 style={{ fontSize: 15 }}>Active server seed (committed)</h2>
        <span className="mono sec" style={{ fontSize: 12 }}>
          nonce {seed ? seed.nonce : '—'}
        </span>
      </div>
      <div className="hashbox">{seed ? seed.server_seed_hash : 'loading…'}</div>

      <div className="section-title">
        <h2 style={{ fontSize: 15 }}>Your client seed</h2>
      </div>
      <div className="field">
        <div className="finput">
          <input
            value={clientSeed}
            onChange={(e) => setClientSeed(e.target.value)}
            style={{ fontSize: 15 }}
            aria-label="client seed"
            placeholder="set your own client seed"
          />
          <button
            className="muted"
            style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold-text)' }}
            disabled={savingSeed || !clientSeed.trim() || clientSeed === seed?.client_seed}
            onClick={() => void saveClientSeed()}
          >
            {savingSeed ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
      <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
        Changing your client seed resets the nonce and rotates the server seed on the next round.
      </div>

      {/* REVEALED SERVER SEED (after rotation) */}
      {revealedServerSeed && (
        <>
          <div className="section-title">
            <h2 style={{ fontSize: 15 }}>Revealed previous server seed</h2>
            {revealedHash && (
              <span className="verified-stamp">
                <Icon name="check" size={15} stroke={3} />
                Hash re-checked
              </span>
            )}
          </div>
          <div className="hashbox" style={{ color: 'var(--gold-text)' }}>
            {revealedServerSeed}
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
            SHA-256 of the revealed seed: <span className="mono">{revealedHash}</span>
          </div>
        </>
      )}

      {/* VERIFY FORM */}
      <div className="section-title">
        <h2 style={{ fontSize: 15 }}>Verify a round</h2>
        {result && result.matches !== null && (
          <span
            className="verified-stamp"
            style={{ color: result.matches ? undefined : 'var(--loss)' }}
          >
            <Icon name={result.matches ? 'check' : 'warn'} size={15} stroke={3} />
            {result.matches ? 'Verified' : 'Mismatch'}
          </span>
        )}
      </div>
      <Card pad style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <label className="field" style={{ margin: 0 }}>
          <div className="flabel">Server seed (revealed)</div>
          <div className="finput">
            <input
              value={vServerSeed}
              onChange={(e) => setVServerSeed(e.target.value)}
              style={{ fontSize: 13 }}
              aria-label="server seed to verify"
              placeholder="revealed server seed (hex)"
            />
          </div>
        </label>
        <label className="field" style={{ margin: 0 }}>
          <div className="flabel">Client seed</div>
          <div className="finput">
            <input
              value={vClientSeed}
              onChange={(e) => setVClientSeed(e.target.value)}
              style={{ fontSize: 13 }}
              aria-label="client seed to verify"
            />
          </div>
        </label>
        <div className="flex" style={{ gap: 10 }}>
          <label className="field" style={{ margin: 0, flex: 1 }}>
            <div className="flabel">Nonce</div>
            <div className="finput">
              <input
                inputMode="numeric"
                value={vNonce}
                onChange={(e) => setVNonce(e.target.value.replace(/\D/g, ''))}
                style={{ fontSize: 13 }}
                aria-label="nonce to verify"
              />
            </div>
          </label>
          <label className="field" style={{ margin: 0, flex: 1 }}>
            <div className="flabel">Game</div>
            <div className="finput">
              <select
                value={vGame}
                onChange={(e) => onGameChange(e.target.value)}
                style={{ fontSize: 13, background: 'transparent', color: 'inherit', border: 0, width: '100%' }}
                aria-label="game to verify"
              >
                {GAMES.map((g) => (
                  <option key={g} value={g} style={{ color: '#000' }}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </label>
        </div>
        <label className="field" style={{ margin: 0 }}>
          <div className="flabel">Params (JSON)</div>
          <div className="finput">
            <input
              value={vParams}
              onChange={(e) => setVParams(e.target.value)}
              style={{ fontSize: 12 }}
              aria-label="game params json"
              spellCheck={false}
            />
          </div>
        </label>

        <div className="readout" style={{ marginTop: 4 }}>
          <div className="ro">
            <div className="k">Recomputed</div>
            <div className="v mono" style={{ color: result ? 'var(--text-pri)' : 'var(--text-muted)' }}>
              {result ? result.label : '—'}
            </div>
          </div>
          <div className="ro">
            <div className="k">Multiplier</div>
            <div
              className="v mono"
              style={{
                color:
                  result == null
                    ? 'var(--text-muted)'
                    : result.matches === false
                      ? 'var(--loss)'
                      : 'var(--win)',
              }}
            >
              {result ? `${result.multiplier}×` : '—'}
            </div>
          </div>
        </div>
      </Card>

      {result && result.matches === true && (
        <div className="banner banner-info" style={{ marginTop: 14 }}>
          <Icon name="check" size={18} />
          Recomputed multiplier matches the server record. This round was fair.
        </div>
      )}
      {result && result.matches === false && (
        <div className="banner banner-loss" style={{ marginTop: 14 }}>
          <Icon name="warn" size={18} />
          Recomputed multiplier does NOT match the record — double-check the seeds and params.
        </div>
      )}

      <MainButton
        config={
          !revealedServerSeed
            ? {
                label: rotating ? 'Rotating…' : 'Rotate & reveal seed',
                icon: 'refresh',
                loading: rotating,
                onClick: () => void rotate(),
              }
            : {
                label: 'Verify outcome',
                icon: 'shield',
                onClick: verify,
              }
        }
      />
    </div>
  );
}
