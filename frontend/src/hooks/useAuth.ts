/* ============================================================
   AURUM — launch auth + balance bootstrap.
   POSTs initData to /api/auth/telegram, stores JWTs in memory, then
   loads `me` to seed the balance. In mock mode this is instant.
   ============================================================ */
import { useEffect, useState } from 'react';
import { api } from '@/api';
import { getInitData } from '@/telegram/telegram';
import { sessionTokens } from '@/store/sessionStore';
import { useAppStore } from '@/store/appStore';

export function useAuth(): { ready: boolean } {
  const [ready, setReady] = useState(false);
  const setBalance = useAppStore((s) => s.setBalance);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const auth = await api.authTelegram(getInitData());
        sessionTokens.set(auth.access_token, auth.refresh_token);
        const me = await api.me();
        const usdt = me.balances.find((b) => b.currency === 'USDT') ?? me.balances[0];
        if (!cancelled && usdt) setBalance(Number(usdt.amount));
      } catch {
        // Stay on the demo balance if auth/me fails (e.g. backend down).
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [setBalance]);

  return { ready };
}
