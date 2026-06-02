/* ============================================================
   AURUM — useTelegram hook. Initializes the SDK once and exposes
   the bits the app needs, plus a `inTelegram` flag that drives the
   browser-dev phone frame.
   ============================================================ */
import { useEffect, useState } from 'react';
import {
  initTelegram,
  isInTelegram,
  getColorScheme,
  getThemeParams,
  type TelegramThemeParams,
} from './telegram';

export interface UseTelegram {
  inTelegram: boolean;
  colorScheme: 'dark' | 'light';
  themeParams: TelegramThemeParams;
}

export function useTelegram(): UseTelegram {
  const [inTelegram] = useState<boolean>(() => isInTelegram());
  const [colorScheme] = useState<'dark' | 'light'>(() => getColorScheme());
  const [themeParams] = useState<TelegramThemeParams>(() => getThemeParams());

  useEffect(() => {
    initTelegram();
  }, []);

  return { inTelegram, colorScheme, themeParams };
}
