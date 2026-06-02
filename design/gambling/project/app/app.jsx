/* ============================================================
   AURUM — app root: navigation, state, theme, tweaks, overlays
   ============================================================ */
const { useState: useStateA, useEffect: useEffectA, useMemo: useMemoA, useRef: useRefA } = React;

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "currency": "USDT",
  "startBalance": 2500,
  "hideBalance": false,
  "theme": "dark",
  "accent": ["#d4af37", "#f0d98c", "#e8e2d0"]
}/*EDITMODE-END*/;

const CURRENCIES = {
  USDT: { code: "USDT", dp: 2 },
  USD: { code: "USD", dp: 2 },
  TON: { code: "TON", dp: 2 },
  Credits: { code: "CR", dp: 0 },
};

const TAB_IDS = ["lobby", "games", "wallet", "profile"];

function LobbySkeleton() {
  return (
    <div className="tg-page">
      <div style={{ padding: "8px 2px" }}>
        <Skeleton w={90} h={11} />
        <Skeleton w={180} h={38} style={{ marginTop: 10 }} />
        <div className="flex" style={{ gap: 8, marginTop: 16 }}><Skeleton h={44} r={14} /><Skeleton h={44} r={14} /></div>
      </div>
      <Skeleton h={120} r={18} style={{ marginTop: 20 }} />
      <div className="game-grid" style={{ marginTop: 20 }}>
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} h={150} r={18} />)}
      </div>
    </div>
  );
}

function CasinoApp() {
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
  const cur = CURRENCIES[t.currency] || CURRENCIES.USDT;

  const [balance, setBalance] = useStateA(t.startBalance);
  const [onboarded, setOnboarded] = useStateA(() => {
    if (location.search.indexOf("onboard=1") >= 0) return false;
    if (location.hash && location.hash !== "#") return true;
    try { return localStorage.getItem("aurum_onboarded") === "1"; } catch (e) { return false; }
  });
  const [tab, setTab] = useStateA("lobby");
  const [stack, setStack] = useStateA([]);
  const [sheet, setSheet] = useStateA(null);
  const [toasts, setToasts] = useStateA([]);
  const [online, setOnline] = useStateA(true);
  const [booting, setBooting] = useStateA(true);
  const toastId = useRefA(0);

  // sync demo balance when the tweak changes
  useEffectA(() => { setBalance(t.startBalance); }, [t.startBalance]);

  // deep-link via hash (used by the canvas overview)
  useEffectA(() => {
    const h = (location.hash || "").replace("#", "");
    if (!h) return;
    if (TAB_IDS.includes(h)) setTab(h);
    else { setStack([h]); }
  }, []);

  // first-load skeleton
  useEffectA(() => { const id = setTimeout(() => setBooting(false), 850); return () => clearTimeout(id); }, []);

  const current = stack.length ? stack[stack.length - 1] : tab;
  const showTabBar = stack.length === 0 && onboarded;

  function toast(msg, tone) {
    const id = ++toastId.current;
    setToasts((ts) => [...ts, { id, msg, tone }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 2600);
  }
  function nav(id) {
    if (TAB_IDS.includes(id)) { setTab(id); setStack([]); }
    else setStack((s) => [...s, id]);
    document.querySelector(".tg-scroll") && (document.querySelector(".tg-scroll").scrollTop = 0);
  }
  function back() { setStack((s) => s.slice(0, -1)); }
  function simulateDisconnect() {
    setOnline(false);
    setTimeout(() => { setOnline(true); toast("Reconnected — round resumed", "win"); }, 3200);
  }
  function finishOnboarding() {
    try { localStorage.setItem("aurum_onboarded", "1"); } catch (e) {}
    setOnboarded(true); setBooting(true); setTimeout(() => setBooting(false), 700);
  }

  const ctx = {
    balance, setBalance, cur,
    fmtBalNum: (n) => (t.hideBalance ? "••••" : fmt.usdt(n, cur.dp)),
    theme: t.theme, setTheme: (v) => setTweak("theme", v),
    nav, back, toast,
    openSheet: (id) => setSheet(id), closeSheet: () => setSheet(null),
    finishOnboarding, simulateDisconnect,
  };

  function renderScreen() {
    if (!onboarded) return <Onboarding ctx={ctx} />;
    if (booting && current === "lobby" && stack.length === 0) return <LobbySkeleton />;
    switch (current) {
      case "lobby": return <Lobby ctx={ctx} />;
      case "games": return <GamesTab ctx={ctx} />;
      case "wallet": return <Wallet ctx={ctx} />;
      case "profile": return <Profile ctx={ctx} />;
      case "fairness": return <Fairness ctx={ctx} />;
      case "crash": return <CrashGame ctx={ctx} />;
      case "mines": return <Mines ctx={ctx} />;
      case "dice": return <Dice ctx={ctx} />;
      case "plinko": return <Plinko ctx={ctx} />;
      case "roulette": return <Roulette ctx={ctx} />;
      case "slots": return <Slots ctx={ctx} />;
      default: return <Lobby ctx={ctx} />;
    }
  }

  const accentStyle = {
    "--gold": t.accent[0],
    "--gold-bright": t.accent[1],
    "--champagne": t.accent[2] || t.accent[1],
    "--gold-deep": t.accent[0],
  };

  return (
    <div className="tg-app" data-theme={t.theme} style={accentStyle}>
      <TgStatusBar />
      {onboarded && (
        <TgHeader
          onMenu={() => setSheet("menu")}
          onClose={() => toast("Closing mini app…", "info")}
          balancePill={
            <button className="pill pill-gold" style={{ height: 26, cursor: "pointer" }} onClick={() => nav("wallet")}>
              <Icon name="wallet" size={13} stroke={2} />
              <span className="mono">{ctx.fmtBalNum(balance)}</span>
            </button>
          }
        />
      )}

      {!online && (
        <div className="banner banner-warn" style={{ margin: "0 16px", borderRadius: 12, animation: "scr-in .2s" }}>
          <span className="spinner" style={{ borderTopColor: "var(--warn)" }} />
          Connection lost — reconnecting to the round…
        </div>
      )}

      <ToastHost toasts={toasts} />

      <div className="tg-scroll noscroll">
        {renderScreen()}
      </div>

      {showTabBar && <TabBar tab={tab} onTab={nav} />}

      {/* overlays */}
      {sheet === "menu" && <MenuSheet ctx={ctx} onClose={() => setSheet(null)} />}
      {sheet === "deposit" && <DepositSheet ctx={ctx} onClose={() => setSheet(null)} />}
      {sheet === "withdraw" && <WithdrawSheet ctx={ctx} onClose={() => setSheet(null)} />}

      {/* Tweaks */}
      <TweaksPanel>
        <TweakSection label="Balance & currency" />
        <TweakSelect label="Currency" value={t.currency} options={["USDT", "USD", "TON", "Credits"]} onChange={(v) => setTweak("currency", v)} />
        <TweakSlider label="Demo balance" value={t.startBalance} min={0} max={10000} step={250} unit={" " + cur.code} onChange={(v) => setTweak("startBalance", v)} />
        <TweakToggle label="Hide balance (privacy)" value={t.hideBalance} onChange={(v) => setTweak("hideBalance", v)} />
        <TweakSection label="Look" />
        <TweakRadio label="Theme" value={t.theme} options={["dark", "light"]} onChange={(v) => setTweak("theme", v)} />
        <TweakColor label="Accent" value={t.accent}
          options={[["#d4af37", "#f0d98c", "#e8e2d0"], ["#9fb3c8", "#dce6f0", "#eef2f6"], ["#2fae74", "#6fe0a8", "#d6f0e2"], ["#5b8def", "#9cc0ff", "#dce8ff"]]}
          onChange={(v) => setTweak("accent", v)} />
      </TweaksPanel>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<CasinoApp />);
