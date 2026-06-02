/* ============================================================
   AURUM — Provably-fair verify screen.

   Two layers, both anchored on the SHARED parity vectors so the
   verifier reproduces a known round exactly as a player would by hand:

   1) Logic parity: for every shared vector, the screen's verify math
      (recomputeOutcome + the recorded-multiplier match check) returns
      the expected multiplier and "matches: true".
   2) Rendered flow: rotate to reveal the (vector) server seed, type the
      vector client seed / nonce / game / params, press Verify, and read
      the recomputed multiplier + the "Verified" stamp out of the DOM.
   ============================================================ */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import vectors from '@/lib/fairnessVectors.json';
import { recomputeOutcome } from '@/lib/fairness';
import { Fairness } from '../Fairness';
import { useVerifyStore } from '@/store/verifyStore';
import { useAppStore } from '@/store/appStore';

const SERVER = vectors.server_seed_hex;
const CLIENT = vectors.client_seed;

/** Mirrors the screen's recorded-multiplier comparison exactly. */
function matchesRecord(recomputed: string, recorded: string): boolean {
  return Number(recomputed) === Number(recorded);
}

afterEach(() => {
  cleanup();
  useVerifyStore.getState().clear();
});

describe('Fairness verify logic — parity with shared vectors', () => {
  for (const entry of vectors.games) {
    it(`reproduces ${entry.game} @ nonce ${entry.nonce} (mult ${entry.expected.multiplier})`, () => {
      const outcome = recomputeOutcome({
        serverSeed: SERVER,
        clientSeed: CLIENT,
        nonce: entry.nonce,
        game: entry.game,
        params: entry.params as Record<string, unknown>,
      });
      expect(outcome).not.toBeNull();
      expect(outcome?.multiplier).toBe(entry.expected.multiplier);
      // The screen flags a round "Verified" when the recomputed multiplier
      // equals the server-recorded one.
      expect(matchesRecord(outcome!.multiplier, entry.expected.multiplier)).toBe(true);
    });
  }

  it('flags a mismatch when the recorded multiplier disagrees', () => {
    const entry = vectors.games.find((g) => g.game === 'dice' && g.nonce === 1)!;
    const outcome = recomputeOutcome({
      serverSeed: SERVER,
      clientSeed: CLIENT,
      nonce: entry.nonce,
      game: entry.game,
      params: entry.params as Record<string, unknown>,
    });
    expect(matchesRecord(outcome!.multiplier, '9.9999')).toBe(false);
  });
});

function renderFairness() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Fairness />
    </QueryClientProvider>,
  );
}

describe('Fairness verify screen — rendered flow', () => {
  beforeEach(() => {
    useVerifyStore.getState().clear();
    useAppStore.setState({ stack: [] });
  });

  it('rotates to reveal the server seed, then recomputes a known dice round', async () => {
    renderFairness();

    // The active committed seed hash loads from the mock fairnessSeed().
    await waitFor(() => expect(screen.getByText(/Active server seed/i)).toBeInTheDocument());

    // Rotate reveals the demo server seed (which equals the shared vector seed).
    fireEvent.click(screen.getByText(/Rotate & reveal seed/i));
    const serverInput = (await screen.findByLabelText(
      'server seed to verify',
    )) as HTMLInputElement;
    await waitFor(() => expect(serverInput.value).toBe(SERVER));

    // Type the vector's client seed / nonce / game / params (dice nonce 1).
    fireEvent.change(screen.getByLabelText('client seed to verify'), {
      target: { value: CLIENT },
    });
    fireEvent.change(screen.getByLabelText('nonce to verify'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('game to verify'), { target: { value: 'dice' } });
    fireEvent.change(screen.getByLabelText('game params json'), {
      target: { value: JSON.stringify({ target: 75, direction: 'under' }) },
    });

    fireEvent.click(screen.getByText('Verify outcome'));

    // The recomputed multiplier matches the shared vector for dice@1 (1.3200×).
    await waitFor(() => {
      const readout = screen.getByText('Multiplier').closest('.ro') as HTMLElement;
      expect(within(readout).getByText('1.3200×')).toBeInTheDocument();
    });
  });

  it('prefills the round under review from a handed-off coinflip and verifies it', async () => {
    // A game screen handed off a coinflip round (vector coinflip@0 → 1.9800×, win).
    const v = vectors.games.find((g) => g.game === 'coinflip' && g.nonce === 0)!;
    useVerifyStore.getState().setPending({
      game: 'coinflip',
      seedHash: vectors.server_seed_hash,
      clientSeed: CLIENT,
      nonce: v.nonce,
      params: v.params as Record<string, unknown>,
      outcomeLabel: 'heads · win',
      recordedMultiplier: v.expected.multiplier,
    });

    renderFairness();

    // The handoff banner shows the round under review and its recorded mult.
    expect(screen.getByText(/Round under review/i)).toBeInTheDocument();
    expect(screen.getByText(`${v.expected.multiplier}×`)).toBeInTheDocument();

    // Reveal the seed (rotation) and verify with the prefilled params.
    fireEvent.click(screen.getByText(/Rotate & reveal seed/i));
    const serverInput = (await screen.findByLabelText(
      'server seed to verify',
    )) as HTMLInputElement;
    await waitFor(() => expect(serverInput.value).toBe(SERVER));

    fireEvent.click(screen.getByText('Verify outcome'));

    // Recomputed multiplier matches the record → the "Verified" stamp appears.
    await waitFor(() => expect(screen.getByText('Verified')).toBeInTheDocument());
  });
});
