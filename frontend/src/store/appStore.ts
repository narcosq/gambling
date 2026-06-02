/* ============================================================
   AURUM — app UI state: navigation (tab + stack), theme, toasts,
   sheets, online banner, and the demo balance/currency.

   In live mode the balance is sourced from TanStack Query (`me`),
   but we keep a local mirror so optimistic bet updates feel instant;
   it is reconciled on settle via query invalidation.
   ============================================================ */
import { create } from 'zustand';
import type { GameId } from '@/lib/games';
import { setMockBalance } from '@/api/mockClient';

export type Theme = 'dark' | 'light';
export type TabId = 'lobby' | 'games' | 'wallet' | 'profile';
export type ScreenId = TabId | 'fairness' | 'history' | 'leaderboard' | GameId;
export type SheetId = 'menu' | 'deposit' | 'withdraw' | null;
export type ToastTone = 'info' | 'win' | 'loss';

export interface Toast {
  id: number;
  msg: string;
  tone: ToastTone;
}

export interface Currency {
  code: string;
  dp: number;
}

export const CURRENCIES: Record<string, Currency> = {
  USDT: { code: 'USDT', dp: 2 },
  USD: { code: 'USD', dp: 2 },
  TON: { code: 'TON', dp: 2 },
  Credits: { code: 'CR', dp: 0 },
};

const TAB_IDS: TabId[] = ['lobby', 'games', 'wallet', 'profile'];

export function isTab(id: string): id is TabId {
  return (TAB_IDS as string[]).includes(id);
}

interface AppState {
  theme: Theme;
  tab: TabId;
  stack: ScreenId[];
  sheet: SheetId;
  toasts: Toast[];
  online: boolean;
  balance: number;
  hideBalance: boolean;
  currency: Currency;

  setTheme: (t: Theme) => void;
  nav: (id: ScreenId) => void;
  back: () => void;
  openSheet: (id: Exclude<SheetId, null>) => void;
  closeSheet: () => void;
  toast: (msg: string, tone?: ToastTone) => void;
  dismissToast: (id: number) => void;
  setOnline: (online: boolean) => void;
  setBalance: (updater: number | ((b: number) => number)) => void;
  setHideBalance: (v: boolean) => void;
}

let toastSeq = 0;

export const useAppStore = create<AppState>((set, get) => ({
  theme: 'dark',
  tab: 'lobby',
  stack: [],
  sheet: null,
  toasts: [],
  online: true,
  balance: 2500,
  hideBalance: false,
  currency: CURRENCIES.USDT,

  setTheme: (theme) => set({ theme }),
  nav: (id) => {
    if (isTab(id)) set({ tab: id, stack: [] });
    else set((s) => ({ stack: [...s.stack, id] }));
    const el = document.querySelector('.tg-scroll');
    if (el) el.scrollTop = 0;
  },
  back: () => set((s) => ({ stack: s.stack.slice(0, -1) })),
  openSheet: (sheet) => set({ sheet }),
  closeSheet: () => set({ sheet: null }),
  toast: (msg, tone = 'info') => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts, { id, msg, tone }] }));
    setTimeout(() => get().dismissToast(id), 2600);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setOnline: (online) => set({ online }),
  setBalance: (updater) =>
    set((s) => {
      const balance = typeof updater === 'function' ? updater(s.balance) : updater;
      // Keep the offline mock client's balance in lockstep so game
      // settlement and deposit/withdraw flows share one source of truth.
      setMockBalance(balance);
      return { balance };
    }),
  setHideBalance: (hideBalance) => set({ hideBalance }),
}));

/** Selector helper: current screen id (top of stack, else active tab). */
export function useCurrentScreen(): ScreenId {
  return useAppStore((s) => (s.stack.length ? s.stack[s.stack.length - 1] : s.tab));
}
