/* ============================================================
   AURUM — Roulette, Slots
   ============================================================ */
const { useState: useStateG2, useEffect: useEffectG2, useRef: useRefG2 } = React;

/* ===================== ROULETTE ===================== */
const REDS = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const WHEEL_ORDER = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
function colorOf(r) { return r === 0 ? "green" : REDS.has(r) ? "red" : "black"; }

function Roulette({ ctx }) {
  const [bet, setBet] = useStateG2("25");
  const [chips, setChips] = useStateG2({});     // key -> staked amount
  const [angle, setAngle] = useStateG2(0);
  const [spinning, setSpinning] = useStateG2(false);
  const [result, setResult] = useStateG2(null);
  const n = parseFloat(bet) || 0;
  const totalStake = Object.values(chips).reduce((a, b) => a + b, 0);

  // conic gradient for wheel
  const seg = 360 / 37;
  const grad = WHEEL_ORDER.map((num, i) => { const c = colorOf(num); const col = c === "green" ? "#1f8a5b" : c === "red" ? "#c0392f" : "#2f3542"; return `${col} ${i * seg}deg ${(i + 1) * seg}deg`; }).join(",");

  function place(key) {
    if (spinning || n <= 0) return;
    setChips((c) => { const x = { ...c }; if (x[key]) delete x[key]; else x[key] = n; return x; });
  }
  const payouts = { red: 2, black: 2, even: 2, odd: 2, low: 2, high: 2, d1: 3, d2: 3, d3: 3 };
  function wins(r, key) {
    if (key === "red") return colorOf(r) === "red";
    if (key === "black") return colorOf(r) === "black";
    if (key === "even") return r !== 0 && r % 2 === 0;
    if (key === "odd") return r % 2 === 1;
    if (key === "low") return r >= 1 && r <= 18;
    if (key === "high") return r >= 19 && r <= 36;
    if (key === "d1") return r >= 1 && r <= 12;
    if (key === "d2") return r >= 13 && r <= 24;
    if (key === "d3") return r >= 25 && r <= 36;
    return false;
  }
  function spin() {
    if (spinning || totalStake === 0 || totalStake > ctx.balance) return;
    setSpinning(true); setResult(null); ctx.setBalance((b) => b - totalStake);
    const r = Math.floor(Math.random() * 37);
    const idx = WHEEL_ORDER.indexOf(r);
    const target = 360 * 5 + (360 - (idx * seg + seg / 2));
    setAngle((a) => a - (a % 360) + target);
    setTimeout(() => {
      setResult(r); setSpinning(false);
      let win = 0; Object.entries(chips).forEach(([k, amt]) => { if (wins(r, k)) win += amt * payouts[k]; });
      if (win > 0) { ctx.setBalance((b) => b + win); ctx.toast(`${r} ${colorOf(r)} · +${ctx.fmtBalNum(win)}`, "win"); }
      else ctx.toast(`${r} ${colorOf(r)} · no win`, "loss");
      setChips({});
    }, 3600);
  }

  const cell = (key, label, tone) => (
    <button onClick={() => place(key)} style={{ position: "relative", flex: 1, padding: "11px 4px", borderRadius: 10, fontWeight: 700, fontSize: 12,
      background: tone === "red" ? "rgba(179,50,47,0.22)" : tone === "black" ? "rgba(255,255,255,0.05)" : "var(--bg-3)",
      border: "1px solid " + (chips[key] ? "var(--gold)" : "var(--border)"), color: "var(--text-pri)", transition: "all .12s" }}>
      {label}
      {chips[key] && <span style={{ position: "absolute", top: -7, right: -5, width: 20, height: 20, borderRadius: 9, background: "var(--gold)", color: "#0a0d12", fontSize: 9, fontWeight: 800, display: "grid", placeItems: "center", border: "2px solid var(--bg-1)" }}>{chips[key]}</span>}
    </button>
  );

  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop ctx={ctx} title="Roulette" sub="European · single zero" />
      <Card pad style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        <div style={{ position: "relative", width: 188, height: 188 }}>
          {/* pointer */}
          <div style={{ position: "absolute", top: -3, left: "50%", transform: "translateX(-50%)", zIndex: 3, width: 0, height: 0, borderLeft: "8px solid transparent", borderRight: "8px solid transparent", borderTop: "13px solid var(--gold-bright)" }} />
          <div style={{ width: "100%", height: "100%", borderRadius: "50%", background: `conic-gradient(${grad})`, transform: `rotate(${angle}deg)`, transition: spinning ? "transform 3.5s cubic-bezier(0.15,0.6,0.2,1)" : "none", boxShadow: "0 0 0 6px var(--bg-3), 0 0 0 8px var(--border-gold), var(--shadow-pop)" }} />
          <div style={{ position: "absolute", inset: "32%", borderRadius: "50%", background: "var(--bg-1)", border: "1px solid var(--border-gold)", display: "grid", placeItems: "center" }}>
            <span className="mono" style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 30, color: result == null ? "var(--text-muted)" : colorOf(result) === "red" ? "#e06b68" : colorOf(result) === "green" ? "var(--win)" : "var(--text-pri)" }}>{result == null ? "—" : result}</span>
          </div>
        </div>
      </Card>

      {/* board */}
      <div className="stack" style={{ gap: 8, marginTop: 14 }}>
        <div className="flex" style={{ gap: 6 }}>{cell("d1", "1st 12")}{cell("d2", "2nd 12")}{cell("d3", "3rd 12")}</div>
        <div className="flex" style={{ gap: 6 }}>{cell("low", "1-18")}{cell("even", "EVEN")}{cell("red", "RED", "red")}{cell("black", "BLACK", "black")}{cell("odd", "ODD")}{cell("high", "19-36")}</div>
      </div>

      <div className="readout" style={{ marginTop: 14 }}>
        <div className="ro"><div className="k">Chip size</div><div className="v mono">{ctx.fmtBalNum(n)}</div></div>
        <div className="ro"><div className="k">Total staked</div><div className="v mono">{ctx.fmtBalNum(totalStake)}</div></div>
      </div>
      <div style={{ marginTop: 12 }}><AmountField label="Chip size" value={bet} onChange={setBet} unit={ctx.cur.code} chips={["5", "25", "100"]} onChip={(c) => setBet(c)} /></div>
      <MainButton config={{ label: spinning ? "Spinning…" : totalStake ? "Spin" : "Place a chip", sub: spinning || !totalStake ? null : ctx.fmtBalNum(totalStake), icon: "refresh", loading: spinning, disabled: !totalStake || totalStake > ctx.balance, onClick: spin }} />
    </div>
  );
}

/* ===================== SLOTS ===================== */
const SYMS = ["🍒", "🍋", "🔔", "⭐", "💎", "7️⃣"];
const PAY = { "🍒": 5, "🍋": 8, "🔔": 12, "⭐": 25, "💎": 50, "7️⃣": 100 };
function randSym() { return SYMS[Math.floor(Math.random() * SYMS.length)]; }

function Slots({ ctx }) {
  const [bet, setBet] = useStateG2("25");
  const [grid, setGrid] = useStateG2(() => Array.from({ length: 5 }, () => [randSym(), randSym(), randSym()]));
  const [spinning, setSpinning] = useStateG2(false);
  const [stoppedCols, setStoppedCols] = useStateG2(5);
  const [win, setWin] = useStateG2(null);
  const [winLines, setWinLines] = useStateG2([]);
  const n = parseFloat(bet) || 0;
  const ivRef = useRefG2(null);

  function evaluate(g) {
    let total = 0; const lines = [];
    for (let row = 0; row < 3; row++) {
      const first = g[0][row]; let len = 1;
      while (len < 5 && g[len][row] === first) len++;
      if (len >= 3) { const mult = PAY[first] * (len === 5 ? 1 : len === 4 ? 0.4 : 0.15); total += n * mult; lines.push(row); }
    }
    return { total, lines };
  }

  function spin() {
    if (spinning || n > ctx.balance) return;
    setSpinning(true); setWin(null); setWinLines([]); setStoppedCols(0); ctx.setBalance((b) => b - n);
    ivRef.current = setInterval(() => setGrid((gg) => gg.map((col, ci) => ci < 5 ? [randSym(), randSym(), randSym()] : col)), 70);
    const final = Array.from({ length: 5 }, () => [randSym(), randSym(), randSym()]);
    // bias a small chance of a win line
    if (Math.random() < 0.4) { const s = randSym(); const row = Math.floor(Math.random() * 3); const len = 3 + Math.floor(Math.random() * 3); for (let c = 0; c < len; c++) final[c][row] = s; }
    [0, 1, 2, 3, 4].forEach((c) => setTimeout(() => {
      setGrid((gg) => { const x = gg.map((col) => col.slice()); x[c] = final[c]; return x; });
      setStoppedCols(c + 1);
      if (c === 4) { clearInterval(ivRef.current); const res = evaluate(final); setSpinning(false); if (res.total > 0) { ctx.setBalance((b) => b + res.total); setWin(res.total); setWinLines(res.lines); ctx.toast(`Win · +${ctx.fmtBalNum(res.total)}`, "win"); } else ctx.toast("No win — spin again", "loss"); }
    }, 450 + c * 260));
  }
  useEffectG2(() => () => clearInterval(ivRef.current), []);

  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop ctx={ctx} title="Slots" sub="3×5 · 20 lines" />
      <Card pad style={{ position: "relative", overflow: "hidden" }}>
        {win != null && (
          <div style={{ position: "absolute", inset: 0, zIndex: 4, background: "radial-gradient(70% 70% at 50% 40%, rgba(212,175,55,0.22), transparent 70%)", display: "grid", placeItems: "center", pointerEvents: "none", animation: "fade-in .3s" }}>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: "0.1em", color: "var(--gold-bright)", textTransform: "uppercase" }}>Big win</div>
              <div className="mono win" style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 34 }}>+{ctx.fmtBalNum(win)}</div>
            </div>
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 6 }}>
          {grid.map((col, ci) => (
            <div key={ci} className="stack" style={{ gap: 6 }}>
              {col.map((s, ri) => {
                const hot = winLines.includes(ri);
                return <div key={ri} style={{ aspectRatio: "1", borderRadius: 11, display: "grid", placeItems: "center", fontSize: 27,
                  background: hot ? "var(--gold)" : "var(--bg-3)", border: "1px solid " + (hot ? "var(--gold-bright)" : "var(--border)"),
                  filter: ci >= stoppedCols ? "blur(1.4px)" : "none", transition: "background .2s, filter .1s" }}>{s}</div>;
              })}
            </div>
          ))}
        </div>
      </Card>

      {/* paytable */}
      <div className="section-title"><h2 style={{ fontSize: 15 }}>Paytable</h2><span className="muted" style={{ fontSize: 11 }}>5-of-a-kind</span></div>
      <Card pad>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 10 }}>
          {SYMS.map((s) => <div key={s} className="center" style={{ gap: 8, justifyContent: "center" }}><span style={{ fontSize: 20 }}>{s}</span><span className="mono win" style={{ fontWeight: 700, fontSize: 13 }}>{PAY[s]}×</span></div>)}
        </div>
      </Card>

      <div style={{ marginTop: 14 }}><AmountField label="Bet per spin" value={bet} onChange={setBet} unit={ctx.cur.code} chips={["½", "2×", "Max"]} onChip={(c) => setBet(c === "Max" ? String(ctx.balance) : c === "½" ? String(+(n / 2).toFixed(2)) : String(+(n * 2).toFixed(2)))} /></div>
      <MainButton config={{ label: spinning ? "Spinning…" : "Spin", sub: spinning ? null : ctx.fmtBalNum(n), icon: "refresh", loading: spinning, disabled: n > ctx.balance, onClick: spin }} />
    </div>
  );
}

Object.assign(window, { Roulette, Slots });
