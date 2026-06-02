/* ============================================================
   AURUM — shared UI primitives
   exports: Btn, Pill, Chip, Card, Sheet, Toasts(host), Skeleton,
            Seg, Switch, Avatar, AmountField, Readout, FairBadge,
            ScreenHeader, EmptyState
   ============================================================ */
const { useState, useEffect, useRef, useCallback } = React;

function Btn({ variant = "gold", size, block, children, className = "", ...rest }) {
  const cls = ["btn", `btn-${variant}`, size === "sm" ? "btn-sm" : "", block ? "btn-block" : "", className].filter(Boolean).join(" ");
  return <button className={cls} {...rest}>{children}</button>;
}

function Pill({ tone = "muted", live, children, style }) {
  return <span className={`pill pill-${tone} ${live ? "pill-live" : ""}`} style={style}>{(live || tone === "win" || tone === "loss") && <span className="dot" />}{children}</span>;
}

function Chip({ active, children, onClick, style }) {
  return <button className={`chip ${active ? "is-active" : ""}`} onClick={onClick} style={style}>{children}</button>;
}

function Card({ pad, className = "", children, style }) {
  return <div className={`card ${pad ? "card-pad" : ""} ${className}`} style={style}>{children}</div>;
}

function Avatar({ name, size = 28, style }) {
  const ch = (name || "?").replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "?";
  return <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.4, ...style }}>{ch}</div>;
}

function Seg({ options, value, onChange }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.v} className={value === o.v ? "on" : ""} onClick={() => onChange(o.v)}>{o.label}</button>
      ))}
    </div>
  );
}

function Switch({ on, onChange }) {
  return <button className={`switch ${on ? "on" : ""}`} onClick={() => onChange(!on)} aria-pressed={on} />;
}

function Skeleton({ w = "100%", h = 14, r, style }) {
  return <div className="skel" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

/* provably-fair trust badge — recurring motif */
function FairBadge({ onClick, small }) {
  return (
    <button className="pill pill-info" onClick={onClick}
      style={{ height: small ? 22 : 26, cursor: "pointer" }}>
      <Icon name="shield" size={small ? 12 : 14} stroke={2} />
      Provably Fair
    </button>
  );
}

/* bottom sheet */
function Sheet({ open, onClose, title, children, footer }) {
  if (!open) return null;
  return (
    <React.Fragment>
      <div className="sheet-scrim" onClick={onClose} />
      <div className="sheet noscroll" role="dialog">
        <div className="sheet-grip" />
        {title && (
          <div className="row-between" style={{ marginBottom: 14 }}>
            <h3 className="sheet-title">{title}</h3>
            <button className="tg-iconbtn" onClick={onClose}><Icon name="close" size={20} /></button>
          </div>
        )}
        {children}
        {footer}
      </div>
    </React.Fragment>
  );
}

/* toast host driven by a list + dismiss */
function ToastHost({ toasts }) {
  return (
    <div className="toast-host">
      {toasts.map((t) => (
        <div key={t.id} className="toast" style={t.tone === "loss" ? { borderColor: "oklch(0.68 0.18 22 / 0.5)" } : t.tone === "win" ? { borderColor: "oklch(0.78 0.13 158 / 0.5)" } : {}}>
          <Icon name={t.tone === "loss" ? "warn" : t.tone === "win" ? "check" : "info"} size={18}
            style={{ color: t.tone === "loss" ? "var(--loss)" : t.tone === "win" ? "var(--win)" : "var(--gold-text)", flex: "0 0 auto" }} />
          <span style={{ flex: 1 }}>{t.msg}</span>
        </div>
      ))}
    </div>
  );
}

/* amount field with currency-aware display */
function AmountField({ label, value, onChange, unit = "USDT", chips, onChip, max }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="field">
        <div className="flabel">{label}</div>
        <div className="finput">
          <input inputMode="decimal" value={value}
            onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))} />
          <span className="unit">{unit}</span>
        </div>
      </div>
      {chips && (
        <div className="chip-row">
          {chips.map((c) => <Chip key={c} onClick={() => onChip(c)}>{c}</Chip>)}
        </div>
      )}
    </div>
  );
}

function Readout({ items }) {
  return (
    <div className="readout">
      {items.map((it) => (
        <div className="ro" key={it.k}>
          <div className="k">{it.k}</div>
          <div className={`v ${it.win ? "win" : ""}`}>{it.v}</div>
        </div>
      ))}
    </div>
  );
}

function ScreenHeader({ title, sub, onBack, right }) {
  return (
    <div className="row-between" style={{ padding: "8px 0 14px" }}>
      <div className="center" style={{ gap: 10 }}>
        {onBack && <button className="tg-iconbtn" onClick={onBack} style={{ marginLeft: -6 }}><Icon name="chevL" size={22} /></button>}
        <div>
          <div style={{ fontWeight: 700, fontSize: "var(--t-h2)", letterSpacing: "-0.01em" }}>{title}</div>
          {sub && <div className="muted" style={{ fontSize: "var(--t-xs)", marginTop: 1 }}>{sub}</div>}
        </div>
      </div>
      {right}
    </div>
  );
}

function EmptyState({ icon = "clock", title, body }) {
  return (
    <div className="empty">
      <div className="ic"><Icon name={icon} size={34} /></div>
      <div style={{ fontWeight: 700, color: "var(--text-sec)", marginBottom: 4 }}>{title}</div>
      {body && <div style={{ fontSize: "var(--t-sm)" }}>{body}</div>}
    </div>
  );
}

Object.assign(window, {
  Btn, Pill, Chip, Card, Avatar, Seg, Switch, Skeleton, FairBadge,
  Sheet, ToastHost, AmountField, Readout, ScreenHeader, EmptyState,
});
