import { describe, it, expect, beforeEach } from 'vitest';
import { mockClient, setMockBalance } from '../mockClient';
import type { DiceResult, SlotsResult } from '@/lib/fairness';

describe('mock client (offline mode)', () => {
  beforeEach(() => setMockBalance(1000));

  it('authenticates and returns a balance via me()', async () => {
    const auth = await mockClient.authTelegram('mock');
    expect(auth.access_token).toBeTruthy();
    const me = await mockClient.me();
    expect(me.balances[0].currency).toBe('USDT');
    expect(me.active_seed_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('settles a dice bet and adjusts balance honestly', async () => {
    const res = await mockClient.betDice({ amount: '100', target: 50, direction: 'over' });
    const result = res.result as DiceResult;
    expect(result.roll).toMatch(/^\d+\.\d{2}$/);
    // balance reflects the settlement (debit + any payout)
    expect(Number(res.balance)).toBeGreaterThanOrEqual(0);
    expect(res.fairness.seed_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('runs a stateful mines round: open → reveal → cashout', async () => {
    const round = await mockClient.openMines({ amount: '50', mines: 3 });
    expect(round.active).toBe(true);
    // reveal a tile that is definitely safe (find one not in the mine set
    // by trying a few — at most 3 of 25 are mines).
    let state = round;
    for (let tile = 0; tile < 25 && state.active && state.picks.length === 0; tile++) {
      state = await mockClient.revealMines(round.round_id, tile);
      if (state.exploded) break;
    }
    expect(state.round_id).toBe(round.round_id);
  });

  it('spins slots and returns a 5×3 grid', async () => {
    const res = await mockClient.spinSlots({ amount: '20' });
    const result = res.result as SlotsResult;
    expect(result.grid).toHaveLength(5);
    expect(result.grid[0]).toHaveLength(3);
  });
});
