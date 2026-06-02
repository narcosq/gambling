/* ============================================================
   AURUM — `ctx`-style hook bundling the helpers screens need:
   balance + formatting, navigation, toasts, currency.
   Mirrors the prototype's `ctx` object on top of zustand stores.
   ============================================================ */
import { useMemo } from 'react';
import { fmt } from '@/lib/format';
import {
  useAppStore,
  type ScreenId,
  type SheetId,
  type ToastTone,
  type Currency,
} from '@/store/appStore';

export interface GameCtx {
  balance: number;
  currency: Currency;
  hideBalance: boolean;
  fmtBalNum: (n: number) => string;
  setBalance: (updater: number | ((b: number) => number)) => void;
  nav: (id: ScreenId) => void;
  back: () => void;
  toast: (msg: string, tone?: ToastTone) => void;
  openSheet: (id: Exclude<SheetId, null>) => void;
}

export function useGameCtx(): GameCtx {
  const balance = useAppStore((s) => s.balance);
  const currency = useAppStore((s) => s.currency);
  const hideBalance = useAppStore((s) => s.hideBalance);
  const setBalance = useAppStore((s) => s.setBalance);
  const nav = useAppStore((s) => s.nav);
  const back = useAppStore((s) => s.back);
  const toast = useAppStore((s) => s.toast);
  const openSheet = useAppStore((s) => s.openSheet);

  return useMemo<GameCtx>(
    () => ({
      balance,
      currency,
      hideBalance,
      fmtBalNum: (n: number) => (hideBalance ? '••••' : fmt.usdt(n, currency.dp)),
      setBalance,
      nav,
      back,
      toast,
      openSheet,
    }),
    [balance, currency, hideBalance, setBalance, nav, back, toast, openSheet],
  );
}
