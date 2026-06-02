/* ============================================================
   AURUM — Mines, Dice, Plinko
   ============================================================ */
const { useState: useStateG, useEffect: useEffectG, useRef: useRefG } = React;

function GameTop({ ctx, title, sub }) {
  return (
    <ScreenHeader title={title} sub={sub} onBack={ctx.back}
      right={<div className="center" style={{ gap: 6 }}>
        <Pill tone="muted" style={{ height: 22 }}>RTP 99%</Pill>
        <FairBadge small onClick={() => ctx.nav("fairness")} />
      </div>} />
  );
}

/* ===================== MINES ===================== */
function Mines({ ctx }) {
  const SIZE = 25;
  const [mines, setMines] = useStateG(3);
  const [bet, setBet] = useStateG("25");
  const [active, setActive] = useStateG(false);
  const [cells, setCells] = useStateG(Array(SIZE).fill(null)); // null | "gem" | "mine"
  const [mineSet, setMineSet] = useStateG(new Set());
  const [picks, setPicks] = useStateG(0);
  const [dead, setDead] = useStateG(false);

  const n = parseFloat(bet) || 0;
  const safe = SIZE - mines;
  function multAfter(k) { let m = 1; for (let i = 0; i < k; i++) m *= (SIZE - i) / (safe - i); return m * 0.99; }
  const curMult = multAfter(picks);
  const nextMult = multAfter(picks + 1);

  function start() {
    const set = new Set();
    while (set.size < mines) set.add(Math.floor(Math.random() * SIZE));
    setMineSet(set); setCells(Array(SIZE).fill(null)); setPicks(0); setDead(false); setActive(true);
    ctx.setBalance((b) => b - n);
  }
  function pick(i) {
    if (!active || dead || cells[i]) return;
    const c = cells.slice();
    if (mineSet.has(i)) {
      c[i] = "mine"; mineSet.forEach((m) => { if (!c[m]) c[m] = "mine-rev"; });
      setCells(c); setDead(true); setActive(false);
      ctx.toast("Hit a mine — bet lost", "loss");
    } else {
      c[i] = "gem"; setCells(c); setPicks(picks + 1);
    }
  }
  function cashout() {
    const win = n * curMult; ctx.setBalance((b) => b + win); setActive(false);
    ctx.toast(`Cashed out · +${ctx.fmtBalNum(win)}`, "win");
    mineSet.forEach((m) => setCells((cc) => { const x = cc.slice(); if (!x[m]) x[m] = "mine-rev"; return x; }));
  }

  const mb = active
    ? (picks > 0 ? { label: "Cash out", sub: ctx.fmtBalNum(n * curMult), tone: "win", icon: "arrowUp", onClick: cashout } : { label: "Pick a tile…", disabled: true })
    : { label: "Place bet & start", sub: ctx.fmtBalNum(n), icon: "bolt", disabled: n > ctx.balance, onClick: start };

  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop ctx={ctx} title="Mines" sub="Find the gems" />
      <Card pad>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div><div className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>Multiplier</div><div className="mono" style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 30, color: "var(--gold-bright)" }}>{fmt.mult(active ? curMult : 1)}</div></div>
          <div style={{ textAlign: "right" }}><div className="muted" style={{ fontSize: 11 }}>Next tile</div><div className="mono win" style={{ fontWeight: 700, fontSize: 15 }}>{fmt.mult(nextMult)}</div></div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 8 }}>
          {cells.map((c, i) => (
            <button key={i} onClick={() => pick(i)} disabled={!active}
              style={{ aspectRatio: "1", borderRadius: 12, border: "1px solid var(--border)", display: "grid", placeItems: "center", fontSize: 24,
                background: c === "gem" ? "var(--win-soft)" : c === "mine" ? "var(--loss-soft)" : c === "mine-rev" ? "rgba(255,255,255,0.03)" : "var(--bg-3)",
                borderColor: c === "gem" ? "oklch(0.78 0.13 158 / 0.5)" : c === "mine" ? "oklch(0.68 0.18 22 / 0.6)" : "var(--border)",
                transform: c ? "scale(1)" : "scale(1)", transition: "all .15s var(--ease-spring)", opacity: !active && !c ? 0.5 : 1 }}>
              {c === "gem" ? "💎" : (c === "mine" || c === "mine-rev") ? "💣" : ""}
            </button>
          ))}
        </div>
      </Card>

      {!active && (
        <React.Fragment>
          <div className="section-title"><h2 style={{ fontSize: 15 }}>Mines</h2><span className="mono sec">{mines}</span></div>
          <div className="chip-row">{[1, 3, 5, 10].map((m) => <Chip key={m} active={mines === m} onClick={() => setMines(m)}>{m}</Chip>)}</div>
        </React.Fragment>
      )}
      <div style={{ marginTop: 14 }}><AmountField label="Bet" value={bet} onChange={setBet} unit={ctx.cur.code} chips={["½", "2×", "Max"]} onChip={(c) => setBet(c === "Max" ? String(ctx.balance) : c === "½" ? String(+(n / 2).toFixed(2)) : String(+(n * 2).toFixed(2)))} /></div>
      <MainButton config={mb} />
    </div>
  );
}

/* ===================== DICE ===================== */
function Dice({ ctx }) {
  const [target, setTarget] = useStateG(50);
  const [over, setOver] = useStateG(true);
  const [bet, setBet] = useStateG("25");
  const [roll, setRoll] = useStateG(null);
  const [rolling, setRolling] = useStateG(false);
  const [won, setWon] = useStateG(null);

  const n = parseFloat(bet) || 0;
  const chance = over ? (100 - target) : target;
  const mult = chance > 0 ? (99 / chance) : 0;

  function doRoll() {
    if (rolling || n > ctx.balance) return;
    setRolling(true); setWon(null); ctx.setBalance((b) => b - n);
    const final = Math.round(Math.random() * 1000) / 10;
    let i = 0; const iv = setInterval(() => { setRoll(Math.round(Math.random() * 1000) / 10); if (++i > 12) { clearInterval(iv); finish(final); } }, 45);
  }
  function finish(final) {
    setRoll(final); setRolling(false);
    const win = over ? final > target : final < target;
    if (win) { const w = n * mult; ctx.setBalance((b) => b + w); setWon(true); ctx.toast(`Rolled ${final.toFixed(2)} · +${ctx.fmtBalNum(w)}`, "win"); }
    else { setWon(false); ctx.toast(`Rolled ${final.toFixed(2)} · lost`, "loss"); }
  }

  const pct = target;
  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop ctx={ctx} title="Dice" sub="Roll over or under" />
      <Card pad>
        <div style={{ textAlign: "center", marginBottom: 18 }}>
          <div className="mono" style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: 52, letterSpacing: "-0.02em", color: roll == null ? "var(--text-muted)" : won === true ? "var(--win)" : won === false ? "var(--loss)" : "var(--text-pri)", transition: "color .2s" }}>
            {roll == null ? "00.00" : roll.toFixed(2)}
          </div>
        </div>
        {/* slider track */}
        <div style={{ position: "relative", height: 38, marginBottom: 6 }}>
          <div style={{ position: "absolute", top: 14, left: 0, right: 0, height: 10, borderRadius: 9, background: "var(--bg-3)", overflow: "hidden" }}>
            <div style={{ position: "absolute", top: 0, bottom: 0, left: over ? `${pct}%` : 0, right: over ? 0 : `${100 - pct}%`, background: "var(--win-soft)" }} />
            <div style={{ position: "absolute", top: 0, bottom: 0, left: over ? 0 : `${pct}%`, right: over ? `${100 - pct}%` : 0, background: "var(--loss-soft)" }} />
          </div>
          <input type="range" min="2" max="98" value={target} onChange={(e) => setTarget(+e.target.value)}
            style={{ position: "absolute", top: 8, left: 0, width: "100%", margin: 0, accentColor: "var(--gold)", height: 22 }} />
        </div>
        <div className="row-between mono" style={{ fontSize: 11, color: "var(--text-muted)" }}><span>0</span><span style={{ color: "var(--gold-text)", fontWeight: 700 }}>Target {target}</span><span>100</span></div>
      </Card>

      <div className="flex" style={{ gap: 10, marginTop: 12 }}>
        <Seg options={[{ v: "under", label: "Roll Under" }, { v: "over", label: "Roll Over" }]} value={over ? "over" : "under"} onChange={(v) => setOver(v === "over")} />
      </div>
      <div className="readout" style={{ marginTop: 12 }}>
        <div className="ro"><div className="k">Multiplier</div><div className="v mono">{fmt.mult(mult)}</div></div>
        <div className="ro"><div className="k">Win chance</div><div className="v mono">{chance.toFixed(0)}%</div></div>
        <div className="ro"><div className="k">Payout</div><div className="v mono win">{ctx.fmtBalNum(n * mult)}</div></div>
      </div>
      <div style={{ marginTop: 12 }}><AmountField label="Bet" value={bet} onChange={setBet} unit={ctx.cur.code} chips={["½", "2×", "Max"]} onChip={(c) => setBet(c === "Max" ? String(ctx.balance) : c === "½" ? String(+(n / 2).toFixed(2)) : String(+(n * 2).toFixed(2)))} /></div>
      <MainButton config={{ label: rolling ? "Rolling…" : "Roll dice", sub: rolling ? null : ctx.fmtBalNum(n), icon: "dice", loading: rolling, disabled: n > ctx.balance, onClick: doRoll }} />
    </div>
  );
}

/* ===================== PLINKO ===================== */
const PLINKO_MULTS = {
  low:  [5.6, 2.1, 1.3, 1.0, 0.7, 0.5, 0.7, 1.0, 1.3, 2.1, 5.6],
  med:  [13, 3, 1.4, 0.8, 0.4, 0.3, 0.4, 0.8, 1.4, 3, 13],
  high: [29, 4, 1.5, 0.4, 0.2, 0.2, 0.2, 0.4, 1.5, 4, 29],
};
function Plinko({ ctx }) {
  const ROWS = 10;
  const [risk, setRisk] = useStateG("med");
  const [bet, setBet] = useStateG("25");
  const [ball, setBall] = useStateG(null);   // {col, row} during fall
  const [landed, setLanded] = useStateG(null); // bucket index
  const [dropping, setDropping] = useStateG(false);
  const mults = PLINKO_MULTS[risk];
  const n = parseFloat(bet) || 0;

  function drop() {
    if (dropping || n > ctx.balance) return;
    setDropping(true); setLanded(null); ctx.setBalance((b) => b - n);
    let col = 0, row = 0;
    setBall({ col: 0, row: 0 });
    const iv = setInterval(() => {
      row++; if (Math.random() > 0.5) col++;
      if (row >= ROWS) { clearInterval(iv); const bucket = col; setBall(null); finish(bucket); }
      else setBall({ col, row });
    }, 90);
  }
  function finish(bucket) {
    setLanded(bucket); setDropping(false);
    const m = mults[bucket]; const w = n * m;
    ctx.setBalance((b) => b + w);
    ctx.toast(`${fmt.mult(m)} · ${m >= 1 ? "+" : ""}${ctx.fmtBalNum(w)}`, m >= 1 ? "win" : "loss");
  }

  return (
    <div className="tg-page has-mainbtn fade-in">
      <GameTop ctx={ctx} title="Plinko" sub="Drop & multiply" />
      <Card pad style={{ position: "relative" }}>
        {/* peg field */}
        <div style={{ position: "relative", height: 196 }}>
          {Array.from({ length: ROWS }).map((_, r) => (
            <div key={r} style={{ position: "absolute", top: `${(r / (ROWS - 1)) * 88}%`, left: "50%", transform: "translateX(-50%)", display: "flex", gap: 16 }}>
              {Array.from({ length: r + 2 }).map((_, c) => {
                const isBall = ball && ball.row === r && ball.col === c;
                return <span key={c} style={{ width: 7, height: 7, borderRadius: 9, background: isBall ? "transparent" : "var(--border-strong)", position: "relative" }}>
                  {isBall && <span style={{ position: "absolute", inset: -5, borderRadius: 9, background: "var(--gold-bright)", boxShadow: "var(--glow-gold)" }} />}
                </span>;
              })}
            </div>
          ))}
        </div>
        {/* buckets */}
        <div className="flex" style={{ gap: 3, marginTop: 4 }}>
          {mults.map((m, i) => (
            <div key={i} style={{ flex: 1, textAlign: "center", padding: "6px 0", borderRadius: 7, fontSize: 10, fontWeight: 800, fontFamily: "var(--font-mono)",
              background: landed === i ? "var(--gold)" : m >= 5 ? "var(--loss-soft)" : m >= 1 ? "var(--bg-4)" : "var(--bg-3)",
              color: landed === i ? "#0a0d12" : m >= 5 ? "var(--loss)" : m >= 1 ? "var(--text-pri)" : "var(--text-muted)",
              transition: "all .2s", transform: landed === i ? "translateY(-3px)" : "none" }}>{m}×</div>
          ))}
        </div>
      </Card>

      <div className="section-title"><h2 style={{ fontSize: 15 }}>Risk</h2></div>
      <Seg options={[{ v: "low", label: "Low" }, { v: "med", label: "Medium" }, { v: "high", label: "High" }]} value={risk} onChange={setRisk} />
      <div style={{ marginTop: 14 }}><AmountField label="Bet" value={bet} onChange={setBet} unit={ctx.cur.code} chips={["½", "2×", "Max"]} onChip={(c) => setBet(c === "Max" ? String(ctx.balance) : c === "½" ? String(+(n / 2).toFixed(2)) : String(+(n * 2).toFixed(2)))} /></div>
      <MainButton config={{ label: dropping ? "Dropping…" : "Drop ball", sub: dropping ? null : ctx.fmtBalNum(n), icon: "bolt", loading: dropping, disabled: n > ctx.balance, onClick: drop }} />
    </div>
  );
}

Object.assign(window, { Mines, Dice, Plinko, GameTop });
