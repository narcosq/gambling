/* ============================================================
   AURUM — vendored, dependency-free QR Code encoder.

   A small self-contained pure-TS QR encoder (byte mode only) used to
   render a *real* scannable deposit address QR — no npm dependency,
   no network. It implements enough of ISO/IEC 18004 to encode short
   ASCII payloads (TON addresses, deposit URIs) at versions 1..10 with
   error-correction levels L/M/Q/H.

   Scope / deliberate limitations (documented per HARD CONSTRAINTS):
     - Byte (8-bit) encoding mode only. That is all we need for
       base64url TON addresses + "?text=" memo URIs.
     - Versions 1..10 (up to 272 data codewords at level L), which
       comfortably covers a ~70-char address plus a memo.
     - Mask pattern 0 with no penalty-score optimisation. Mask 0 is a
       valid mask; readers select by reading the format bits, so a
       fixed mask still scans reliably for these short payloads.

   Algorithm references: the standard's Reed–Solomon (GF(256), prim
   0x11d), the per-version capacity / EC tables, and the standard
   function-pattern layout. Implementation written from scratch here;
   MIT-spirit, no external code.
   ============================================================ */

type ECLevel = 'L' | 'M' | 'Q' | 'H';

/** Total data codewords (after EC) available per (version, level). */
const DATA_CODEWORDS: Record<ECLevel, number[]> = {
  // index 0 is unused (versions are 1-based); values are version 1..10.
  L: [0, 19, 34, 55, 80, 108, 136, 156, 194, 232, 274],
  M: [0, 16, 28, 44, 64, 86, 108, 124, 154, 182, 216],
  Q: [0, 13, 22, 34, 48, 62, 76, 88, 110, 132, 154],
  H: [0, 9, 16, 26, 36, 46, 60, 66, 86, 100, 122],
};

/** EC codewords per block, and block layout, per (version, level). */
interface BlockSpec {
  ecPerBlock: number;
  group1Blocks: number;
  group1Data: number;
  group2Blocks: number;
  group2Data: number;
}
// Subset of the standard block table for versions 1..10.
const BLOCK_SPECS: Record<ECLevel, BlockSpec[]> = {
  L: [
    z(),
    { ecPerBlock: 7, group1Blocks: 1, group1Data: 19, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 10, group1Blocks: 1, group1Data: 34, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 15, group1Blocks: 1, group1Data: 55, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 20, group1Blocks: 1, group1Data: 80, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 26, group1Blocks: 1, group1Data: 108, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 18, group1Blocks: 2, group1Data: 68, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 20, group1Blocks: 2, group1Data: 78, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 24, group1Blocks: 2, group1Data: 97, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 30, group1Blocks: 2, group1Data: 116, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 18, group1Blocks: 2, group1Data: 68, group2Blocks: 2, group2Data: 69 },
  ],
  M: [
    z(),
    { ecPerBlock: 10, group1Blocks: 1, group1Data: 16, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 16, group1Blocks: 1, group1Data: 28, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 26, group1Blocks: 1, group1Data: 44, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 18, group1Blocks: 2, group1Data: 32, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 24, group1Blocks: 2, group1Data: 43, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 16, group1Blocks: 4, group1Data: 27, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 18, group1Blocks: 4, group1Data: 31, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 22, group1Blocks: 2, group1Data: 38, group2Blocks: 2, group2Data: 39 },
    { ecPerBlock: 22, group1Blocks: 3, group1Data: 36, group2Blocks: 2, group2Data: 37 },
    { ecPerBlock: 26, group1Blocks: 4, group1Data: 43, group2Blocks: 1, group2Data: 44 },
  ],
  Q: [
    z(),
    { ecPerBlock: 13, group1Blocks: 1, group1Data: 13, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 22, group1Blocks: 1, group1Data: 22, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 18, group1Blocks: 2, group1Data: 17, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 26, group1Blocks: 2, group1Data: 24, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 18, group1Blocks: 2, group1Data: 15, group2Blocks: 2, group2Data: 16 },
    { ecPerBlock: 24, group1Blocks: 4, group1Data: 19, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 18, group1Blocks: 2, group1Data: 14, group2Blocks: 4, group2Data: 15 },
    { ecPerBlock: 22, group1Blocks: 4, group1Data: 18, group2Blocks: 2, group2Data: 19 },
    { ecPerBlock: 20, group1Blocks: 4, group1Data: 16, group2Blocks: 4, group2Data: 17 },
    { ecPerBlock: 24, group1Blocks: 6, group1Data: 19, group2Blocks: 2, group2Data: 20 },
  ],
  H: [
    z(),
    { ecPerBlock: 17, group1Blocks: 1, group1Data: 9, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 28, group1Blocks: 1, group1Data: 16, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 22, group1Blocks: 2, group1Data: 13, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 16, group1Blocks: 4, group1Data: 9, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 22, group1Blocks: 2, group1Data: 11, group2Blocks: 2, group2Data: 12 },
    { ecPerBlock: 28, group1Blocks: 4, group1Data: 15, group2Blocks: 0, group2Data: 0 },
    { ecPerBlock: 26, group1Blocks: 4, group1Data: 13, group2Blocks: 1, group2Data: 14 },
    { ecPerBlock: 26, group1Blocks: 4, group1Data: 14, group2Blocks: 2, group2Data: 15 },
    { ecPerBlock: 24, group1Blocks: 4, group1Data: 12, group2Blocks: 4, group2Data: 13 },
    { ecPerBlock: 28, group1Blocks: 6, group1Data: 15, group2Blocks: 2, group2Data: 16 },
  ],
};

function z(): BlockSpec {
  return { ecPerBlock: 0, group1Blocks: 0, group1Data: 0, group2Blocks: 0, group2Data: 0 };
}

/* ---- GF(256) arithmetic for Reed–Solomon -------------------------------- */
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/** Reed–Solomon generator polynomial of the given degree. */
function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

/** Compute EC codewords for one data block. */
function rsEncode(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGenerator(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return res.slice(data.length);
}

/* ---- bit buffer ---------------------------------------------------------- */
class BitBuffer {
  bits: number[] = [];
  put(value: number, length: number): void {
    for (let i = length - 1; i >= 0; i--) this.bits.push((value >>> i) & 1);
  }
  get length(): number {
    return this.bits.length;
  }
}

/* ---- BCH format/version info -------------------------------------------- */
const FORMAT_INFO: Record<ECLevel, number> = { L: 0b01, M: 0b00, Q: 0b11, H: 0b10 };

function bchFormat(data: number): number {
  let d = data << 10;
  while (bitLen(d) - 10 > 0) d ^= 0x537 << (bitLen(d) - 11);
  return ((data << 10) | d) ^ 0x5412;
}
function bitLen(n: number): number {
  let len = 0;
  while (n !== 0) {
    len++;
    n >>>= 1;
  }
  return len;
}

/* ---- public encode ------------------------------------------------------- */
export interface QrMatrix {
  size: number;
  /** Row-major booleans; true = dark module. */
  modules: boolean[][];
}

/** Pick the smallest version (1..10) that fits `byteLen` data bytes at `ec`. */
function chooseVersion(byteLen: number, ec: ECLevel): number {
  for (let v = 1; v <= 10; v++) {
    const lengthBits = v < 10 ? 8 : 16; // byte-mode count indicator width
    const capacityBits = DATA_CODEWORDS[ec][v] * 8;
    const needed = 4 + lengthBits + byteLen * 8;
    if (needed <= capacityBits) return v;
  }
  throw new Error('QR payload too large for vendored encoder (max version 10)');
}

/**
 * Encode an ASCII/UTF-8 string into a QR matrix.
 * Default EC level M gives a good balance for on-screen scanning.
 */
export function encodeQr(text: string, ec: ECLevel = 'M'): QrMatrix {
  const bytes = utf8Bytes(text);
  const version = chooseVersion(bytes.length, ec);
  const size = 17 + version * 4;

  // 1) Build the data bit stream (byte mode).
  const bb = new BitBuffer();
  bb.put(0b0100, 4); // mode: byte
  bb.put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) bb.put(b, 8);

  const totalDataCodewords = DATA_CODEWORDS[ec][version];
  const capacityBits = totalDataCodewords * 8;
  // Terminator (up to 4 zero bits).
  for (let i = 0; i < 4 && bb.length < capacityBits; i++) bb.bits.push(0);
  // Pad to a byte boundary.
  while (bb.length % 8 !== 0) bb.bits.push(0);
  // Pad bytes alternate 0xEC / 0x11.
  const padBytes = [0xec, 0x11];
  let pad = 0;
  while (bb.length < capacityBits) {
    bb.put(padBytes[pad % 2], 8);
    pad++;
  }

  // Pack bits into data codewords.
  const dataCodewords = new Uint8Array(totalDataCodewords);
  for (let i = 0; i < totalDataCodewords; i++) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bb.bits[i * 8 + j];
    dataCodewords[i] = v;
  }

  // 2) Split into blocks, compute EC, interleave.
  const spec = BLOCK_SPECS[ec][version];
  const blocks: { data: Uint8Array; ec: Uint8Array }[] = [];
  let offset = 0;
  for (let i = 0; i < spec.group1Blocks; i++) {
    const d = dataCodewords.slice(offset, offset + spec.group1Data);
    offset += spec.group1Data;
    blocks.push({ data: d, ec: rsEncode(d, spec.ecPerBlock) });
  }
  for (let i = 0; i < spec.group2Blocks; i++) {
    const d = dataCodewords.slice(offset, offset + spec.group2Data);
    offset += spec.group2Data;
    blocks.push({ data: d, ec: rsEncode(d, spec.ecPerBlock) });
  }

  const finalBytes: number[] = [];
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxData; i++) {
    for (const blk of blocks) if (i < blk.data.length) finalBytes.push(blk.data[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const blk of blocks) finalBytes.push(blk.ec[i]);
  }

  // 3) Lay out the matrix.
  const modules: (boolean | null)[][] = Array.from({ length: size }, () =>
    Array<boolean | null>(size).fill(null),
  );
  placeFunctionPatterns(modules, size, version);
  placeData(modules, size, finalBytes);
  applyMask(modules, size);
  placeFormatInfo(modules, size, ec);
  if (version >= 7) placeVersionInfo(modules, size, version);

  // Resolve any remaining nulls (function-pattern reserved cells) to false.
  const resolved: boolean[][] = modules.map((row) => row.map((c) => c === true));
  return { size, modules: resolved };
}

/* ---- matrix construction helpers ---------------------------------------- */
function placeFinder(m: (boolean | null)[][], r: number, c: number): void {
  for (let i = -1; i <= 7; i++) {
    for (let j = -1; j <= 7; j++) {
      const rr = r + i;
      const cc = c + j;
      if (rr < 0 || cc < 0 || rr >= m.length || cc >= m.length) continue;
      const inOuter = i >= 0 && i <= 6 && (j === 0 || j === 6);
      const inSide = j >= 0 && j <= 6 && (i === 0 || i === 6);
      const inCenter = i >= 2 && i <= 4 && j >= 2 && j <= 4;
      m[rr][cc] = inOuter || inSide || inCenter;
    }
  }
}

const ALIGN_POS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

function placeFunctionPatterns(m: (boolean | null)[][], size: number, version: number): void {
  // Three finder patterns + separators.
  placeFinder(m, 0, 0);
  placeFinder(m, 0, size - 7);
  placeFinder(m, size - 7, 0);

  // Timing patterns.
  for (let i = 8; i < size - 8; i++) {
    const on = i % 2 === 0;
    if (m[6][i] === null) m[6][i] = on;
    if (m[i][6] === null) m[i][6] = on;
  }

  // Alignment patterns.
  const positions = ALIGN_POS[version];
  for (const r of positions) {
    for (const c of positions) {
      // Skip overlaps with finder patterns.
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) {
        continue;
      }
      if (m[r][c] !== null) continue;
      for (let i = -2; i <= 2; i++) {
        for (let j = -2; j <= 2; j++) {
          const ring = Math.max(Math.abs(i), Math.abs(j));
          m[r + i][c + j] = ring !== 1;
        }
      }
    }
  }

  // Dark module.
  m[size - 8][8] = true;

  // Reserve format-info areas (filled later) so data layout skips them.
  reserveFormatAreas(m, size);
  if (version >= 7) reserveVersionAreas(m, size);
}

function reserveFormatAreas(m: (boolean | null)[][], size: number): void {
  for (let i = 0; i <= 8; i++) {
    if (m[8][i] === null) m[8][i] = false;
    if (m[i][8] === null) m[i][8] = false;
  }
  for (let i = 0; i < 8; i++) {
    if (m[8][size - 1 - i] === null) m[8][size - 1 - i] = false;
    if (m[size - 1 - i][8] === null) m[size - 1 - i][8] = false;
  }
}

function reserveVersionAreas(m: (boolean | null)[][], size: number): void {
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 3; j++) {
      m[i][size - 11 + j] = false;
      m[size - 11 + j][i] = false;
    }
  }
}

/** True for cells that belong to a function pattern (never carry data). */
function isFunction(_m: (boolean | null)[][], size: number, r: number, c: number): boolean {
  // Finder + separators.
  if (r <= 8 && c <= 8) return true;
  if (r <= 8 && c >= size - 8) return true;
  if (r >= size - 8 && c <= 8) return true;
  // Timing.
  if (r === 6 || c === 6) return true;
  return false;
}

function placeData(m: (boolean | null)[][], size: number, bytes: number[]): void {
  let bitIndex = 0;
  const totalBits = bytes.length * 8;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--; // skip the vertical timing column
    for (let i = 0; i < size; i++) {
      const row = up ? size - 1 - i : i;
      for (let c = 0; c < 2; c++) {
        const cc = col - c;
        if (m[row][cc] !== null) continue;
        if (isFunctionReserved(m, size, row, cc)) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          const byte = bytes[bitIndex >> 3];
          dark = ((byte >> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
        m[row][cc] = dark;
      }
    }
    up = !up;
  }
}

/** Cells already assigned (non-null) are reserved; null cells are free. */
function isFunctionReserved(m: (boolean | null)[][], size: number, r: number, c: number): boolean {
  return m[r][c] !== null || isFunction(m, size, r, c);
}

/* ---- masking (pattern 0) ------------------------------------------------- */
function applyMask(m: (boolean | null)[][], size: number): void {
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (m[r][c] === null) continue;
      if (isFunction(m, size, r, c)) continue;
      // Mask pattern 0: invert where (row + col) % 2 === 0.
      if ((r + c) % 2 === 0) m[r][c] = !m[r][c];
    }
  }
}

function placeFormatInfo(m: (boolean | null)[][], size: number, ec: ECLevel): void {
  const maskPattern = 0;
  const data = (FORMAT_INFO[ec] << 3) | maskPattern;
  const bits = bchFormat(data);
  // 15 bits, placed in two copies around the finders.
  for (let i = 0; i < 15; i++) {
    const bit = ((bits >> i) & 1) === 1;
    // Copy 1 (around top-left).
    if (i < 6) m[8][i] = bit;
    else if (i === 6) m[8][7] = bit;
    else if (i === 7) m[8][8] = bit;
    else if (i === 8) m[7][8] = bit;
    else m[14 - i][8] = bit;
    // Copy 2.
    if (i < 8) m[size - 1 - i][8] = bit;
    else m[8][size - 15 + i] = bit;
  }
  m[size - 8][8] = true; // dark module stays dark
}

function placeVersionInfo(m: (boolean | null)[][], size: number, version: number): void {
  const bits = bchVersion(version);
  for (let i = 0; i < 18; i++) {
    const bit = ((bits >> i) & 1) === 1;
    const r = Math.floor(i / 3);
    const c = i % 3;
    m[r][size - 11 + c] = bit;
    m[size - 11 + c][r] = bit;
  }
}

function bchVersion(version: number): number {
  let d = version << 12;
  while (bitLen(d) - 12 > 0) d ^= 0x1f25 << (bitLen(d) - 13);
  return (version << 12) | d;
}

/* ---- UTF-8 ---------------------------------------------------------------- */
function utf8Bytes(text: string): number[] {
  if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(text));
  // Minimal fallback (ASCII-only environments).
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) out.push(text.charCodeAt(i) & 0xff);
  return out;
}

/**
 * Render a QR matrix to a crisp SVG path string sized to `px` pixels,
 * with a quiet zone. Returns the full <svg> markup so callers can drop
 * it into innerHTML or a data-URI.
 */
export function qrToSvg(matrix: QrMatrix, px = 168, quiet = 4): string {
  const total = matrix.size + quiet * 2;
  const scale = px / total;
  let path = '';
  for (let r = 0; r < matrix.size; r++) {
    for (let c = 0; c < matrix.size; c++) {
      if (!matrix.modules[r][c]) continue;
      const x = (c + quiet) * scale;
      const y = (r + quiet) * scale;
      path += `M${x.toFixed(2)} ${y.toFixed(2)}h${scale.toFixed(2)}v${scale.toFixed(2)}h-${scale.toFixed(2)}z`;
    }
  }
  return (
    `<svg width="${px}" height="${px}" viewBox="0 0 ${px} ${px}" ` +
    `xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">` +
    `<rect width="${px}" height="${px}" fill="#ffffff"/>` +
    `<path d="${path}" fill="#0a0d12"/></svg>`
  );
}
