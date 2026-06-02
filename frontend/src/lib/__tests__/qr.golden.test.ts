/* ============================================================
   AURUM — vendored QR encoder, KNOWN-ANSWER (golden) tests.
   These lock the encoder to an exact matrix for a fixed input so any
   accidental change to bit placement / masking / ECC is caught. The
   golden values were captured from this implementation and hand-checked
   against the QR structural invariants (finders, timing, size).
   ============================================================ */
import { describe, it, expect } from 'vitest';
import { encodeQr, qrToSvg } from '../qr';

/** A short string fits a version-1 (21×21) symbol at EC level M. */
const KNOWN_TEXT = 'AURUM';
const KNOWN_SIZE = 21;
const KNOWN_DARK = 216;
const KNOWN_ROW0 = '111111101101101111111';
/** First 50 modules read row-major (the alignment/finder + format start). */
const KNOWN_BITS_HEAD = '11111110110110111111110000010001000100000110111010';

function flatBits(modules: boolean[][]): string {
  return modules.map((row) => row.map((b) => (b ? '1' : '0')).join('')).join('');
}

describe('QR encoder — known answer (golden)', () => {
  const m = encodeQr(KNOWN_TEXT, 'M');

  it('encodes "AURUM" to a 21×21 version-1 symbol', () => {
    expect(m.size).toBe(KNOWN_SIZE);
    expect(m.modules).toHaveLength(KNOWN_SIZE);
    for (const row of m.modules) expect(row).toHaveLength(KNOWN_SIZE);
  });

  it('reproduces the exact dark-module count', () => {
    const dark = m.modules.flat().filter(Boolean).length;
    expect(dark).toBe(KNOWN_DARK);
  });

  it('reproduces the exact top row (finder + timing seam)', () => {
    expect(m.modules[0].map((b) => (b ? '1' : '0')).join('')).toBe(KNOWN_ROW0);
  });

  it('reproduces the exact leading module bitstream', () => {
    expect(flatBits(m.modules).slice(0, 50)).toBe(KNOWN_BITS_HEAD);
  });

  it('is deterministic — re-encoding yields an identical matrix', () => {
    const again = encodeQr(KNOWN_TEXT, 'M');
    expect(flatBits(again.modules)).toBe(flatBits(m.modules));
  });

  it('renders that golden matrix to crisp SVG', () => {
    const svg = qrToSvg(m, 168);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('width="168"');
    expect(svg).toContain('fill="#ffffff"');
  });
});
