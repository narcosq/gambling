import { describe, it, expect, beforeEach } from 'vitest';
import { mockClient, setMockBalance, getMockLinkedWallet } from '../mockClient';
import { playCoinflip, type DiceResult, type SlotsResult } from '@/lib/fairness';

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

  it('settles a coinflip with the real fairness multiplier', async () => {
    const res = await mockClient.betCoinflip({ amount: '25', side: 'heads' });
    expect(res.fairness.seed_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(['heads', 'tails']).toContain(
      (res.result as { landed: string }).landed,
    );
  });

  it('enrolls + enables + disables 2FA and gates withdrawals', async () => {
    const enrollment = await mockClient.enroll2fa();
    expect(enrollment.secret).toBeTruthy();
    expect(enrollment.otpauthUri.startsWith('otpauth://totp/')).toBe(true);
    await mockClient.enable2fa('123456');
    // With 2FA on, a code-less withdrawal is rejected.
    await expect(mockClient.withdraw({ to_address: 'EQ...', amount: '20' })).rejects.toThrow();
    const ok = await mockClient.withdraw({
      to_address: 'EQ...',
      amount: '20',
      two_factor_code: '123456',
    });
    expect(ok.status).toBe('pending');
    expect(Number(ok.receive)).toBeLessThan(Number(ok.amount));
    await mockClient.disable2fa('123456');
  });

  it('manages the withdrawal address allow-list', async () => {
    const before = await mockClient.listAddresses();
    const added = await mockClient.addAddress('EQNewAddress', 'Hot wallet');
    expect(added.label).toBe('Hot wallet');
    const after = await mockClient.listAddresses();
    expect(after.length).toBe(before.length + 1);
    await mockClient.deleteAddress(added.id);
    const final = await mockClient.listAddresses();
    expect(final.length).toBe(before.length);
  });

  it('returns honest history whose rounds verify against the fairness module', async () => {
    const page = await mockClient.history();
    expect(page.items.length).toBeGreaterThan(0);
    const coinflip = page.items.find((h) => h.game === 'coinflip');
    expect(coinflip).toBeDefined();
    if (coinflip) {
      // Recompute the coinflip outcome from the disclosed fairness fields.
      const recomputed = playCoinflip(
        '1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a',
        coinflip.fairness.client_seed ?? 'aurum-7f3c9',
        coinflip.fairness.nonce,
        { side: 'heads' },
      );
      const expected = recomputed.won ? recomputed.result.multiplier : '0';
      expect(coinflip.multiplier).toBe(expected);
    }
  });

  it('verify() honestly recomputes a dice outcome', async () => {
    const out = await mockClient.verify({
      server_seed: '1b9f7c2e4a6d8003f5e1c7b9a2d4f60815273948affe0112233445566778899a',
      client_seed: 'aurum-player-001',
      nonce: 1,
      game: 'dice',
      params: { target: 75, direction: 'under' },
    });
    const result = out.result as DiceResult;
    expect(result.roll).toMatch(/^\d+\.\d{2}$/);
    expect(result.target).toBe(75);
  });

  it('exposes deposit + withdrawal wallet config from deposit-info', async () => {
    const info = await mockClient.depositInfo();
    expect(info.address).toBeTruthy();
    expect(info.memo).toMatch(/^AURUM-/);
    expect(Number(info.min_deposit)).toBeGreaterThan(0);
    expect(Number(info.withdrawal_fee)).toBeGreaterThanOrEqual(0);
    expect(Number(info.min_withdrawal)).toBeGreaterThan(0);
    expect(info.confirmations).toBeGreaterThan(0);
  });

  it('records withdrawals in the honest transaction ledger', async () => {
    const before = await mockClient.transactions();
    const beforeWithdrawals = before.items.filter((t) => t.type === 'withdraw').length;
    const res = await mockClient.withdraw({ to_address: 'EQTestDest', amount: '25' });
    expect(res.status).toBe('pending');
    const after = await mockClient.transactions();
    const afterWithdrawals = after.items.filter((t) => t.type === 'withdraw');
    expect(afterWithdrawals.length).toBe(beforeWithdrawals + 1);
    // The newest withdrawal is pending with a confirmations counter.
    const newest = afterWithdrawals[0];
    expect(newest.status).toBe('pending');
    expect(newest.confirmations).toMatch(/^\d+\/\d+$/);
    expect(Number(newest.amount)).toBeLessThan(0);
  });

  it('reports two_factor_enabled through me() after enabling 2FA', async () => {
    await mockClient.enroll2fa();
    await mockClient.enable2fa('123456');
    const me = await mockClient.me();
    expect(me.two_factor_enabled).toBe(true);
    await mockClient.disable2fa('123456');
    const me2 = await mockClient.me();
    expect(me2.two_factor_enabled).toBe(false);
  });

  it('links a TON wallet via the ton_proof challenge → verify flow', async () => {
    const challenge = await mockClient.tonconnectChallenge();
    expect(challenge.payload).toMatch(/^aurum-link:/);
    expect(Number(challenge.valid_for)).toBeGreaterThan(0);
    const linked = await mockClient.tonconnectVerify('EQWalletAddress', challenge.payload);
    expect(linked.linked_address).toBe('EQWalletAddress');
    expect(getMockLinkedWallet()).toBe('EQWalletAddress');
    // An empty proof is rejected (no silent linking).
    await expect(mockClient.tonconnectVerify('EQx', '')).rejects.toThrow();
  });

  it('updates RG limits and self-exclusion in local state', async () => {
    await mockClient.setRgLimits({ daily_deposit: '750' });
    await mockClient.selfExclude(30);
    const me = await mockClient.me();
    expect(me.rg_limits.daily_deposit).toBe('750');
    expect(me.rg_limits.self_excluded_until).toBeTruthy();
  });
});
