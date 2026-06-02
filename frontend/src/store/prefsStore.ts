/* ============================================================
   AURUM — user preferences. Onboarding flag persists in localStorage;
   sound/haptics are session prefs.
   ============================================================ */
import { create } from 'zustand';

const ONBOARD_KEY = 'aurum_onboarded';

function readOnboarded(): boolean {
  try {
    if (typeof location !== 'undefined' && location.search.indexOf('onboard=1') >= 0) {
      return false;
    }
    return localStorage.getItem(ONBOARD_KEY) === '1';
  } catch {
    return false;
  }
}

interface PrefsState {
  onboarded: boolean;
  sound: boolean;
  haptics: boolean;
  finishOnboarding: () => void;
  setSound: (on: boolean) => void;
  setHaptics: (on: boolean) => void;
}

export const usePrefsStore = create<PrefsState>((set) => ({
  onboarded: readOnboarded(),
  sound: false,
  haptics: true,
  finishOnboarding: () => {
    try {
      localStorage.setItem(ONBOARD_KEY, '1');
    } catch {
      /* storage unavailable */
    }
    set({ onboarded: true });
  },
  setSound: (sound) => set({ sound }),
  setHaptics: (haptics) => set({ haptics }),
}));
