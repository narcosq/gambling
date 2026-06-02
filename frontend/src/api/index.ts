/* ============================================================
   AURUM — API entry point. Selects the mock or real client by env
   so screens import a single `api` regardless of mode.
   ============================================================ */
import { USE_MOCKS } from './config';
import type { AurumApi } from './client';
import { realClient } from './realClient';
import { mockClient } from './mockClient';

export const api: AurumApi = USE_MOCKS ? mockClient : realClient;

export { USE_MOCKS } from './config';
export type { AurumApi } from './client';
export * from './types';
