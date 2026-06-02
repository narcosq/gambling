/* ============================================================
   AURUM — Coinflip betCoinflip wiring (mock mode).
   Proves the offline client settles coinflip via the REAL fairness
   module (no faked face) and reconciles the balance to
   start - bet + payout, with payout derived from the honest multiplier.
   The Coinflip screen consumes exactly these fields (res.result.landed,
   res.payout, res.balance, res.fairness), so this locks the contract.
   ============================================================ */
import { describe, it, expect, beforeEach } from 'vitest';
import { mockClient, setMockBalance, getMockBalance } from '../mockClient';
import { playCoinflip, type CoinflipResult } from '@/lib/fairness';

/** The stable demo seeds baked into the mock client. */
const MOCK_SERVER_SEED = '1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a';
const MOCK_CLIENT_SEED = 'aurum-7f3c9';

describe('coinflip wiring (mock mode)', () => {
  beforeEach(() => setMockBalance(1000));

  it('resolves the landed face via the real fairness module', async () => {
    const res = await mockClient.betCoinflip({ amount: '25', side: 'heads' });
    const result = res.result as CoinflipResult;

    // Recompute the same round from the disclosed fairness fields.
    const expected = playCoinflip(MOCK_SERVER_SEED, MOCK_CLIENT_SEED, res.fairness.nonce, {
      side: 'heads',
    });
    expect(result.landed).toBe(expected.result.landed);
    expect(result.side).toBe('heads');
    expect(result.byte).toBe(expected.result.byte);
    expect(res.fairness.seed_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(res.fairness.client_seed).toBe(MOCK_CLIENT_SEED);
  });

  it('reconciles the balance to start - bet + payout', async () => {
    const start = getMockBalance();
    const bet = 40;
    const res = await mockClient.betCoinflip({ amount: String(bet), side: 'tails' });
    const expected = playCoinflip(MOCK_SERVER_SEED, MOCK_CLIENT_SEED, res.fairness.nonce, {
      side: 'tails',
    });

    const expectedPayout = expected.won ? bet * Number(expected.result.multiplier) : 0;
    expect(Number(res.payout)).toBeCloseTo(expectedPayout, 6);

    const expectedBalance = start - bet + expectedPayout;
    expect(Number(res.balance)).toBeCloseTo(expectedBalance, 6);
    // The mutable mock balance matches what the response reported.
    expect(getMockBalance()).toBeCloseTo(expectedBalance, 6);
  });

  it('a win pays ~1.98x; a loss pays 0 (no near-miss fabrication)', async () => {
    // Find a winning round and a losing round by scanning honest nonces.
    let sawWin = false;
    let sawLoss = false;
    for (let i = 0; i < 12 && !(sawWin && sawLoss); i++) {
      const start = getMockBalance();
      const res = await mockClient.betCoinflip({ amount: '10', side: 'heads' });
      const result = res.result as CoinflipResult;
      const payout = Number(res.payout);
      if (result.landed === 'heads') {
        sawWin = true;
        expect(payout).toBeCloseTo(10 * 1.98, 6);
        expect(Number(res.balance)).toBeCloseTo(start - 10 + payout, 6);
      } else {
        sawLoss = true;
        expect(payout).toBe(0);
        expect(Number(res.balance)).toBeCloseTo(start - 10, 6);
      }
    }
    expect(sawWin).toBe(true);
    expect(sawLoss).toBe(true);
  });

  it('advances the nonce on each settled round (monotonic, fairness-anchored)', async () => {
    const a = await mockClient.betCoinflip({ amount: '5', side: 'heads' });
    const b = await mockClient.betCoinflip({ amount: '5', side: 'heads' });
    expect(b.fairness.nonce).toBe(a.fairness.nonce + 1);
  });
});
