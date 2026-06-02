/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_WS_URL?: string;
  readonly VITE_USE_MOCKS?: string;
  readonly VITE_TONCONNECT_MANIFEST?: string;
  /** Telegram bot username (no @) used to build the referral deep-link. */
  readonly VITE_BOT_USERNAME?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
