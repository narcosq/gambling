/* ============================================================
   AURUM — game catalog + mock activity data + outcome math used
   by the optimistic / offline UI layer.
   ============================================================ */
import type { IconName } from './icons';

export type GameId = 'crash' | 'mines' | 'dice' | 'coinflip' | 'plinko' | 'roulette' | 'slots';

export interface GameMeta {
  id: GameId;
  name: string;
  glyph: string;
  rtp: string;
  hue: number;
  live?: boolean;
  tag?: 'hot' | 'new' | null;
  desc: string;
}

export const GAMES: GameMeta[] = [
  { id: 'crash', name: 'Crash', glyph: '🚀', rtp: '99%', hue: 18, live: true, tag: 'hot', desc: 'Cash out before it busts' },
  { id: 'mines', name: 'Mines', glyph: '💎', rtp: '99%', hue: 158, tag: null, desc: 'Find gems, dodge mines' },
  { id: 'dice', name: 'Dice', glyph: '🎲', rtp: '99%', hue: 230, tag: null, desc: 'Roll over / under' },
  { id: 'coinflip', name: 'Coinflip', glyph: '🪙', rtp: '99%', hue: 45, tag: 'new', desc: 'Heads or tails · 50/50' },
  { id: 'plinko', name: 'Plinko', glyph: '🔻', rtp: '99%', hue: 280, tag: null, desc: 'Drop & multiply' },
  { id: 'roulette', name: 'Roulette', glyph: '🎯', rtp: '97.3%', hue: 0, tag: null, desc: 'European single-zero' },
  { id: 'slots', name: 'Slots', glyph: '🍒', rtp: '96.2%', hue: 45, tag: 'new', desc: '3×5 · 20 lines' },
];

export const GAME_ICONS: Record<GameId, IconName> = {
  crash: 'trend',
  mines: 'gem',
  dice: 'dice',
  coinflip: 'refresh',
  plinko: 'target',
  roulette: 'target',
  slots: 'cherry',
};

/* ---------- mock people / activity ---------- */
export const NAMES = [
  'satoshi_x', 'whale_07', 'luna', 'degenking', 'mira', '0xVire',
  'cryptocat', 'noir', 'aria_w', 'jett', 'koda', 'viper',
];

export interface CrashPlayer {
  n: string;
  bet: number;
  cashed: number | null;
  status: 'in' | 'out';
}
export const PLAYERS: CrashPlayer[] = [
  { n: 'whale_07', bet: 250, cashed: 2.41, status: 'out' },
  { n: 'luna', bet: 120, cashed: null, status: 'in' },
  { n: '0xVire', bet: 500, cashed: 1.82, status: 'out' },
  { n: 'degenking', bet: 80, cashed: null, status: 'in' },
  { n: 'mira', bet: 40, cashed: 3.1, status: 'out' },
  { n: 'noir', bet: 1000, cashed: null, status: 'in' },
  { n: 'jett', bet: 22, cashed: 1.21, status: 'out' },
  { n: 'koda', bet: 65, cashed: null, status: 'in' },
];

export const CRASH_HISTORY = [
  1.24, 2.07, 1.01, 8.43, 1.55, 3.21, 1.0, 12.6, 1.89, 2.44, 1.13, 5.67, 1.34,
];

export interface RecentWin {
  n: string;
  game: string;
  mult: number;
  amt: number;
}
export const WINS: RecentWin[] = [
  { n: 'satoshi_x', game: 'Crash', mult: 12.4, amt: 3100 },
  { n: 'mira', game: 'Mines', mult: 8.2, amt: 820 },
  { n: '0xVire', game: 'Dice', mult: 4.0, amt: 2000 },
  { n: 'luna', game: 'Plinko', mult: 25.0, amt: 500 },
  { n: 'jett', game: 'Slots', mult: 60.0, amt: 1200 },
  { n: 'koda', game: 'Crash', mult: 3.1, amt: 465 },
];

export interface LeaderboardRow {
  rank: number;
  n: string;
  wagered: number;
  profit: number;
}
export const LEADERBOARD: LeaderboardRow[] = [
  { rank: 1, n: 'satoshi_x', wagered: 184200, profit: 41200 },
  { rank: 2, n: 'noir', wagered: 152800, profit: 28900 },
  { rank: 3, n: '0xVire', wagered: 121050, profit: 19400 },
  { rank: 4, n: 'whale_07', wagered: 98300, profit: 12750 },
  { rank: 5, n: 'luna', wagered: 76400, profit: 8200 },
];

export interface MockTx {
  type: 'deposit' | 'win' | 'withdraw' | 'bet';
  amt: number;
  status: 'confirmed' | 'pending';
  conf: string | null;
  min: number;
  game?: string;
}
export const TX: MockTx[] = [
  { type: 'deposit', amt: 500, status: 'confirmed', conf: '32/32', min: 8 },
  { type: 'win', amt: 248.5, status: 'confirmed', conf: null, min: 22, game: 'Crash' },
  { type: 'withdraw', amt: -300, status: 'pending', conf: '4/32', min: 41 },
  { type: 'bet', amt: -50, status: 'confirmed', conf: null, min: 44, game: 'Mines' },
  { type: 'deposit', amt: 1000, status: 'confirmed', conf: '32/32', min: 1440 },
  { type: 'win', amt: 1820, status: 'confirmed', conf: null, min: 1500, game: 'Dice' },
];

/* ---------- bet-amount chip helpers ---------- */
export function applyAmountChip(chip: string, current: number, balance: number): string {
  if (chip === 'Max') return String(balance);
  if (chip === '½') return String(+(current / 2).toFixed(2));
  if (chip === '2×') return String(+(current * 2).toFixed(2));
  return chip;
}
