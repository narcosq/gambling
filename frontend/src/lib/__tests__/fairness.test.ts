import { describe, it, expect } from 'vitest';
import vectors from '../fairnessVectors.json';
import {
  byteStreamHex,
  floats,
  bits,
  crashPoint,
  playDice,
  playCoinflip,
  playMines,
  playPlinko,
  playRoulette,
  playSlots,
  type DiceParams,
  type CoinflipParams,
  type MinesParams,
  type PlinkoParams,
  type PlinkoRisk,
  type RouletteBetInput,
} from '../fairness';

const SERVER = vectors.server_seed_hex;
const CLIENT = vectors.client_seed;

describe('provably-fair primitives (parity with shared vectors)', () => {
  it('reproduces the 16-byte stream at nonce 0', () => {
    expect(byteStreamHex(SERVER, CLIENT, 0, 16)).toBe(
      vectors.primitives.byte_stream_nonce0_16,
    );
  });

  it('reproduces the first 5 floats at nonce 0', () => {
    const got = floats(SERVER, CLIENT, 0, 5);
    const want = vectors.primitives.floats_nonce0_5;
    expect(got.length).toBe(want.length);
    got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 15));
  });

  it('reproduces the first 16 bits at nonce 0', () => {
    expect(bits(SERVER, CLIENT, 0, 16)).toEqual(vectors.primitives.bits_nonce0_16);
  });

  it('reproduces every crash point', () => {
    for (const [id, expected] of Object.entries(vectors.primitives.crash_points)) {
      expect(crashPoint(SERVER, id)).toBe(expected);
    }
  });
});

describe('provably-fair games (parity with shared vectors)', () => {
  for (const entry of vectors.games) {
    it(`${entry.game} @ nonce ${entry.nonce}`, () => {
      const { nonce } = entry;
      const expected = entry.expected;
      let outcome;
      switch (entry.game) {
        case 'dice':
          outcome = playDice(SERVER, CLIENT, nonce, entry.params as DiceParams);
          break;
        case 'coinflip':
          outcome = playCoinflip(SERVER, CLIENT, nonce, entry.params as CoinflipParams);
          break;
        case 'mines':
          outcome = playMines(SERVER, CLIENT, nonce, entry.params as MinesParams);
          break;
        case 'plinko':
          outcome = playPlinko(SERVER, CLIENT, nonce, {
            rows: (entry.params as { rows: number; risk: PlinkoRisk }).rows,
            risk: (entry.params as { rows: number; risk: PlinkoRisk }).risk,
          } as PlinkoParams);
          break;
        case 'roulette':
          outcome = playRoulette(SERVER, CLIENT, nonce, {
            bets: (entry.params as { bets: RouletteBetInput[] }).bets,
          });
          break;
        case 'slots':
          outcome = playSlots(SERVER, CLIENT, nonce);
          break;
        default:
          throw new Error(`unknown game ${entry.game}`);
      }

      expect(outcome.multiplier).toBe(expected.multiplier);
      expect(outcome.won).toBe(expected.won);
      expect(outcome.result).toEqual(expected.result);
    });
  }
});
