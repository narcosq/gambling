/* ============================================================
   AURUM — Crash (hero). Curve renderer with 3 treatments,
   full state machine, auto-cashout, live players, history row.
   variant: "area" | "neon" | "ribbon"
   ============================================================ */
const { useState: useStateCr, useEffect: useEffectCr, useRef: useRefCr, useMemo: useMemoCr } = React;

/* curve geometry from a list of {t, m} */
function buildCurve(pts, W, H, maxM) {
  if (pts.length < 2) return { line: "", area: "", hx: 0, hy: H };
  const pad = 8;
  const top = 14, bot = H - 10;
  const xAt = (i) => pad + (i / (pts.length - 1)) * (W - pad * 2);
  const yAt = (m) => { const lo = Math.log(1), hi = Math.log(Math.max(maxM, 1.6)); const f = (Math.log(m) - lo) / (hi - lo || 1); return bot - f * (bot - top); };
  let line = "";
  pts.forEach((p, i) => { line += (i === 0 ? "M" : "L") + xAt(i).toFixed(1) + " " + yAt(p.m).toFixed(1) + " "; });
  const last = pts.length - 1;
  const area = line + `L${xAt(last).toFixed(1)} ${bot} L${xAt(0).toFixed(1)} ${bot} Z`;
  return { line, area, hx: xAt(last), hy: yAt(pts[last].m) };
}

function CrashCurve({ pts, mult, phase, variant, color }) {
  const W = 320, H = 188;
  const maxM = Math.max(mult * 1.05, 1.8);
  const { line, area, hx, hy } = buildCurve(pts, W, H, maxM);
  const crashed = phase === "crashed";
  const stroke = crashed ? "var(--loss)" : color;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: "block" }}>
      <defs>
        <linearGradient id="crFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.34" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
        <linearGradient id="crStroke" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#3fcf8e" /><stop offset="55%" stopColor="var(--gold-bright)" /><stop offset="100%" stopColor="#ff7a45" />
        </linearGradient>
        <filter id="crGlow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>

      {/* grid */}
      {variant === "neon" && [0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" y1={H * f} x2={W} y2={H * f} stroke="var(--border)" strokeWidth="1" />)}

      {variant === "area" && <path d={area} fill="url(#crFill)" />}
      {variant === "ribbon" && <path d={area} fill="url(#crFill)" />}

      <path d={line} fill="none" stroke={crashed ? "var(--loss)" : variant === "neon" ? "url(#crStroke)" : stroke}
        strokeWidth={variant === "ribbon" ? 5 : 3} strokeLinecap="round" strokeLinejoin="round"
        filter={variant === "neon" ? "url(#crGlow)" : undefined} style={{ transition: "stroke .15s" }} />

      {/* head dot */}
      {!crashed && pts.length > 1 && (
        <g>
          <circle cx={hx} cy={hy} r={variant === "neon" ? 9 : 6} fill={stroke} opacity="0.25">
            <animate attributeName="r" values={variant === "neon" ? "7;13;7" : "5;9;5"} dur="1.1s" repeatCount="indefinite" />
          </circle>
          <circle cx={hx} cy={hy} r={variant === "neon" ? 4.5 : 4} fill={variant === "neon" ? "#fff" : stroke} />
        </g>
      )}
      {crashed && pts.length > 1 && <text x={hx} y={Math.max(hy - 10, 16)} textAnchor="end" fill="var(--loss)" fontFamily="var(--font-mono)" fontWeight="800" fontSize="13">✕ {fmt.mult(mult)}</text>}
    </svg>
  );
}

function HistoryRow({ history }) {
  return (
    <div className="center noscroll" style={{ gap: 6, overflowX: "auto", padding: "2px 0" }}>
      {history.map((h, i) => (
        <span key={i} className="mono" style={{ flex: "0 0 auto", fontSize: 11, fontWeight: 700, padding: "4px 8px", borderRadius: 7, background: h >= 2 ? "var(--win-soft)" : "var(--bg-3)", color: h >= 2 ? "var(--win)" : "var(--text-muted)" }}>{h.toFixed(2)}×</span>
      ))}
    </div>
  );
}

function CrashGame({ ctx, variant: variantProp }) {
  const [variant, setVariant] = useStateCr(variantProp || "area");
  const [phase, setPhase] = useStateCr("betting");   // betting | running | crashed
  const [mult, setMult] = useStateCr(1.0);
  const [count, setCount] = useStateCr(5.0);
  const [pts, setPts] = useStateCr([{ t: 0, m: 1 }]);
  const [history, setHistory] = useStateCr(CRASH_HISTORY.slice());
  const [bet, setBet] = useStateCr("25");
  const [auto, setAuto] = useStateCr("2.00");
  const [placed, setPlaced] = useStateCr(false);     // bet committed for this round
  const [cashedAt, setCashedAt] = useStateCr(null);
  const [lastWin, setLastWin] = useStateCr(null);
  const crashRef = useRefCr(2);
  const loopRef = useRefCr(null);
  const cdRef = useRefCr(null);
  const placedRef = useRefCr(false);
  const cashedRef = useRefCr(null);
  const betRef = useRefCr(25);
  const autoRef = useRefCr(2);

  // keep refs in sync for use inside timers (avoids stale closures)
  betRef.current = parseFloat(bet) || 0;
  autoRef.current = parseFloat(auto) || 0;

  // phase orchestration: betting countdown
  useEffectCr(() => {
    if (phase !== "betting") return;
    setMult(1); setPts([{ t: 0, m: 1 }]); setCashedAt(null); setLastWin(null);
    cashedRef.current = null;
    let c = 5.0;
    cdRef.current = setInterval(() => {
      c -= 0.1;
      if (c <= 0) { clearInterval(cdRef.current); startRunning(); }
      setCount(Math.max(c, 0));
    }, 100);
    return () => clearInterval(cdRef.current);
  }, [phase]);

  function startRunning() {
    const r = Math.random();
    crashRef.current = r < 0.5 ? 1 + Math.random() * 1.1 : r < 0.85 ? 2 + Math.random() * 3 : 5 + Math.random() * 9;
    const t0 = performance.now();
    setPhase("running");
    loopRef.current = setInterval(() => {
      const dt = (performance.now() - t0) / 1000;
      const m = Math.pow(1.065, dt * 13);
      if (m >= crashRef.current) {
        const cm = crashRef.current;
        clearInterval(loopRef.current);
        setMult(cm); setPts((p) => [...p, { t: dt, m: cm }]);
        setPhase("crashed");
        setHistory((h) => [cm, ...h].slice(0, 14));
        if (placedRef.current && cashedRef.current == null) ctx.toast("Crashed — bet lost", "loss");
        setTimeout(() => { placedRef.current = false; setPlaced(false); setPhase("betting"); setCount(5); }, 2600);
        return;
      }
      setMult(m);
      setPts((p) => (p.length > 240 ? p : [...p, { t: dt, m }]));
      if (placedRef.current && cashedRef.current == null && autoRef.current && m >= autoRef.current) doCashout(m, true);
    }, 55);
  }
  useEffectCr(() => () => { clearInterval(loopRef.current); clearInterval(cdRef.current); }, []);

  function doCashout(atMult, isAuto) {
    if (cashedRef.current != null) return;
    const m = atMult || mult;
    const profit = betRef.current * m;
    cashedRef.current = m;
    setCashedAt(m);
    setLastWin(profit);
    ctx.setBalance((b) => b + profit);
    ctx.toast(`${isAuto ? "Auto " : ""}cashed out at ${fmt.mult(m)} · +${ctx.fmtBalNum(profit)}`, "win");
  }

  const n = parseFloat(bet) || 0;
  const insufficient = n > ctx.balance;
  const liveColor = mult >= 5 ? "#ff7a45" : mult >= 2 ? "var(--gold-bright)" : "#3fcf8e";

  // main button by phase
  let mb;
  if (phase === "betting") mb = { label: placed ? "Bet placed · waiting" : "Place bet", sub: placed ? null : ctx.fmtBalNum(n), tone: undefined, disabled: insufficient || placed, icon: placed ? "check" : "bolt", onClick: () => { if (!placed) { ctx.setBalance((b) => b - n); placedRef.current = true; setPlaced(true); } } };
  else if (phase === "running" && placed && cashedAt == null) mb = { label: "Cash out", sub: ctx.fmtBalNum(n * mult), tone: "win", icon: "arrowUp", onClick: () => doCashout(mult, false) };
  else if (phase === "running") mb = { label: cashedAt ? `Cashed ${fmt.mult(cashedAt)}` : "Round in progress", disabled: true, tone: cashedAt ? "win" : undefined };
  else mb = { label: "Round over", disabled: true };

  return (
    <div className="tg-page has-mainbtn fade-in">
      <ScreenHeader title="Crash" sub="0.01 – 1000 USDT" onBack={ctx.back}
        right={<div className="center" style={{ gap: 6 }}><Pill tone="loss" live>Live</Pill><FairBadge small onClick={() => ctx.nav("fairness")} /></div>} />

      {/* curve stage */}
      <Card style={{ padding: 12, position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", inset: 0, background: phase === "crashed" ? "radial-gradient(80% 80% at 50% 30%, var(--loss-soft), transparent 70%)" : "radial-gradient(90% 90% at 50% 20%, rgba(212,175,55,0.08), transparent 70%)", pointerEvents: "none", transition: "background .3s" }} />
        <div style={{ position: "relative", textAlign: "center", paddingTop: 6 }}>
          {phase === "betting" ? (
            <React.Fragment>
              <div className="muted" style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>Next round in</div>
              <div className="mono" style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 52, letterSpacing: "-0.03em", lineHeight: 1.05 }}>{count.toFixed(1)}s</div>
            </React.Fragment>
          ) : (
            <div className="mono" style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 56, letterSpacing: "-0.03em", lineHeight: 1, color: phase === "crashed" ? "var(--loss)" : liveColor, transition: "color .2s", textShadow: phase === "running" ? "0 0 30px rgba(212,175,55,0.4)" : "none" }}>{fmt.mult(mult)}</div>
          )}
        </div>
        <div style={{ marginTop: 6 }}><CrashCurve pts={pts} mult={mult} phase={phase} variant={variant} color="var(--gold-bright)" /></div>
        {cashedAt && phase === "running" && <div className="banner banner-win" style={{ position: "absolute", left: 12, right: 12, bottom: 12, justifyContent: "center" }}><Icon name="check" size={16} />Cashed out at {fmt.mult(cashedAt)} · +{ctx.fmtBalNum(lastWin)}</div>}
      </Card>

      {/* curve treatment switcher (the explored variations) */}
      <div className="center" style={{ gap: 8, marginTop: 12 }}>
        <span className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>Curve</span>
        <Seg options={[{ v: "area", label: "Area" }, { v: "neon", label: "Neon" }, { v: "ribbon", label: "Ribbon" }]} value={variant} onChange={setVariant} />
      </div>

      {/* past multipliers */}
      <div style={{ marginTop: 12 }}><HistoryRow history={history} /></div>

      {/* bet + auto cashout */}
      <div className="flex" style={{ gap: 10, marginTop: 14 }}>
        <div style={{ flex: 1 }}><AmountField label="Bet" value={bet} onChange={setBet} unit={ctx.cur.code} chips={["½", "2×", "Max"]} onChip={(c) => setBet(c === "Max" ? String(ctx.balance) : c === "½" ? String(+(n / 2).toFixed(2)) : String(+(n * 2).toFixed(2)))} /></div>
        <div style={{ flex: 1 }}>
          <div className="field"><div className="flabel">Auto cash-out</div><div className="finput"><input inputMode="decimal" value={auto} onChange={(e) => setAuto(e.target.value.replace(/[^0-9.]/g, ""))} /><span className="unit">×</span></div></div>
          <div className="readout" style={{ marginTop: 8 }}><div className="ro"><div className="k">Win chance</div><div className="v">{auto ? Math.min(99, (99 / parseFloat(auto || 2))).toFixed(1) : "—"}%</div></div></div>
        </div>
      </div>
      {insufficient && <div className="banner banner-loss" style={{ marginTop: 12 }}><Icon name="warn" size={18} />Insufficient balance for this bet.</div>}

      {/* live players */}
      <div className="section-title"><h2 style={{ fontSize: 15 }}>Live players</h2><span className="muted" style={{ fontSize: 12 }}>{PLAYERS.length} in round</span></div>
      <Card style={{ padding: "2px 14px" }}>
        <div className="list">
          {PLAYERS.map((p) => {
            const out = p.status === "out";
            return (
              <div className="li tx-row" key={p.n} style={{ padding: "9px 2px" }}>
                <Avatar name={p.n} size={28} />
                <div className="tx-main"><div className="t1" style={{ fontSize: 13 }}>{p.n}</div></div>
                {out ? <Pill tone="win">{fmt.mult(p.cashed)}</Pill> : <Pill tone="muted"><span className="spinner" style={{ width: 9, height: 9, borderWidth: 1.5 }} />in</Pill>}
                <span className="tx-amt mono" style={{ fontSize: 13, color: out ? "var(--win)" : "var(--text-sec)", minWidth: 56 }}>{out ? "+" + ctx.fmtBalNum(p.bet * p.cashed) : ctx.fmtBalNum(p.bet)}</span>
              </div>
            );
          })}
        </div>
      </Card>

      <MainButton config={mb} />
    </div>
  );
}

Object.assign(window, { CrashGame, CrashCurve, HistoryRow });
