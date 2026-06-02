/* ============================================================
   AURUM — centralized strings (i18n-ready).
   Ships English only; swap `strings` for a locale map later.
   ============================================================ */

export const strings = {
  appName: 'AURUM',
  appSub: 'mini app · bot',
  tabs: {
    lobby: 'Lobby',
    games: 'Games',
    wallet: 'Wallet',
    profile: 'Profile',
  },
  common: {
    deposit: 'Deposit',
    withdraw: 'Withdraw',
    bet: 'Bet',
    cashOut: 'Cash out',
    placeBet: 'Place bet',
    spin: 'Spin',
    provablyFair: 'Provably Fair',
    live: 'Live',
    insufficient: 'Insufficient balance for this bet.',
    reconnecting: 'Connection lost — reconnecting to the round…',
    available: 'Available balance',
    totalBalance: 'Total balance',
    winChance: 'Win chance',
    multiplier: 'Multiplier',
    payout: 'Payout',
  },
  lobby: {
    liveNow: 'Live now',
    games: 'Games',
    leaderboard: 'Leaderboard',
    footer: '18+ · Play responsibly · Every round is provably fair',
  },
  onboarding: {
    enter: 'Enter Aurum',
    continue: 'Continue',
    ageGate:
      'I confirm I am 18 or older and agree to the Terms & Responsible Gaming policy.',
  },
  errors: {
    generic: 'Something went wrong. Please try again.',
    network: 'Network error — check your connection.',
    selfExcluded: 'Your account is self-excluded. Betting is disabled.',
  },
} as const;

export type Strings = typeof strings;
