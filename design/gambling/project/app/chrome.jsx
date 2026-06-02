/* ============================================================
   AURUM — Telegram chrome: status bar, header, MainButton, tab bar
   exports: TgStatusBar, TgHeader, MainButton, TabBar, Logo
   ============================================================ */

function Logo({ size = 26 }) {
  return (
    <div style={{
      width: size, height: size, borderRadius: 8,
      background: "var(--grad-gold)", display: "grid", placeItems: "center",
      boxShadow: "var(--glow-gold)", flex: "0 0 auto",
    }}>
      <span style={{ fontFamily: "var(--font-display)", fontWeight: 800, color: "#0a0d12", fontSize: size * 0.56, lineHeight: 1 }}>A</span>
    </div>
  );
}

function TgStatusBar() {
  return (
    <div className="tg-status">
      <span className="mono" style={{ fontWeight: 700 }}>9:41</span>
      <div className="sb-right">
        {/* signal */}
        <svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor"><rect x="0" y="7" width="3" height="4" rx="1"/><rect x="4.5" y="5" width="3" height="6" rx="1"/><rect x="9" y="2.5" width="3" height="8.5" rx="1"/><rect x="13.5" y="0" width="3" height="11" rx="1" opacity="0.4"/></svg>
        {/* wifi */}
        <svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor"><path d="M8 2.2c2.3 0 4.4.9 6 2.4l-1.4 1.5A6.6 6.6 0 0 0 8 4.3 6.6 6.6 0 0 0 3.4 6L2 4.6A8.8 8.8 0 0 1 8 2.2Z"/><path d="M8 6.1c1.2 0 2.3.5 3.1 1.3L8 10.6 4.9 7.4A4.4 4.4 0 0 1 8 6.1Z"/></svg>
        {/* battery */}
        <svg width="25" height="12" viewBox="0 0 25 12" fill="none"><rect x="0.5" y="0.5" width="21" height="11" rx="3" stroke="currentColor" opacity="0.4"/><rect x="2" y="2" width="16" height="8" rx="1.5" fill="currentColor"/><rect x="23" y="3.5" width="1.5" height="5" rx="0.75" fill="currentColor" opacity="0.5"/></svg>
      </div>
    </div>
  );
}

function TgHeader({ onMenu, onClose, balancePill }) {
  return (
    <div className="tg-header">
      <div className="tg-title">
        <Logo size={28} />
        <div style={{ minWidth: 0 }}>
          <div className="nm">AURUM</div>
          <div className="sub">mini app · bot</div>
        </div>
      </div>
      <div className="center" style={{ gap: 4 }}>
        {balancePill}
        <button className="tg-iconbtn" onClick={onMenu} aria-label="menu">
          <div className="tg-dots">
            <span style={{ width: 4, height: 4, borderRadius: 9, background: "currentColor" }} />
            <span style={{ width: 4, height: 4, borderRadius: 9, background: "currentColor" }} />
            <span style={{ width: 4, height: 4, borderRadius: 9, background: "currentColor" }} />
          </div>
        </button>
        <button className="tg-iconbtn" onClick={onClose} aria-label="close"><Icon name="close" size={20} /></button>
      </div>
    </div>
  );
}

/* Telegram native bottom MainButton. config: {label, sub, tone, disabled, loading, icon, onClick} */
function MainButton({ config }) {
  if (!config) return null;
  const { label, sub, tone, disabled, loading, icon, onClick } = config;
  const cls = ["tg-mainbtn", tone === "win" ? "is-win" : tone === "loss" ? "is-loss" : "", disabled ? "is-disabled" : ""].filter(Boolean).join(" ");
  return (
    <div className="tg-mainbtn-wrap">
      <button className={cls} onClick={disabled ? undefined : onClick}>
        {loading ? <span className="spinner" /> : icon ? <Icon name={icon} size={20} stroke={2.2} /> : null}
        <span>{label}</span>
        {sub && <span className="mb-sub">· {sub}</span>}
      </button>
    </div>
  );
}

function TabBar({ tab, onTab }) {
  const tabs = [
    { id: "lobby", icon: "home", label: "Lobby" },
    { id: "games", icon: "grid", label: "Games" },
    { id: "wallet", icon: "wallet", label: "Wallet" },
    { id: "profile", icon: "user", label: "Profile" },
  ];
  return (
    <div className="tabbar">
      {tabs.map((t) => (
        <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => onTab(t.id)}>
          <Icon name={t.icon} size={22} stroke={tab === t.id ? 2.1 : 1.8} />
          {t.label}
        </button>
      ))}
    </div>
  );
}

Object.assign(window, { Logo, TgStatusBar, TgHeader, MainButton, TabBar });
