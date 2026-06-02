/* ============================================================
   AURUM — Profile / Responsible-gaming center
   ============================================================ */
const { useState: useStateP } = React;

function StatTile({ k, v, tone }) {
  return (
    <div className="card card-pad" style={{ flex: 1, textAlign: "center", padding: "13px 8px" }}>
      <div className="mono" style={{ fontWeight: 800, fontSize: 19, color: tone || "var(--text-pri)" }}>{v}</div>
      <div className="muted" style={{ fontSize: 11, marginTop: 3 }}>{k}</div>
    </div>
  );
}

function LimitRow({ ic, title, sub, value, on, onToggle, danger }) {
  return (
    <div className="li tx-row" style={{ alignItems: "center" }}>
      <div className="tx-ic" style={{ background: danger ? "var(--loss-soft)" : "var(--bg-3)" }}><Icon name={ic} size={19} style={{ color: danger ? "var(--loss)" : "var(--gold-text)" }} /></div>
      <div className="tx-main">
        <div className="t1">{title}</div>
        <div className="t2">{sub}</div>
      </div>
      {value ? <span className="mono sec" style={{ fontWeight: 700, fontSize: 13 }}>{value}</span> : <Switch on={on} onChange={onToggle} />}
    </div>
  );
}

function Profile({ ctx }) {
  const [depLimit, setDepLimit] = useStateP(true);
  const [lossLimit, setLossLimit] = useStateP(false);
  const [reality, setReality] = useStateP(true);
  const [excluded, setExcluded] = useStateP(false);
  const [copied, setCopied] = useStateP(false);

  if (excluded) {
    return (
      <div className="tg-page fade-in">
        <ScreenHeader title="Profile" />
        <Card pad style={{ textAlign: "center", padding: "30px 20px" }}>
          <div style={{ width: 70, height: 70, borderRadius: 20, margin: "0 auto 18px", background: "var(--loss-soft)", display: "grid", placeItems: "center" }}><Icon name="lock" size={32} style={{ color: "var(--loss)" }} /></div>
          <h2 style={{ margin: "0 0 8px", fontSize: 20 }}>Account self-excluded</h2>
          <p className="sec" style={{ fontSize: 14, lineHeight: 1.55, margin: "0 auto 20px", maxWidth: 280 }}>Play is paused until <b className="mono" style={{ color: "var(--text-pri)" }}>Jun 30, 2026</b>. Betting is disabled. You can still withdraw your balance.</p>
          <Btn variant="ghost" block onClick={() => setExcluded(false)}>Withdraw remaining balance</Btn>
          <p className="muted" style={{ fontSize: 11, marginTop: 16 }}>Need help now? Contact a support line — link in menu.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="tg-page fade-in">
      <ScreenHeader title="Profile" right={<button className="tg-iconbtn" onClick={() => ctx.openSheet("menu")}><Icon name="settings" size={20} /></button>} />

      {/* identity */}
      <div className="center" style={{ gap: 14 }}>
        <Avatar name="aria_w" size={58} style={{ fontSize: 22 }} />
        <div style={{ flex: 1 }}>
          <div className="center" style={{ gap: 8 }}><span style={{ fontWeight: 800, fontSize: 19 }}>aria_w</span><Pill tone="gold">VIP · Gold</Pill></div>
          <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>Member since 2024 · Verified</div>
        </div>
      </div>

      {/* stats */}
      <div className="flex" style={{ gap: 10, marginTop: 18 }}>
        <StatTile k="Wagered" v={fmt.usdt(76400, 0)} />
        <StatTile k="Net profit" v={"+" + fmt.usdt(8200, 0)} tone="var(--win)" />
        <StatTile k="Win rate" v="51.4%" />
      </div>

      {/* VIP progress */}
      <Card pad style={{ marginTop: 12 }}>
        <div className="row-between" style={{ marginBottom: 9 }}><span style={{ fontWeight: 700, fontSize: 14 }}>Progress to Platinum</span><span className="mono sec" style={{ fontSize: 12 }}>76.4k / 100k</span></div>
        <div style={{ height: 8, borderRadius: 9, background: "var(--bg-3)", overflow: "hidden" }}><div style={{ width: "76%", height: "100%", background: "var(--grad-gold)", boxShadow: "var(--glow-gold)" }} /></div>
      </Card>

      {/* referral */}
      <div className="section-title"><h2>Refer & earn</h2></div>
      <Card pad style={{ background: "radial-gradient(120% 120% at 100% 0%, rgba(212,175,55,0.16), var(--bg-2) 60%)" }}>
        <div className="center" style={{ gap: 11 }}>
          <div style={{ width: 40, height: 40, borderRadius: 11, background: "var(--gold-text)", display: "grid", placeItems: "center" }}><Icon name="gift" size={22} style={{ color: "#0a0d12" }} /></div>
          <div style={{ flex: 1 }}><div style={{ fontWeight: 700 }}>Earn 25% of the house edge</div><div className="muted" style={{ fontSize: 12 }}>from everyone you invite, forever</div></div>
        </div>
        <button className="field center" onClick={() => { setCopied(true); ctx.toast("Referral link copied", "info"); setTimeout(() => setCopied(false), 1500); }} style={{ justifyContent: "space-between", width: "100%", marginTop: 12 }}>
          <span className="mono" style={{ fontSize: 13 }}>t.me/aurum_bot?start=aria_w</span>
          <Icon name={copied ? "check" : "copy"} size={18} style={{ color: copied ? "var(--win)" : "var(--gold-text)" }} />
        </button>
      </Card>

      {/* responsible gaming */}
      <div className="section-title"><h2>Responsible gaming</h2><span className="verified-stamp" style={{ color: "var(--text-muted)", fontSize: 11 }}><Icon name="shield" size={13} />Always on</span></div>
      <Card style={{ padding: "2px 14px" }}>
        <div className="list">
          <LimitRow ic="wallet" title="Daily deposit limit" sub={depLimit ? "Capped at 500 USDT / day" : "No limit set"} on={depLimit} onToggle={setDepLimit} />
          <LimitRow ic="trend" title="Loss limit" sub={lossLimit ? "Capped at 200 USDT / day" : "No limit set"} on={lossLimit} onToggle={setLossLimit} />
          <LimitRow ic="clock" title="Reality check" sub={reality ? "Reminder every 60 min" : "Off"} on={reality} onToggle={setReality} />
          <LimitRow ic="info" title="Session time today" sub="Across all games" value="1h 12m" />
        </div>
      </Card>

      <Card style={{ padding: "2px 14px", marginTop: 12, borderColor: "var(--border-gold)" }}>
        <button className="li tx-row" onClick={() => setExcluded(true)} style={{ width: "100%", textAlign: "left" }}>
          <div className="tx-ic" style={{ background: "var(--loss-soft)" }}><Icon name="lock" size={19} style={{ color: "var(--loss)" }} /></div>
          <div className="tx-main"><div className="t1" style={{ color: "var(--loss)" }}>Self-exclude</div><div className="t2">Pause your account for 30 days or more</div></div>
          <Icon name="chevR" size={18} className="muted" />
        </button>
      </Card>

      <p className="muted" style={{ fontSize: 11, textAlign: "center", marginTop: 20, lineHeight: 1.5 }}>Gambling can be addictive. 18+ only.<br />If it stops being fun, take a break.</p>
    </div>
  );
}

Object.assign(window, { Profile, StatTile, LimitRow });
