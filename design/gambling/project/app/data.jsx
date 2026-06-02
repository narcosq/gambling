/* ============================================================
   AURUM — data, helpers, icon set
   exports to window: Icon, fmt, GAMES, TX, LEADERBOARD, WINS, PLAYERS, CRASH_HISTORY
   ============================================================ */

/* ---------- formatting ---------- */
const fmt = {
  usdt(n, dp = 2) {
    const v = Number(n);
    return v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  },
  mult(n) { return Number(n).toFixed(2) + "×"; },
  short(addr, a = 6, b = 6) { return addr.slice(0, a) + "…" + addr.slice(-b); },
  ago(min) {
    if (min < 1) return "now";
    if (min < 60) return min + "m";
    if (min < 1440) return Math.floor(min / 60) + "h";
    return Math.floor(min / 1440) + "d";
  },
};

/* ---------- icon set (stroke, 24 grid) ---------- */
const ICON_PATHS = {
  wallet: '<path d="M3 8.5A2.5 2.5 0 0 1 5.5 6H18a2 2 0 0 1 2 2v1H6.5a1.5 1.5 0 0 0 0 3H21v5a2 2 0 0 1-2 2H5.5A2.5 2.5 0 0 1 3 13.5v-5Z"/><circle cx="16.5" cy="13.5" r="1.1" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chevR: '<path d="M9 6l6 6-6 6"/>',
  chevL: '<path d="M15 6l-6 6 6 6"/>',
  chevD: '<path d="M6 9l6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 6.5"/>',
  shield: '<path d="M12 3l7 3v5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6l7-3Z"/><path d="M9 12l2 2 4-4"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="15" r="1.2" fill="currentColor" stroke="none"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8Z"/>',
  trophy: '<path d="M7 4h10v3a5 5 0 0 1-10 0V4Z"/><path d="M7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M9 14h6M8 20h8M12 14v6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6"/>',
  home: '<path d="M4 11l8-7 8 7M6 10v9h12v-9"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2M20 14v6h-6M18 18h2"/>',
  refresh: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M18 4v5h-5M6 20v-5h5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  warn: '<path d="M12 3l9 16H3L12 3Z"/><path d="M12 10v4M12 17h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  gift: '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M4 13h16M12 9v11M12 9S10 3 7 5s5 4 5 4ZM12 9s2-6 5-4-5 4-5 4Z"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6ZM10 19a2 2 0 0 0 4 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8M21 7v5M21 7h-5"/>',
  flame: '<path d="M12 3c1 3 4 4 4 8a4 4 0 0 1-8 0c0-1 .5-2 1-2.5C9 11 9 9 12 3Z"/>',
  spade: '<path d="M12 3c0 5-7 6-7 11a4 4 0 0 0 6 3c0 2-1 3-2 4h6c-1-1-2-2-2-4a4 4 0 0 0 6-3c0-5-7-6-7-11Z"/>',
  gem: '<path d="M6 3h12l3 6-9 12L3 9l3-6Z"/><path d="M3 9h18M9 3l-1 6 4 12 4-12-1-6"/>',
  bomb: '<circle cx="11" cy="14" r="7"/><path d="M16 8l2-2M18 6l1-1M16 6h3v3"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  cherry: '<path d="M7 20a3 3 0 1 1 0-6 3 3 0 0 1 0 6ZM16 20a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z"/><path d="M7 14c0-5 5-7 11-9M16 14c0-3 1-5 2-6"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
};

function Icon({ name, size = 20, stroke = 1.8, style, className }) {
  const d = ICON_PATHS[name];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round"
      style={style} className={className} dangerouslySetInnerHTML={{ __html: d }} />
  );
}

/* ---------- game catalog ---------- */
const GAMES = [
  { id: "crash",    name: "Crash",    glyph: "🚀", rtp: "99%", hue: 18,  live: true,  tag: "hot",  desc: "Cash out before it busts" },
  { id: "mines",    name: "Mines",    glyph: "💎", rtp: "99%", hue: 158, tag: null,   desc: "Find gems, dodge mines" },
  { id: "dice",     name: "Dice",     glyph: "🎲", rtp: "99%", hue: 230, tag: null,   desc: "Roll over / under" },
  { id: "plinko",   name: "Plinko",   glyph: "🔻", rtp: "99%", hue: 280, tag: null,   desc: "Drop & multiply" },
  { id: "roulette", name: "Roulette", glyph: "🎯", rtp: "97.3%", hue: 0, tag: null,   desc: "European single-zero" },
  { id: "slots",    name: "Slots",    glyph: "🍒", rtp: "96.2%", hue: 45, tag: "new", desc: "3×5 · 20 lines" },
];

/* ---------- mock people / activity ---------- */
const NAMES = ["satoshi_x","whale_07","luna","degenking","mira","0xVire","cryptocat","noir","aria_w","jett","koda","viper"];
const PLAYERS = [
  { n: "whale_07", bet: 250, cashed: 2.41, status: "out" },
  { n: "luna",     bet: 120, cashed: null, status: "in" },
  { n: "0xVire",   bet: 500, cashed: 1.82, status: "out" },
  { n: "degenking",bet: 80,  cashed: null, status: "in" },
  { n: "mira",     bet: 40,  cashed: 3.10, status: "out" },
  { n: "noir",     bet: 1000,cashed: null, status: "in" },
  { n: "jett",     bet: 22,  cashed: 1.21, status: "out" },
  { n: "koda",     bet: 65,  cashed: null, status: "in" },
];
const CRASH_HISTORY = [1.24, 2.07, 1.01, 8.43, 1.55, 3.21, 1.00, 12.6, 1.89, 2.44, 1.13, 5.67, 1.34];

const WINS = [
  { n: "satoshi_x", game: "Crash", mult: 12.4, amt: 3100 },
  { n: "mira",      game: "Mines", mult: 8.2,  amt: 820 },
  { n: "0xVire",    game: "Dice",  mult: 4.0,  amt: 2000 },
  { n: "luna",      game: "Plinko",mult: 25.0, amt: 500 },
  { n: "jett",      game: "Slots", mult: 60.0, amt: 1200 },
  { n: "koda",      game: "Crash", mult: 3.1,  amt: 465 },
];

const LEADERBOARD = [
  { rank: 1, n: "satoshi_x", wagered: 184200, profit: 41200 },
  { rank: 2, n: "noir",      wagered: 152800, profit: 28900 },
  { rank: 3, n: "0xVire",    wagered: 121050, profit: 19400 },
  { rank: 4, n: "whale_07",  wagered: 98300,  profit: 12750 },
  { rank: 5, n: "luna",      wagered: 76400,  profit: 8200 },
];

const TX = [
  { type: "deposit",  amt: 500,   status: "confirmed", conf: "32/32", min: 8 },
  { type: "win",      amt: 248.5, status: "confirmed", conf: null, min: 22, game: "Crash" },
  { type: "withdraw", amt: -300,  status: "pending",   conf: "4/32", min: 41 },
  { type: "bet",      amt: -50,   status: "confirmed", conf: null, min: 44, game: "Mines" },
  { type: "deposit",  amt: 1000,  status: "confirmed", conf: "32/32", min: 1440 },
  { type: "win",      amt: 1820,  status: "confirmed", conf: null, min: 1500, game: "Dice" },
];

Object.assign(window, { Icon, fmt, GAMES, NAMES, PLAYERS, CRASH_HISTORY, WINS, LEADERBOARD, TX });
