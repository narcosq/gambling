/* ============================================================
   AURUM — entry point. Providers + browser-dev phone frame.
   ============================================================ */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TonConnectUIProvider } from '@tonconnect/ui-react';
import { App } from './App';
import { isInTelegram, getColorScheme } from './telegram/telegram';
import { useAppStore } from './store/appStore';
import { TONCONNECT_MANIFEST } from './api/config';
import './styles/index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// Seed the theme from Telegram's color scheme (theme-param bridge).
// CSS variables are driven by `data-theme` on the root element.
useAppStore.getState().setTheme(getColorScheme());

const inTg = isInTelegram();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found');

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TonConnectUIProvider manifestUrl={TONCONNECT_MANIFEST}>
        {inTg ? (
          <div className="aurum-root">
            <App />
          </div>
        ) : (
          // Browser-dev: render inside a centered phone frame, matching
          // the prototype's overview canvas.
          <div className="aurum-frame-bg">
            <div className="aurum-phone">
              <App />
            </div>
          </div>
        )}
      </TonConnectUIProvider>
    </QueryClientProvider>
  </StrictMode>,
);
