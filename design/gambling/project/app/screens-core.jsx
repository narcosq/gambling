/* ============================================================
   AURUM — core screens: Onboarding, Lobby, Profile, Fairness, MenuSheet
   ============================================================ */
const { useState: useStateC, useEffect: useEffectC, useRef: useRefC } = React;

/* ---------------- shared bits ---------------- */
function BalanceHeader({ ctx, compact }) {
  return (
    <div className="balance-head fade-in">
      <div className="balance-row">
        <div>
          <div className="balance-label">Total balance</div>
          <div className="balance-amt">
            <span className="num mono">{ctx.fmtBalNum(ctx.balance)}</span>
            <span className="cur">{ctx.cur.code}</span>
          </div>
        </div>
        <FairBadge small onClick={() => ctx.nav("fairness")} />
      </div>
      <div className="balance-actions">
        <Btn variant="gold" block onClick={() => ctx.openSheet("deposit")}><Icon name="plus" size={18} stroke={2.2} />Deposit</Btn>
        <Btn variant="ghost" block onClick={() => ctx.openSheet("withdraw")}><Icon name="arrowUp" size={18} stroke={2.2} />Withdraw</Btn>
      </div>
    </div>
  );
}

function WinsTicker() {
  const items = [...WINS, ...WINS];
  return (
    <div className="ticker" style={{ margin: "16px -16px 0", padding: "0 16px" }}>
      <div className="ticker-track">
        {items.map((w, i) => (
          <div className="ticker-item" key={i}>
            <span className="av">{w.n.slice(0, 1).toUpperCase()}</span>
            <span className="sec">{w.n}</span>
            <span className="muted" style={{ fontSize: 10 }}>{w.game}</span>
            <span className="mx">{fmt.mult(w.mult)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function GameCard({ g, onClick }) {
  return (
    <button className="game-card" onClick={onClick}>
      <div className="game-thumb" style={{ background: `radial-gradient(120% 100% at 50% 0%, oklch(0.5 0.12 ${g.hue} / 0.45), var(--bg-2) 70%)` }}>
        {g.live && <span className="badge-tl"><Pill tone="loss" live>Live</Pill></span>}
        {g.tag === "hot" && !g.live && <span className="badge-tl"><Pill tone="gold">Hot</Pill></span>}
        {g.tag === "new" && <span className="badge-tl"><Pill tone="gold">New</Pill></span>}
        <span className="glyph">{g.glyph}</span>
      </div>
      <div className="meta">
        <div className="nm">{g.name}</div>
        <div className="row">
          <span className="muted" style={{ fontSize: 11 }}>{g.desc}</span>
          <span className="rtp">RTP {g.rtp}</span>
        </div>
      </div>
    </button>
  );
}

/* live crash widget on lobby */
function CrashWidget({ ctx }) {
  const [m, setM] = useStateC(1.0);
  const [busted, setBusted] = useStateC(false);
  useEffectC(() => {
    let t0 = performance.now(), bust = 1.5 + Math.random() * 4;
    const iv = setInterval(() => {
      if (busted) return;
      const dt = (performance.now() - t0) / 1000;
      const val = Math.pow(1.07, dt * 14);
      if (val >= bust) { setM(bust); setBusted(true); setTimeout(() => { t0 = performance.now(); bust = 1.5 + Math.random() * 4; setBusted(false); }, 1400); }
      else setM(val);
    }, 60);
    return () => clearInterval(iv);
  }, [busted]);
  return (
    <button className="card" onClick={() => ctx.nav("crash")} style={{ width: "100%", padding: 14, textAlign: "left", overflow: "hidden", position: "relative" }}>
      <div className="row-between">
        <div className="center" style={{ gap: 8 }}><span style={{ fontSize: 20 }}>🚀</span><span style={{ fontWeight: 700 }}>Crash</span><Pill tone="loss" live>Live</Pill></div>
        <Icon name="chevR" size={18} className="muted" />
      </div>
      <div className="center" style={{ gap: 12, marginTop: 10 }}>
        <div className="mono" style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 40, letterSpacing: "-0.03em", color: busted ? "var(--loss)" : "var(--gold-bright)", transition: "color .2s" }}>
          {fmt.mult(m)}
        </div>
        <div className="muted" style={{ fontSize: 12 }}>{busted ? "Busted — next round…" : "Round in progress"}</div>
      </div>
      <div className="center" style={{ gap: 5, marginTop: 12, flexWrap: "wrap" }}>
        {CRASH_HISTORY.slice(0, 8).map((h, i) => (
          <span key={i} className="mono" style={{ fontSize: 11, fontWeight: 700, padding: "3px 7px", borderRadius: 7, background: "var(--bg-3)", color: h >= 2 ? "var(--win)" : "var(--text-muted)" }}>{h.toFixed(2)}×</span>
        ))}
      </div>
    </button>
  );
}

/* ---------------- LOBBY ---------------- */
function Lobby({ ctx }) {
  return (
    <div className="tg-page fade-in">
      <BalanceHeader ctx={ctx} />
      <WinsTicker />

      <div className="section-title"><h2>Live now</h2></div>
      <CrashWidget ctx={ctx} />

      <div className="section-title"><h2>Games</h2><span className="link" onClick={() => ctx.nav("games")}>All</span></div>
      <div className="game-grid">
        {GAMES.map((g) => <GameCard key={g.id} g={g} onClick={() => ctx.nav(g.id)} />)}
      </div>

      <div className="section-title"><h2>Leaderboard</h2><span className="link" onClick={() => ctx.nav("profile")}>Weekly</span></div>
      <Card>
        <div className="list" style={{ padding: "2px 14px" }}>
          {LEADERBOARD.slice(0, 4).map((r) => (
            <div className="li tx-row" key={r.rank} style={{ gap: 11 }}>
              <span className="mono" style={{ width: 18, fontWeight: 800, color: r.rank === 1 ? "var(--gold-bright)" : "var(--text-muted)" }}>{r.rank}</span>
              <Avatar name={r.n} size={30} />
              <div className="tx-main"><div className="t1">{r.n}</div><div className="t2 mono">Wagered {fmt.usdt(r.wagered, 0)}</div></div>
              <span className="tx-amt in">+{fmt.usdt(r.profit, 0)}</span>
            </div>
          ))}
        </div>
      </Card>

      <p className="muted" style={{ fontSize: 11, textAlign: "center", marginTop: 24, lineHeight: 1.5 }}>
        18+ · Play responsibly · Every round is provably fair
      </p>
    </div>
  );
}

/* ---------------- GAMES tab ---------------- */
function GamesTab({ ctx }) {
  return (
    <div className="tg-page fade-in">
      <ScreenHeader title="Games" sub="6 originals · all provably fair" right={<FairBadge small onClick={() => ctx.nav("fairness")} />} />
      <div className="game-grid">
        {GAMES.map((g) => <GameCard key={g.id} g={g} onClick={() => ctx.nav(g.id)} />)}
      </div>
    </div>
  );
}

/* ---------------- ONBOARDING / age gate ---------------- */
function Onboarding({ ctx }) {
  const [step, setStep] = useStateC(0);
  const [adult, setAdult] = useStateC(false);
  const steps = [
    { ic: "shield", t: "Provably fair, always", b: "Every bet is generated from a hashed server seed you can verify yourself. No house edge tricks — just math you can check." },
    { ic: "wallet", t: "Your crypto, your control", b: "Deposit and withdraw USDT directly to your wallet. Non-custodial flow, on-chain confirmations, no holds." },
    { ic: "lock",   t: "Play responsibly", b: "Set deposit & loss limits, take a break with reality checks, or self-exclude any time. We surface the tools up front." },
  ];
  const s = steps[step];
  const last = step === steps.length - 1;
  return (
    <div className="tg-page has-mainbtn fade-in" style={{ display: "flex", flexDirection: "column", minHeight: "100%", paddingTop: 12 }}>
      <div className="center" style={{ gap: 6, justifyContent: "center", marginTop: 8 }}>
        {steps.map((_, i) => <span key={i} style={{ width: i === step ? 22 : 7, height: 7, borderRadius: 9, background: i === step ? "var(--gold)" : "var(--bg-4)", transition: "all .3s" }} />)}
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", textAlign: "center", padding: "20px 6px" }}>
        <div style={{ width: 86, height: 86, borderRadius: 24, margin: "0 auto 26px", background: "var(--surface-grad)", border: "1px solid var(--border-gold)", display: "grid", placeItems: "center", boxShadow: "var(--glow-gold)" }}>
          <Icon name={s.ic} size={40} stroke={1.6} style={{ color: "var(--gold-bright)" }} />
        </div>
        <h1 style={{ fontSize: 27, fontWeight: 800, letterSpacing: "-0.02em", margin: "0 0 12px" }}>{s.t}</h1>
        <p className="sec" style={{ fontSize: 15, lineHeight: 1.55, margin: "0 auto", maxWidth: 300 }}>{s.b}</p>
      </div>
      {last && (
        <button className="center" onClick={() => setAdult(!adult)} style={{ gap: 11, background: "var(--bg-2)", border: "1px solid var(--border)", borderRadius: "var(--r-md)", padding: 13, textAlign: "left", width: "100%" }}>
          <span style={{ width: 22, height: 22, borderRadius: 6, border: "1.5px solid var(--border-gold)", background: adult ? "var(--gold)" : "transparent", display: "grid", placeItems: "center", flex: "0 0 auto" }}>{adult && <Icon name="check" size={15} stroke={3} style={{ color: "#0a0d12" }} />}</span>
          <span style={{ fontSize: 13, lineHeight: 1.4 }} className="sec">I confirm I am <b style={{ color: "var(--text-pri)" }}>18 or older</b> and agree to the Terms & Responsible Gaming policy.</span>
        </button>
      )}
      <MainButton config={{
        label: last ? "Enter Aurum" : "Continue", icon: last ? "arrowRight" : null,
        disabled: last && !adult,
        onClick: () => last ? ctx.finishOnboarding() : setStep(step + 1),
      }} />
    </div>
  );
}

/* ---------------- FAIRNESS VERIFIER ---------------- */
function Fairness({ ctx }) {
  const [client, setClient] = useStateC("aurum-7f3c9");
  const [revealed, setRevealed] = useStateC(false);
  const [verified, setVerified] = useStateC(false);
  const serverHash = "8c4f1e7a93b0d6f2e15a7c0934bb2e8d77f1a6c2904e3b8157da6f0e2c9b14a3";
  const serverSeed = revealed ? "e91d7b…42af09 (revealed)" : "•••••••• hidden until rotated ••••••••";
  return (
    <div className="tg-page has-mainbtn fade-in">
      <ScreenHeader title="Provably fair" sub="Verify any round yourself" onBack={ctx.back} />
      <Card pad style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="center" style={{ gap: 10 }}>
          <div style={{ width: 40, height: 40, borderRadius: 11, background: "var(--info-soft)", display: "grid", placeItems: "center" }}><Icon name="shield" size={22} style={{ color: "var(--info)" }} /></div>
          <div><div style={{ fontWeight: 700 }}>How it works</div><div className="muted" style={{ fontSize: 12 }}>SHA-256(server seed · client seed · nonce)</div></div>
        </div>
        <p className="sec" style={{ fontSize: 13, lineHeight: 1.55, margin: "6px 0 0" }}>
          We commit to a hashed server seed <i>before</i> you play. You set your own client seed. The outcome is derived from both — so neither side can cheat. Rotate to reveal the old seed and re-hash to confirm.
        </p>
      </Card>

      <div className="section-title"><h2 style={{ fontSize: 15 }}>Server seed (hashed)</h2>{verified && <span className="verified-stamp"><Icon name="check" size={15} stroke={3} />Verified</span>}</div>
      <div className="hashbox">{serverHash}</div>

      <div className="section-title"><h2 style={{ fontSize: 15 }}>Revealed server seed</h2></div>
      <div className="hashbox" style={{ color: revealed ? "var(--gold-text)" : "var(--text-muted)" }}>{serverSeed}</div>

      <div className="section-title"><h2 style={{ fontSize: 15 }}>Your client seed</h2></div>
      <div className="field"><div className="finput"><input value={client} onChange={(e) => setClient(e.target.value)} style={{ fontSize: 15 }} /><Icon name="copy" size={16} className="muted" /></div></div>

      <div className="readout" style={{ marginTop: 14 }}>
        <div className="ro"><div className="k">Nonce</div><div className="v mono">1,284</div></div>
        <div className="ro"><div className="k">Result</div><div className="v mono" style={{ color: verified ? "var(--win)" : "var(--text-pri)" }}>{verified ? "2.41× ✓" : "—"}</div></div>
      </div>

      {verified && <div className="banner banner-info" style={{ marginTop: 14 }}><Icon name="check" size={18} />Re-computed hash matches. This round was fair.</div>}

      <MainButton config={
        !revealed
          ? { label: "Rotate & reveal seed", icon: "refresh", onClick: () => { setRevealed(true); ctx.toast("Server seed rotated & revealed", "info"); } }
          : { label: verified ? "Verified ✓" : "Verify outcome", icon: verified ? "check" : "shield", tone: verified ? "win" : undefined, onClick: () => { setVerified(true); ctx.toast("Outcome verified — fair", "win"); } }
      } />
    </div>
  );
}

/* ---------------- MENU SHEET ---------------- */
function MenuSheet({ ctx, onClose }) {
  const items = [
    { ic: "shield", t: "Provably fair", go: () => { onClose(); ctx.nav("fairness"); } },
    { ic: "clock", t: "Transaction history", go: () => { onClose(); ctx.nav("wallet"); } },
    { ic: "gift", t: "Refer & earn", go: () => { onClose(); ctx.nav("profile"); } },
    { ic: "lock", t: "Responsible gaming", go: () => { onClose(); ctx.nav("profile"); } },
    { ic: "bolt", t: "Simulate disconnect", go: () => { onClose(); ctx.simulateDisconnect(); } },
    { ic: "info", t: "Support & FAQ", go: onClose },
  ];
  return (
    <Sheet open onClose={onClose} title="Menu">
      <div className="list">
        {items.map((it) => (
          <button key={it.t} className="li tx-row" onClick={it.go} style={{ width: "100%", textAlign: "left" }}>
            <div className="tx-ic"><Icon name={it.ic} size={20} style={{ color: "var(--gold-text)" }} /></div>
            <div className="tx-main"><div className="t1">{it.t}</div></div>
            <Icon name="chevR" size={18} className="muted" />
          </button>
        ))}
      </div>
      <div className="center" style={{ gap: 8, marginTop: 14 }}>
        <Btn variant="ghost" block onClick={() => { onClose(); ctx.setTheme(ctx.theme === "dark" ? "light" : "dark"); }}>
          <Icon name={ctx.theme === "dark" ? "info" : "info"} size={18} />{ctx.theme === "dark" ? "Light theme" : "Dark theme"}
        </Btn>
      </div>
    </Sheet>
  );
}

Object.assign(window, { BalanceHeader, WinsTicker, GameCard, CrashWidget, Lobby, GamesTab, Onboarding, Fairness, MenuSheet });
