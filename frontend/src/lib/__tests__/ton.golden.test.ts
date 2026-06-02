/* ============================================================
   AURUM — vendored TON cell/BoC + jetton transfer, KNOWN-ANSWER tests.
   Locks the serialiser to exact base64 BoC bytes for fixed inputs so any
   change to cell packing, ref ordering, or the BoC header is caught. The
   golden strings were captured from this implementation; the magic prefix
   (b5ee9c72) and op-code (0x0f8a7ea5) are independently verifiable.
   ============================================================ */
import { describe, it, expect } from 'vitest';
import { CellBuilder, cellToBocBase64 } from '../ton/cell';
import {
  buildJettonTransferBody,
  jettonTransferPayloadBase64,
  parseTonAddress,
  JETTON_TRANSFER_OP,
} from '../ton/jetton';

const HOT_WALLET = 'EQDrjaLahLkMB-hMCmkzOyBuHJ139ZUYmPHu6RRBKnbdLIYI';

/** Golden BoC for a single cell holding the 32-bit op-code 0x0f8a7ea5. */
const GOLDEN_CELL_BOC = 'te6ccgEBAQEABgAACA+KfqU=';

/** Golden jetton transfer payload BoC for fixed params (amount 1234567,
    same hot wallet as destination + response, comment "AURUM-90241", an
    explicit queryId so the BoC is byte-stable). */
const GOLDEN_JETTON_PAYLOAD =
  'te6ccgEBAgEAaAABqA+KfqUBI0VniavN7zEtaHgB1xtFtQlyGA/QmBTSZnZA3Dk67+sqMTHj3dIoglTtulkAOuNotqEuQwH6EwKaTM7IG4cnXf1lRiY8e7pFEEqdt0sCAwEAHgAAAABBVVJVTS05MDI0MQ==';

function b64ToBytes(b64: string): Uint8Array {
  return Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
}

describe('TON cell/BoC — known answer (golden)', () => {
  it('serialises a fixed op-code cell to the exact golden BoC', () => {
    const cell = new CellBuilder().storeUint(0x0f8a7ea5, 32).endCell();
    const boc = cellToBocBase64(cell);
    expect(boc).toBe(GOLDEN_CELL_BOC);
    // Independent check: the generic BoC magic is b5ee9c72.
    const bytes = b64ToBytes(boc);
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0xb5, 0xee, 0x9c, 0x72]);
  });

  it('is deterministic for the same cell', () => {
    const a = cellToBocBase64(new CellBuilder().storeUint(0x0f8a7ea5, 32).endCell());
    const b = cellToBocBase64(new CellBuilder().storeUint(0x0f8a7ea5, 32).endCell());
    expect(a).toBe(b);
  });
});

describe('jetton transfer payload — known answer (golden)', () => {
  const params = {
    amount: 1234567n,
    destination: parseTonAddress(HOT_WALLET),
    responseDestination: parseTonAddress(HOT_WALLET),
    comment: 'AURUM-90241',
    queryId: 0x0123456789abcdefn,
    forwardTonAmount: 1n,
  };

  it('begins with the standard transfer op-code and stores the comment as a ref', () => {
    const body = buildJettonTransferBody(params);
    const opBits = body.bits.slice(0, 32).join('');
    expect(parseInt(opBits, 2)).toBe(JETTON_TRANSFER_OP);
    expect(body.refs.length).toBe(1);
  });

  it('serialises fixed params to the exact golden payload BoC', () => {
    const payload = jettonTransferPayloadBase64(params);
    expect(payload).toBe(GOLDEN_JETTON_PAYLOAD);
    const bytes = b64ToBytes(payload);
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0xb5, 0xee, 0x9c, 0x72]);
  });

  it('parses the hot-wallet address to a 32-byte hash', () => {
    const a = parseTonAddress(HOT_WALLET);
    expect(a.hash.length).toBe(32);
    expect(typeof a.workchain).toBe('number');
  });
});
