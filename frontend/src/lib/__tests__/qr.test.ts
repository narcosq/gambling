import { describe, it, expect } from 'vitest';
import { encodeQr, qrToSvg } from '../qr';

/** A finder pattern is a 7x7 dark ring with a 3x3 dark core. */
function isFinder(modules: boolean[][], r: number, c: number): boolean {
  for (let i = 0; i < 7; i++) {
    for (let j = 0; j < 7; j++) {
      const ring = i === 0 || i === 6 || j === 0 || j === 6;
      const core = i >= 2 && i <= 4 && j >= 2 && j <= 4;
      const expected = ring || core;
      if (modules[r + i][c + j] !== expected) return false;
    }
  }
  return true;
}

describe('vendored QR encoder', () => {
  it('produces a square matrix sized to the chosen version', () => {
    const m = encodeQr('EQDrjaLahLkMB-hMCmkzOyBuHJ139ZUYmPHu6RRBKnbdLIYI', 'M');
    expect(m.size).toBe(m.modules.length);
    // (size - 17) must be divisible by 4 for a valid version.
    expect((m.size - 17) % 4).toBe(0);
    for (const row of m.modules) expect(row.length).toBe(m.size);
  });

  it('places the three finder patterns', () => {
    const m = encodeQr('AURUM-90241', 'M');
    expect(isFinder(m.modules, 0, 0)).toBe(true);
    expect(isFinder(m.modules, 0, m.size - 7)).toBe(true);
    expect(isFinder(m.modules, m.size - 7, 0)).toBe(true);
  });

  it('grows the version for larger payloads', () => {
    const small = encodeQr('hi', 'M');
    const large = encodeQr('x'.repeat(120), 'M');
    expect(large.size).toBeGreaterThan(small.size);
  });

  it('keeps the dark module set', () => {
    const m = encodeQr('AURUM-90241', 'M');
    expect(m.modules[m.size - 8][8]).toBe(true);
  });

  it('renders crisp SVG markup with a white background', () => {
    const svg = qrToSvg(encodeQr('AURUM-90241', 'M'), 160);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).toContain('width="160"');
  });

  it('throws for payloads beyond the supported version range', () => {
    expect(() => encodeQr('z'.repeat(400), 'H')).toThrow();
  });
});
