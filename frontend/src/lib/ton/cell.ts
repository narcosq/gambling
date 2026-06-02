/* ============================================================
   AURUM — vendored, dependency-free minimal TON cell + BOC writer.

   A tiny self-contained pure-TS subset of the TON cell model, just
   large enough to BUILD a single jetton-transfer message body (with a
   forward text comment) and serialise it to a base64 BOC suitable for
   tonConnectUI.sendTransaction({ messages: [{ payload }] }).

   It does NOT parse cells, resolve get-methods, or talk to a node —
   only the write path needed to compose an outgoing message body.
   Written from scratch (MIT-spirit), no external code, no deps.

   References used: the TON "cell" + bag-of-cells (BoC) serialisation
   and the standard bit/ref descriptor layout. Limitations (documented):
     - At most 1023 bits and 4 refs per cell (the protocol max).
     - No exotic cells, no pruned branches, no level/hash data.
     - The BoC omits the optional index and CRC32C (has_idx=0,
       has_crc32c=0), both permitted by the format.
   ============================================================ */

export interface TonAddress {
  workchain: number;
  hash: Uint8Array; // 32 bytes
}

/** An immutable, serialisable TON cell. */
export class Cell {
  constructor(
    readonly bits: number[],
    readonly refs: Cell[],
  ) {}

  /** Pack the bit array into bytes with the standard "completion" padding. */
  packBits(): Uint8Array {
    const bits = this.bits.slice();
    if (bits.length % 8 !== 0) {
      bits.push(1);
      while (bits.length % 8 !== 0) bits.push(0);
    }
    const data = new Uint8Array(bits.length / 8);
    for (let i = 0; i < bits.length; i++) {
      if (bits[i]) data[i >> 3] |= 1 << (7 - (i & 7));
    }
    return data;
  }

  /** d2 = floor(bits/8) + ceil(bits/8) per the BoC spec. */
  d2(): number {
    const b = this.bits.length;
    return Math.floor(b / 8) + Math.ceil(b / 8);
  }
}

/** A mutable builder for one TON cell. */
export class CellBuilder {
  private bits: number[] = [];
  private refs: Cell[] = [];

  storeBit(b: 0 | 1 | boolean): this {
    this.bits.push(b ? 1 : 0);
    return this;
  }

  storeUint(value: bigint | number, bitLength: number): this {
    const v = BigInt(value);
    if (v < 0n) throw new Error('storeUint: negative value');
    if (v >= 1n << BigInt(bitLength)) throw new Error('storeUint: value overflows bit length');
    for (let i = bitLength - 1; i >= 0; i--) this.bits.push(Number((v >> BigInt(i)) & 1n));
    return this;
  }

  storeBytes(bytes: Uint8Array): this {
    for (const byte of bytes) {
      for (let i = 7; i >= 0; i--) this.bits.push((byte >> i) & 1);
    }
    return this;
  }

  /** Store a coins amount (VarUInteger 16: 4-bit byte-length prefix + bytes). */
  storeCoins(amount: bigint): this {
    if (amount < 0n) throw new Error('storeCoins: negative');
    if (amount === 0n) return this.storeUint(0, 4);
    const bytes = bigintToBytes(amount);
    this.storeUint(bytes.length, 4);
    return this.storeBytes(bytes);
  }

  /** Store a standard internal address (addr_std$10, no anycast). */
  storeAddress(addr: TonAddress): this {
    this.storeUint(0b10, 2); // addr_std
    this.storeBit(0); // anycast absent
    this.storeUint(addr.workchain & 0xff, 8); // int8 workchain
    if (addr.hash.length !== 32) throw new Error('storeAddress: hash must be 32 bytes');
    return this.storeBytes(addr.hash);
  }

  storeRef(cell: Cell): this {
    if (this.refs.length >= 4) throw new Error('storeRef: too many refs (max 4)');
    this.refs.push(cell);
    return this;
  }

  /** Store a UTF-8 comment inline (≤ 120 bytes keeps us inside one cell). */
  storeStringTail(text: string): this {
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > 120) throw new Error('storeStringTail: comment too long for inline cell');
    return this.storeBytes(bytes);
  }

  endCell(): Cell {
    if (this.bits.length > 1023) throw new Error('endCell: too many bits (max 1023)');
    return new Cell(this.bits.slice(), this.refs.slice());
  }
}

/** Serialise a root cell (and its ref tree) to a base64 BoC string. */
export function cellToBocBase64(root: Cell): string {
  // DFS flatten — parents precede children, so refs always point forward.
  const order: Cell[] = [];
  const index = new Map<Cell, number>();
  const visit = (cell: Cell): void => {
    if (index.has(cell)) return;
    index.set(cell, order.length);
    order.push(cell);
    for (const ref of cell.refs) visit(ref);
  };
  visit(root);

  const cellCount = order.length;
  const refSize = byteLenOf(Math.max(1, cellCount - 1)); // index width

  const cellsBytes: number[] = [];
  for (const cell of order) {
    cellsBytes.push(cell.refs.length & 0xff); // d1: refs, no exotic, level 0
    cellsBytes.push(cell.d2() & 0xff);
    for (const b of cell.packBits()) cellsBytes.push(b);
    for (const ref of cell.refs) {
      const refIndex = index.get(ref)!;
      for (const b of uintToBytes(refIndex, refSize)) cellsBytes.push(b);
    }
  }

  const offsetSize = byteLenOf(Math.max(1, cellsBytes.length));
  const header: number[] = [];
  header.push(0xb5, 0xee, 0x9c, 0x72); // BoC magic
  header.push(refSize & 0b111); // flags=0, has_idx=0, has_crc=0, ref_size
  header.push(offsetSize & 0xff);
  pushUint(header, cellCount, refSize);
  pushUint(header, 1, refSize); // 1 root
  pushUint(header, 0, refSize); // 0 absent
  pushUint(header, cellsBytes.length, offsetSize); // tot_cells_size
  pushUint(header, 0, refSize); // root index 0

  const all = new Uint8Array(header.length + cellsBytes.length);
  all.set(header, 0);
  all.set(cellsBytes, header.length);
  return bytesToBase64(all);
}

/* ---- helpers ------------------------------------------------------------- */
function byteLenOf(n: number): number {
  let len = 0;
  let v = n;
  do {
    len++;
    v = Math.floor(v / 256);
  } while (v > 0);
  return Math.max(1, len);
}

function uintToBytes(value: number, size: number): number[] {
  const out: number[] = [];
  for (let i = size - 1; i >= 0; i--) out.push((value >>> (i * 8)) & 0xff);
  return out;
}

function pushUint(arr: number[], value: number, size: number): void {
  for (const b of uintToBytes(value, size)) arr.push(b);
}

function bigintToBytes(value: bigint): Uint8Array {
  if (value === 0n) return new Uint8Array([0]);
  const out: number[] = [];
  let v = value;
  while (v > 0n) {
    out.unshift(Number(v & 0xffn));
    v >>= 8n;
  }
  return new Uint8Array(out);
}

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa !== 'undefined') {
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary);
  }
  // Pure-TS fallback (no Node Buffer dependency).
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += B64_ALPHABET[(triple >> 18) & 0x3f];
    out += B64_ALPHABET[(triple >> 12) & 0x3f];
    out += i + 1 < bytes.length ? B64_ALPHABET[(triple >> 6) & 0x3f] : '=';
    out += i + 2 < bytes.length ? B64_ALPHABET[triple & 0x3f] : '=';
  }
  return out;
}
