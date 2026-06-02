/* ============================================================
   AURUM — environment-driven API configuration.
   ============================================================ */

function envFlag(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value === 'true' || value === '1';
}

export const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(
  /\/$/,
  '',
);

export const WS_URL = (import.meta.env.VITE_WS_URL ?? 'ws://localhost:8000').replace(
  /\/$/,
  '',
);

/** Default true so the app is a fully clickable demo without a backend. */
export const USE_MOCKS = envFlag(import.meta.env.VITE_USE_MOCKS, true);

export const TONCONNECT_MANIFEST =
  import.meta.env.VITE_TONCONNECT_MANIFEST ??
  `${typeof window !== 'undefined' ? window.location.origin : ''}/tonconnect-manifest.json`;

/** Telegram bot username (no @) that backs the mini app. Used to build the
    referral deep-link `t.me/<bot>?start=<username>`. */
export const BOT_USERNAME = import.meta.env.VITE_BOT_USERNAME ?? 'aurum_bot';
