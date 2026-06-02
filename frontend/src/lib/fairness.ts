/* ============================================================
   AURUM — provably-fair algorithm (TypeScript port).

   This module reproduces the backend's outcome math byte-for-byte.
   Parity is proven by src/lib/__tests__/fairness.test.ts against the
   shared vectors in src/lib/fairnessVectors.json.

   Core primitive:
     digest(server_seed_hex, client_seed, nonce, cursor)
       = HMAC_SHA256(key = utf8(server_seed_hex),
                     msg = utf8(`${client_seed}:${nonce}:${cursor}`))

   IMPORTANT: the HMAC key is the UTF-8 bytes of the *hex string*, NOT the
   decoded hex bytes. floats use big-endian uint32 / 2**32. bits are
   MSB-first within each byte.
   ============================================================ */
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';

const utf8 = new TextEncoder();

/** Raw HMAC-SHA256 digest (32 bytes) for one cursor block. */
export function digest(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
  cursor: number,
): Uint8Array {
  const key = utf8.encode(serverSeedHex);
  const msg = utf8.encode(`${clientSeed}:${nonce}:${cursor}`);
  return hmac(sha256, key, msg);
}

/** Concatenated digest blocks sliced to exactly `n` bytes. */
export function byteStream(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
  n: number,
): Uint8Array {
  const out = new Uint8Array(n);
  let cursor = 0;
  let offset = 0;
  while (offset < n) {
    const block = digest(serverSeedHex, clientSeed, nonce, cursor);
    const take = Math.min(block.length, n - offset);
    out.set(block.subarray(0, take), offset);
    offset += take;
    cursor += 1;
  }
  return out;
}

/** `count` floats in [0,1): uint32_be(stream[i*4..i*4+4]) / 2**32. */
export function floats(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
  count: number,
): number[] {
  const stream = byteStream(serverSeedHex, clientSeed, nonce, count * 4);
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    result.push(view.getUint32(i * 4, false) / 2 ** 32);
  }
  return result;
}

/** `count` bits, MSB-first within each byte of the stream. */
export function bits(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
  count: number,
): number[] {
  const nBytes = Math.ceil(count / 8);
  const stream = byteStream(serverSeedHex, clientSeed, nonce, nBytes);
  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    const byte = stream[i >> 3];
    const bit = (byte >> (7 - (i & 7))) & 1;
    result.push(bit);
  }
  return result;
}

export function byteStreamHex(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
  n: number,
): string {
  return bytesToHex(byteStream(serverSeedHex, clientSeed, nonce, n));
}

/* ============================================================
   String quantization helpers (must match backend formatting)
   ============================================================ */

/** Quantize to a fixed-decimal string (default 4 dp). Truncates toward zero
    to match the backend's Decimal quantization which floors positive values. */
export function quantize(value: number, dp = 4): string {
  // Use string-based flooring to avoid binary float drift at the boundary.
  const factor = 10 ** dp;
  const floored = Math.floor(value * factor + 1e-9) / factor;
  return floored.toFixed(dp);
}

/* ============================================================
   CRASH
   h = int(HMAC(server, 'crash:{id}')[:13 hex], 16)
   m = floor((100 * 2**52 - h) / (2**52 - h)) / 100  (2 dp string)
   ============================================================ */
const TWO_52 = 2n ** 52n;

export function crashPoint(serverSeedHex: string, roundId: number | string): string {
  const key = utf8.encode(serverSeedHex);
  const msg = utf8.encode(`crash:${roundId}`);
  const hex = bytesToHex(hmac(sha256, key, msg));
  const h = BigInt('0x' + hex.slice(0, 13));
  if (h >= TWO_52) {
    // Degenerate guard; backend caps via the same arithmetic domain.
    return '1.00';
  }
  const numerator = 100n * TWO_52 - h;
  const denominator = TWO_52 - h;
  const m = numerator / denominator; // integer floor division (×100)
  const whole = m / 100n;
  const frac = m % 100n;
  return `${whole.toString()}.${frac.toString().padStart(2, '0')}`;
}

/* ============================================================
   GAME OUTCOMES
   ============================================================ */

export interface DiceParams {
  target: number;
  direction: 'over' | 'under';
}
export interface DiceResult {
  roll: string;
  target: number;
  direction: 'over' | 'under';
  win_chance: string;
  multiplier: string;
}
export interface GameOutcome<R> {
  multiplier: string;
  won: boolean;
  result: R;
}

export function playDice(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
  params: DiceParams,
): GameOutcome<DiceResult> {
  const rollValue = floats(serverSeedHex, clientSeed, nonce, 1)[0] * 100;
  // Backend quantizes the roll to 2 dp with half-up rounding.
  const roll = (Math.round(rollValue * 100) / 100).toFixed(2);
  const rollNum = Number(roll);
  const winProb = params.direction === 'over' ? (100 - params.target) / 100 : params.target / 100;
  const multiplier = quantize(0.99 / winProb, 4);
  const won =
    params.direction === 'over' ? rollNum > params.target : rollNum < params.target;
  return {
    multiplier: won ? multiplier : '0',
    won,
    result: {
      roll,
      target: params.target,
      direction: params.direction,
      win_chance: (winProb * 100).toFixed(2),
      multiplier,
    },
  };
}

export interface CoinflipParams {
  side: 'heads' | 'tails';
}
export interface CoinflipResult {
  side: 'heads' | 'tails';
  landed: 'heads' | 'tails';
  byte: number;
  multiplier: string;
}

export function playCoinflip(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
  params: CoinflipParams,
): GameOutcome<CoinflipResult> {
  const byte = byteStream(serverSeedHex, clientSeed, nonce, 1)[0];
  const landed = byte % 2 === 0 ? 'heads' : 'tails';
  const won = landed === params.side;
  const multiplier = '1.9800';
  return {
    multiplier: won ? multiplier : '0',
    won,
    result: { side: params.side, landed, byte, multiplier },
  };
}

export interface MinesParams {
  mines: number;
}
export interface MinesResult {
  grid: number;
  mines: number;
  mine_positions: number[];
  first_pick_multiplier: string;
}

/** Multiplier after revealing `k` safe tiles with `mines` mines on a 25 grid. */
export function minesMultiplierAfter(k: number, mines: number): number {
  let m = 1;
  for (let i = 0; i < k; i++) {
    m *= (25 - i) / (25 - mines - i);
  }
  return m * 0.99;
}

export function playMines(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
  params: MinesParams,
): GameOutcome<MinesResult> {
  const f = floats(serverSeedHex, clientSeed, nonce, 24);
  // Fisher–Yates over [0..24], consuming 24 floats: i = 24..1.
  const arr = Array.from({ length: 25 }, (_, i) => i);
  let fi = 0;
  for (let i = 24; i >= 1; i--) {
    let j = Math.floor(f[fi] * (i + 1));
    if (j > i) j = i;
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
    fi += 1;
  }
  const minePositions = arr.slice(0, params.mines).sort((a, b) => a - b);
  return {
    multiplier: '0',
    won: false,
    result: {
      grid: 25,
      mines: params.mines,
      mine_positions: minePositions,
      first_pick_multiplier: quantize(minesMultiplierAfter(1, params.mines), 4),
    },
  };
}

export type PlinkoRisk = 'low' | 'med' | 'high';
export interface PlinkoParams {
  rows: number;
  risk: PlinkoRisk;
}
export interface PlinkoResult {
  rows: number;
  risk: PlinkoRisk;
  path: number[];
  bucket: number;
  multiplier: string;
}

export const PLINKO_TABLES: Record<number, Record<PlinkoRisk, number[]>> = {
  8: {
    low: [5.6, 2.1, 1.1, 1.0, 0.5, 1.0, 1.1, 2.1, 5.6],
    med: [13, 3, 1.3, 0.7, 0.4, 0.7, 1.3, 3, 13],
    high: [29, 4, 1.5, 0.3, 0.2, 0.3, 1.5, 4, 29],
  },
  10: {
    low: [8.9, 3, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 3, 8.9],
    med: [28, 7, 2.2, 1.1, 0.6, 0.4, 0.6, 1.1, 2.2, 7, 28],
    high: [85, 12, 3, 0.6, 0.3, 0.2, 0.3, 0.6, 3, 12, 85],
  },
  12: {
    low: [18, 5, 1.7, 1.2, 1.0, 0.9, 0.8, 0.9, 1.0, 1.2, 1.7, 5, 18],
    med: [44, 10, 3.2, 1.5, 1.0, 0.72, 0.55, 0.72, 1.0, 1.5, 3.2, 10, 44],
    high: [130, 18, 5.5, 2.0, 0.8, 0.4, 0.3, 0.4, 0.8, 2.0, 5.5, 18, 130],
  },
  16: {
    low: [16, 9, 2, 1.4, 1.4, 1.2, 1.1, 1.0, 0.5, 1.0, 1.1, 1.2, 1.4, 1.4, 2, 9, 16],
    med: [110, 41, 10, 5, 3, 1.5, 1.0, 0.5, 0.3, 0.5, 1.0, 1.5, 3, 5, 10, 41, 110],
    high: [1000, 130, 26, 9, 4, 2, 0.2, 0.2, 0.2, 0.2, 0.2, 2, 4, 9, 26, 130, 1000],
  },
};

/** Format a plinko table multiplier the way the backend serializes it
    (trailing-zero-trimmed decimal string, integers without a dot). */
export function formatPlinkoMultiplier(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(value);
}

export function playPlinko(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
  params: PlinkoParams,
): GameOutcome<PlinkoResult> {
  const b = bits(serverSeedHex, clientSeed, nonce, params.rows);
  const path = b.slice(0, params.rows);
  const bucket = path.reduce((a, x) => a + x, 0);
  const table = PLINKO_TABLES[params.rows][params.risk];
  const mult = table[bucket];
  const multiplier = formatPlinkoMultiplier(mult);
  return {
    multiplier,
    won: mult >= 1,
    result: { rows: params.rows, risk: params.risk, path, bucket, multiplier },
  };
}

export type RouletteBetKind =
  | 'straight'
  | 'red'
  | 'black'
  | 'even'
  | 'odd'
  | 'low'
  | 'high'
  | 'd1'
  | 'd2'
  | 'd3'
  | 'c1'
  | 'c2'
  | 'c3';

export interface RouletteBetInput {
  kind: RouletteBetKind;
  amount: string;
  number?: number;
}
export interface RouletteBetResult {
  kind: RouletteBetKind;
  number: number | null;
  amount: string;
  won: boolean;
}
export interface RouletteResult {
  pocket: number;
  color: 'red' | 'black' | 'green';
  bets: RouletteBetResult[];
  total_return_multiplier: string;
}

const ROULETTE_REDS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export function rouletteColor(pocket: number): 'red' | 'black' | 'green' {
  if (pocket === 0) return 'green';
  return ROULETTE_REDS.has(pocket) ? 'red' : 'black';
}

const ROULETTE_PAYOUTS: Record<RouletteBetKind, number> = {
  straight: 36,
  red: 2,
  black: 2,
  even: 2,
  odd: 2,
  low: 2,
  high: 2,
  d1: 3,
  d2: 3,
  d3: 3,
  c1: 3,
  c2: 3,
  c3: 3,
};

function rouletteWins(pocket: number, bet: RouletteBetInput): boolean {
  switch (bet.kind) {
    case 'straight':
      return bet.number === pocket;
    case 'red':
      return rouletteColor(pocket) === 'red';
    case 'black':
      return rouletteColor(pocket) === 'black';
    case 'even':
      return pocket !== 0 && pocket % 2 === 0;
    case 'odd':
      return pocket % 2 === 1;
    case 'low':
      return pocket >= 1 && pocket <= 18;
    case 'high':
      return pocket >= 19 && pocket <= 36;
    case 'd1':
      return pocket >= 1 && pocket <= 12;
    case 'd2':
      return pocket >= 13 && pocket <= 24;
    case 'd3':
      return pocket >= 25 && pocket <= 36;
    case 'c1':
      return pocket !== 0 && pocket % 3 === 1;
    case 'c2':
      return pocket !== 0 && pocket % 3 === 2;
    case 'c3':
      return pocket !== 0 && pocket % 3 === 0;
    default:
      return false;
  }
}

export function playRoulette(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
  params: { bets: RouletteBetInput[] },
): GameOutcome<RouletteResult> {
  const stream = byteStream(serverSeedHex, clientSeed, nonce, 4);
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const pocket = view.getUint32(0, false) % 37;

  let totalStake = 0;
  let totalReturn = 0;
  const bets: RouletteBetResult[] = params.bets.map((bet) => {
    const stake = Number(bet.amount);
    const won = rouletteWins(pocket, bet);
    totalStake += stake;
    if (won) totalReturn += stake * ROULETTE_PAYOUTS[bet.kind];
    return {
      kind: bet.kind,
      number: bet.number ?? null,
      amount: bet.amount,
      won,
    };
  });

  const ratio = totalStake > 0 ? totalReturn / totalStake : 0;
  const total = quantize(ratio, 4);
  const anyWon = bets.some((b) => b.won);
  return {
    multiplier: total,
    won: anyWon,
    result: {
      pocket,
      color: rouletteColor(pocket),
      bets,
      total_return_multiplier: total,
    },
  };
}

export type SlotSymbol = 'cherry' | 'lemon' | 'bell' | 'star' | 'gem' | 'seven';

export const SLOT_GLYPHS: Record<SlotSymbol, string> = {
  cherry: '🍒',
  lemon: '🍋',
  bell: '🔔',
  star: '⭐',
  gem: '💎',
  seven: '7️⃣',
};

// Strip of length 32: cherry×8, lemon×7, bell×6, star×5, gem×4, seven×2.
export const SLOT_STRIP: SlotSymbol[] = [
  ...Array<SlotSymbol>(8).fill('cherry'),
  ...Array<SlotSymbol>(7).fill('lemon'),
  ...Array<SlotSymbol>(6).fill('bell'),
  ...Array<SlotSymbol>(5).fill('star'),
  ...Array<SlotSymbol>(4).fill('gem'),
  ...Array<SlotSymbol>(2).fill('seven'),
];

// pay3, pay4, pay5 per symbol.
export const SLOT_PAYTABLE: Record<SlotSymbol, [number, number, number]> = {
  cherry: [8, 18, 35],
  lemon: [12, 30, 58],
  bell: [18, 46, 96],
  star: [38, 96, 235],
  gem: [76, 235, 560],
  seven: [190, 580, 1800],
};

// 20 paylines (row index per reel column).
export const SLOT_PAYLINES: number[][] = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [0, 0, 1, 0, 0],
  [2, 2, 1, 2, 2],
  [1, 2, 2, 2, 1],
  [1, 0, 0, 0, 1],
  [0, 1, 1, 1, 0],
  [2, 1, 1, 1, 2],
  [1, 1, 0, 1, 1],
  [1, 1, 2, 1, 1],
  [0, 1, 0, 1, 0],
  [2, 1, 2, 1, 2],
  [1, 0, 1, 0, 1],
  [1, 2, 1, 2, 1],
  [0, 0, 2, 0, 0],
  [2, 2, 0, 2, 2],
  [0, 2, 0, 2, 0],
];

export interface SlotsWinLine {
  line: number;
  symbol: SlotSymbol;
  count: number;
  pay: number;
}
export interface SlotsResult {
  grid: SlotSymbol[][];
  glyphs: string[][];
  win_lines: SlotsWinLine[];
  multiplier: string;
}

export function playSlots(
  serverSeedHex: string,
  clientSeed: string,
  nonce: number,
): GameOutcome<SlotsResult> {
  const stream = byteStream(serverSeedHex, clientSeed, nonce, 20);
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  // 5 reels: stop position on the strip, then a window of 3 consecutive symbols.
  const grid: SlotSymbol[][] = [];
  for (let r = 0; r < 5; r++) {
    const stop = view.getUint32(r * 4, false) % 32;
    const col: SlotSymbol[] = [];
    for (let row = 0; row < 3; row++) {
      col.push(SLOT_STRIP[(stop + row) % 32]);
    }
    grid.push(col);
  }

  const winLines: SlotsWinLine[] = [];
  let totalPay = 0;
  SLOT_PAYLINES.forEach((line, lineIdx) => {
    const firstSymbol = grid[0][line[0]];
    let run = 1;
    for (let reel = 1; reel < 5; reel++) {
      if (grid[reel][line[reel]] === firstSymbol) run += 1;
      else break;
    }
    if (run >= 3) {
      const pay = SLOT_PAYTABLE[firstSymbol][run - 3];
      totalPay += pay;
      winLines.push({ line: lineIdx, symbol: firstSymbol, count: run, pay });
    }
  });

  const multiplier = quantize(totalPay / 20, 4);
  const glyphs = grid.map((col) => col.map((s) => SLOT_GLYPHS[s]));
  return {
    multiplier,
    won: totalPay > 0,
    result: { grid, glyphs, win_lines: winLines, multiplier },
  };
}

/* ============================================================
   UNIFIED VERIFIER
   One client-side entry point that recomputes ANY game's outcome from
   the revealed server seed + client seed + nonce + params. Used by both
   the offline mock client and the in-app provably-fair verifier so the
   exact same parity-proven math backs every "verify" surface.
   ============================================================ */
export interface VerifyInput {
  serverSeed: string;
  clientSeed: string;
  nonce: number;
  game: string;
  params: Record<string, unknown>;
}

/** Recompute a round's full outcome (multiplier + won + result). Returns
    null for an unknown game id. Never throws on missing params — it falls
    back to the sane defaults the games use. */
export function recomputeOutcome(input: VerifyInput): GameOutcome<unknown> | null {
  const { serverSeed, clientSeed, nonce, game, params } = input;
  const p = params;
  switch (game) {
    case 'dice':
      return playDice(serverSeed, clientSeed, nonce, {
        target: Number(p.target ?? 50),
        direction: (p.direction as 'over' | 'under') ?? 'over',
      });
    case 'coinflip':
      return playCoinflip(serverSeed, clientSeed, nonce, {
        side: (p.side as 'heads' | 'tails') ?? 'heads',
      });
    case 'plinko':
      return playPlinko(serverSeed, clientSeed, nonce, {
        rows: Number(p.rows ?? 10),
        risk: (p.risk as PlinkoRisk) ?? 'med',
      });
    case 'roulette':
      return playRoulette(serverSeed, clientSeed, nonce, {
        bets: (p.bets as RouletteBetInput[]) ?? [],
      });
    case 'slots':
      return playSlots(serverSeed, clientSeed, nonce);
    case 'mines':
      return playMines(serverSeed, clientSeed, nonce, { mines: Number(p.mines ?? 3) });
    default:
      return null;
  }
}

/** A short, human-readable label for a recomputed outcome, per game. */
export function describeOutcome(game: string, outcome: GameOutcome<unknown>): string {
  const r = outcome.result as Record<string, unknown>;
  switch (game) {
    case 'dice':
      return `roll ${String(r.roll)} · ${outcome.won ? 'win' : 'loss'}`;
    case 'coinflip':
      return `${String(r.landed)} · ${outcome.won ? 'win' : 'loss'}`;
    case 'plinko':
      return `bucket ${String(r.bucket)} · ${outcome.multiplier}×`;
    case 'roulette':
      return `pocket ${String(r.pocket)} (${String(r.color)}) · ${outcome.multiplier}×`;
    case 'slots':
      return outcome.won ? `${outcome.multiplier}× win` : 'no line';
    case 'mines':
      return `mines at ${(r.mine_positions as number[] | undefined)?.join(', ') ?? '—'}`;
    default:
      return outcome.won ? `${outcome.multiplier}× win` : 'loss';
  }
}
