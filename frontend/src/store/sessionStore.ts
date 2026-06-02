/* ============================================================
   AURUM — session store. JWTs live in memory only (never localStorage).
   ============================================================ */
import { create } from 'zustand';
import type { TelegramUser } from '@/api/types';

interface SessionState {
  accessToken: string | null;
  refreshToken: string | null;
  user: TelegramUser | null;
  setTokens: (access: string, refresh: string) => void;
  setUser: (user: TelegramUser) => void;
  clear: () => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  accessToken: null,
  refreshToken: null,
  user: null,
  setTokens: (accessToken, refreshToken) => set({ accessToken, refreshToken }),
  setUser: (user) => set({ user }),
  clear: () => set({ accessToken: null, refreshToken: null, user: null }),
}));

/** Non-React accessors so the fetch client can read/write tokens. */
export const sessionTokens = {
  get access() {
    return useSessionStore.getState().accessToken;
  },
  get refresh() {
    return useSessionStore.getState().refreshToken;
  },
  set(access: string, refresh: string) {
    useSessionStore.getState().setTokens(access, refresh);
  },
  clear() {
    useSessionStore.getState().clear();
  },
};
