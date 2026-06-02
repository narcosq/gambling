/* ============================================================
   AURUM — Telegram WebApp SDK bridge.
   All SDK access is guarded so the app also runs in a plain browser
   (dev mode) with a mock initData string and a phone frame.
   ============================================================ */
import WebApp from '@twa-dev/sdk';

export type HapticStyle = 'light' | 'medium' | 'heavy' | 'rigid' | 'soft';
export type HapticNotification = 'error' | 'success' | 'warning';

/** True when running inside the real Telegram client. */
export function isInTelegram(): boolean {
  try {
    // initData is a non-empty string only inside Telegram.
    return typeof WebApp.initData === 'string' && WebApp.initData.length > 0;
  } catch {
    return false;
  }
}

/** A deterministic mock initData for browser-dev auth. */
export const MOCK_INIT_DATA =
  'query_id=AAEAURUMdev&user=%7B%22id%22%3A100100100%2C%22first_name%22%3A%22Aria%22%2C%22username%22%3A%22aria_w%22%7D&auth_date=1700000000&hash=devmockhash';

export function getInitData(): string {
  if (isInTelegram()) return WebApp.initData;
  return MOCK_INIT_DATA;
}

export interface TelegramThemeParams {
  bg_color?: string;
  text_color?: string;
  hint_color?: string;
  button_color?: string;
  button_text_color?: string;
  secondary_bg_color?: string;
}

export function getThemeParams(): TelegramThemeParams {
  try {
    return WebApp.themeParams ?? {};
  } catch {
    return {};
  }
}

export function getColorScheme(): 'dark' | 'light' {
  try {
    return WebApp.colorScheme ?? 'dark';
  } catch {
    return 'dark';
  }
}

export function initTelegram(): void {
  if (!isInTelegram()) return;
  try {
    WebApp.ready();
    WebApp.expand();
    // Avoid accidental dismissals while playing.
    WebApp.disableVerticalSwipes?.();
  } catch {
    // no-op in unsupported clients
  }
}

/* ---- haptics (guarded) ---- */
export const haptic = {
  impact(style: HapticStyle = 'light'): void {
    try {
      WebApp.HapticFeedback?.impactOccurred(style);
    } catch {
      /* not in telegram */
    }
  },
  notify(type: HapticNotification): void {
    try {
      WebApp.HapticFeedback?.notificationOccurred(type);
    } catch {
      /* not in telegram */
    }
  },
  selection(): void {
    try {
      WebApp.HapticFeedback?.selectionChanged();
    } catch {
      /* not in telegram */
    }
  },
};

/** Safe-area / content inset for bottom (px). */
export function getViewportHeight(): number | undefined {
  try {
    return WebApp.viewportStableHeight || WebApp.viewportHeight;
  } catch {
    return undefined;
  }
}
