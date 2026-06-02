/* ============================================================
   AURUM — unified API interface.
   Both the real REST client and the offline mock satisfy AurumApi,
   so screens never care which is active.
   ============================================================ */
import type {
  AuthResponse,
  MeResponse,
  InstantGameResult,
  DiceBetPayload,
  CoinflipBetPayload,
  PlinkoBetPayload,
  RouletteBetPayload,
  SlotsSpinPayload,
  MinesBetPayload,
  DepositInfo,
  WithdrawPayload,
  WithdrawalResult,
  WithdrawalAddress,
  TransactionsPage,
  TonConnectChallenge,
  TonConnectLinkResult,
  TwoFactorEnrollment,
  SeedInfo,
  RotateResponse,
  LeaderboardWindow,
  LeaderboardMetric,
  LeaderboardEntry,
  HistoryPage,
} from './types';

export interface MinesRoundState {
  round_id: string;
  active: boolean;
  picks: number[];
  multiplier: string;
  next_multiplier: string;
  exploded?: boolean;
  mine_positions?: number[];
  balance: string;
}

export interface VerifyPayload {
  server_seed: string;
  client_seed: string;
  nonce: number;
  game: string;
  params: Record<string, unknown>;
}

export interface AurumApi {
  // auth
  authTelegram(initData: string): Promise<AuthResponse>;
  me(): Promise<MeResponse>;

  // two-factor (TOTP) step-up
  enroll2fa(): Promise<TwoFactorEnrollment>;
  enable2fa(code: string): Promise<void>;
  disable2fa(code: string): Promise<void>;

  // instant games
  betDice(p: DiceBetPayload): Promise<InstantGameResult>;
  betCoinflip(p: CoinflipBetPayload): Promise<InstantGameResult>;
  betPlinko(p: PlinkoBetPayload): Promise<InstantGameResult>;
  betRoulette(p: RouletteBetPayload): Promise<InstantGameResult>;
  spinSlots(p: SlotsSpinPayload): Promise<InstantGameResult>;

  // mines (stateful)
  openMines(p: MinesBetPayload): Promise<MinesRoundState>;
  revealMines(roundId: string, tile: number): Promise<MinesRoundState>;
  cashoutMines(roundId: string): Promise<MinesRoundState>;

  // wallet
  depositInfo(): Promise<DepositInfo>;
  withdraw(p: WithdrawPayload): Promise<WithdrawalResult>;
  transactions(cursor?: string): Promise<TransactionsPage>;

  // withdrawal address allow-list
  listAddresses(): Promise<WithdrawalAddress[]>;
  addAddress(address: string, label?: string): Promise<WithdrawalAddress>;
  deleteAddress(id: string): Promise<void>;

  // TON Connect wallet linking (ton_proof challenge → verify)
  tonconnectChallenge(): Promise<TonConnectChallenge>;
  tonconnectVerify(address: string, proof: string): Promise<TonConnectLinkResult>;

  // fairness
  fairnessSeed(): Promise<SeedInfo>;
  setClientSeed(clientSeed: string): Promise<SeedInfo>;
  rotateSeed(): Promise<RotateResponse>;
  verify(p: VerifyPayload): Promise<{ result: unknown }>;

  // social / RG
  leaderboard(window: LeaderboardWindow, metric: LeaderboardMetric): Promise<LeaderboardEntry[]>;
  history(game?: string, cursor?: string): Promise<HistoryPage>;
  setRgLimits(limits: Record<string, unknown>): Promise<void>;
  selfExclude(days: number): Promise<void>;
}
