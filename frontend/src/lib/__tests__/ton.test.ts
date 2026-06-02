import { describe, it, expect } from 'vitest';
import { CellBuilder, cellToBocBase64 } from '../ton/cell';
import {
  buildJettonTransferBody,
  jettonTransferPayloadBase64,
  parseTonAddress,
  JETTON_TRANSFER_OP,
} from '../ton/jetton';

const HOT_WALLET = 'EQDrjaLahLkMB-hMCmkzOyBuHJ139ZUYmPHu6RRBKnbdLIYI';

describe('vendored TON cell / BoC writer', () => {
  it('serialises a single cell to a base64 BoC with the correct magic', () => {
    const cell = new CellBuilder().storeUint(0x0f8a7ea5, 32).endCell();
    const boc = cellToBocBase64(cell);
    const bytes = Uint8Array.from(atob(boc), (ch) => ch.charCodeAt(0));
    // BoC generic magic b5ee9c72.
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0xb5, 0xee, 0x9c, 0x72]);
  });

  it('packs bits with completion padding (d2 reflects bit length)', () => {
    // 4 bits -> non-byte-aligned -> ceil/floor differ.
    const cell = new CellBuilder().storeUint(0b1010, 4).endCell();
    expect(cell.d2()).toBe(0 + 1); // floor(4/8)=0, ceil(4/8)=1
    const packed = cell.packBits();
    expect(packed.length).toBe(1);
    // 1010 + completion bit '1' then zero pad => 1010 1000 = 0xA8.
    expect(packed[0]).toBe(0xa8);
  });

  it('rejects too many refs', () => {
    const b = new CellBuilder();
    const leaf = new CellBuilder().storeUint(0, 8).endCell();
    b.storeRef(leaf).storeRef(leaf).storeRef(leaf).storeRef(leaf);
    expect(() => b.storeRef(leaf)).toThrow();
  });
});

describe('parseTonAddress', () => {
  it('parses a user-friendly base64url address to a 32-byte hash', () => {
    const a = parseTonAddress(HOT_WALLET);
    expect(a.hash.length).toBe(32);
    expect(typeof a.workchain).toBe('number');
  });

  it('parses a raw wc:hex address', () => {
    const raw = '0:' + '00'.repeat(32);
    const a = parseTonAddress(raw);
    expect(a.workchain).toBe(0);
    expect(a.hash.length).toBe(32);
  });
});

describe('jetton transfer body (op 0x0f8a7ea5)', () => {
  it('begins with the transfer op-code', () => {
    const addr = parseTonAddress(HOT_WALLET);
    const body = buildJettonTransferBody({
      amount: 1_000_000n, // 1 USDT (6 decimals)
      destination: addr,
      responseDestination: addr,
      comment: 'AURUM-90241',
    });
    const opBits = body.bits.slice(0, 32).join('');
    expect(parseInt(opBits, 2)).toBe(JETTON_TRANSFER_OP);
    // forward_payload stored as a ref (comment cell).
    expect(body.refs.length).toBe(1);
  });

  it('produces a base64 BoC payload for TON Connect', () => {
    const addr = parseTonAddress(HOT_WALLET);
    const payload = jettonTransferPayloadBase64({
      amount: 5_000_000n,
      destination: addr,
      responseDestination: addr,
      comment: 'AURUM-90241',
    });
    expect(payload.length).toBeGreaterThan(0);
    const bytes = Uint8Array.from(atob(payload), (ch) => ch.charCodeAt(0));
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0xb5, 0xee, 0x9c, 0x72]);
  });
});
