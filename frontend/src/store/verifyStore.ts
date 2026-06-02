/* ============================================================
   AURUM — pending verification handoff.

   When a game screen offers a "Verify" link it stashes the just-played
   round's fairness data here, then navigates to the Fairness screen.
   The Fairness verifier reads (and clears) it to pre-fill the round
   under inspection. Purely additive: if nothing is pending the verifier
   falls back to its self-contained demo round.
   ============================================================ */
import { create } from 'zustand';

/** A round handed off to the Fairness verifier for inspection. */
export interface PendingVerification {
  /** Game identifier matching the fairness module / verify() router. */
  game: string;
  /** Committed server-seed hash (the round's seed is revealed on rotation). */
  seedHash: string;
  /** Player client seed in effect for the round, if echoed by the server. */
  clientSeed?: string;
  nonce: number;
  /** Game-specific input params needed to recompute the outcome. */
  params: Record<string, unknown>;
  /** Human-readable settled outcome for display (e.g. "tails · win"). */
  outcomeLabel: string;
  /** The server-recorded multiplier for this round, when known. Lets the
      verifier prove the locally-recomputed multiplier matches the books. */
  recordedMultiplier?: string;
}

interface VerifyState {
  pending: PendingVerification | null;
  setPending: (p: PendingVerification) => void;
  consume: () => PendingVerification | null;
  clear: () => void;
}

export const useVerifyStore = create<VerifyState>((set, get) => ({
  pending: null,
  setPending: (pending) => set({ pending }),
  consume: () => {
    const { pending } = get();
    if (pending) set({ pending: null });
    return pending;
  },
  clear: () => set({ pending: null }),
}));
