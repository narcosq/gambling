/* AURUM precompiled bundle — do not edit; regenerate from app/*.jsx */

;(function(){
/* BEGIN USAGE */
// tweaks-panel.jsx
// Reusable Tweaks shell + form-control helpers.
// Exports (to window): useTweaks, TweaksPanel, TweakSection, TweakRow, TweakSlider,
//   TweakToggle, TweakRadio, TweakSelect, TweakText, TweakNumber, TweakColor, TweakButton.
//
// Owns the host protocol (listens for __activate_edit_mode / __deactivate_edit_mode,
// posts __edit_mode_available / __edit_mode_set_keys / __edit_mode_dismissed) so
// individual prototypes don't re-roll it. Ships a consistent set of controls so you
// don't hand-draw <input type="range">, segmented radios, steppers, etc.
//
// Usage (in an HTML file that loads React + Babel):
//
//   const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
//     "primaryColor": "#D97757",
//     "palette": ["#D97757", "#29261b", "#f6f4ef"],
//     "fontSize": 16,
//     "density": "regular",
//     "dark": false
//   }/*EDITMODE-END*/;
//
//   function App() {
//     const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
//     return (
//       <div style={{ fontSize: t.fontSize, color: t.primaryColor }}>
//         Hello
//         <TweaksPanel>
//           <TweakSection label="Typography" />
//           <TweakSlider label="Font size" value={t.fontSize} min={10} max={32} unit="px"
//                        onChange={(v) => setTweak('fontSize', v)} />
//           <TweakRadio  label="Density" value={t.density}
//                        options={['compact', 'regular', 'comfy']}
//                        onChange={(v) => setTweak('density', v)} />
//           <TweakSection label="Theme" />
//           <TweakColor  label="Primary" value={t.primaryColor}
//                        options={['#D97757', '#2A6FDB', '#1F8A5B', '#7A5AE0']}
//                        onChange={(v) => setTweak('primaryColor', v)} />
//           <TweakColor  label="Palette" value={t.palette}
//                        options={[['#D97757', '#29261b', '#f6f4ef'],
//                                  ['#475569', '#0f172a', '#f1f5f9']]}
//                        onChange={(v) => setTweak('palette', v)} />
//           <TweakToggle label="Dark mode" value={t.dark}
//                        onChange={(v) => setTweak('dark', v)} />
//         </TweaksPanel>
//       </div>
//     );
//   }
//
// TweakRadio is the segmented control for 2–3 short options (auto-falls-back to
// TweakSelect past ~16/~10 chars per label); reach for TweakSelect directly when
// options are many or long. For color tweaks always curate 3-4 options rather than
// a free picker; an option can also be a whole 2–5 color palette (the stored value
// is the array). The Tweak* controls are a floor, not a ceiling — build custom
// controls inside the panel if a tweak calls for UI they don't cover.
/* END USAGE */
// ─────────────────────────────────────────────────────────────────────────────

const __TWEAKS_STYLE = `
  .twk-panel{position:fixed;right:16px;bottom:16px;z-index:2147483646;width:280px;
    max-height:calc(100vh - 32px);display:flex;flex-direction:column;
    transform:scale(var(--dc-inv-zoom,1));transform-origin:bottom right;
    background:rgba(250,249,247,.78);color:#29261b;
    -webkit-backdrop-filter:blur(24px) saturate(160%);backdrop-filter:blur(24px) saturate(160%);
    border:.5px solid rgba(255,255,255,.6);border-radius:14px;
    box-shadow:0 1px 0 rgba(255,255,255,.5) inset,0 12px 40px rgba(0,0,0,.18);
    font:11.5px/1.4 ui-sans-serif,system-ui,-apple-system,sans-serif;overflow:hidden}
  .twk-hd{display:flex;align-items:center;justify-content:space-between;
    padding:10px 8px 10px 14px;cursor:move;user-select:none}
  .twk-hd b{font-size:12px;font-weight:600;letter-spacing:.01em}
  .twk-x{appearance:none;border:0;background:transparent;color:rgba(41,38,27,.55);
    width:22px;height:22px;border-radius:6px;cursor:default;font-size:13px;line-height:1}
  .twk-x:hover{background:rgba(0,0,0,.06);color:#29261b}
  .twk-body{padding:2px 14px 14px;display:flex;flex-direction:column;gap:10px;
    overflow-y:auto;overflow-x:hidden;min-height:0;
    scrollbar-width:thin;scrollbar-color:rgba(0,0,0,.15) transparent}
  .twk-body::-webkit-scrollbar{width:8px}
  .twk-body::-webkit-scrollbar-track{background:transparent;margin:2px}
  .twk-body::-webkit-scrollbar-thumb{background:rgba(0,0,0,.15);border-radius:4px;
    border:2px solid transparent;background-clip:content-box}
  .twk-body::-webkit-scrollbar-thumb:hover{background:rgba(0,0,0,.25);
    border:2px solid transparent;background-clip:content-box}
  .twk-row{display:flex;flex-direction:column;gap:5px}
  .twk-row-h{flex-direction:row;align-items:center;justify-content:space-between;gap:10px}
  .twk-lbl{display:flex;justify-content:space-between;align-items:baseline;
    color:rgba(41,38,27,.72)}
  .twk-lbl>span:first-child{font-weight:500}
  .twk-val{color:rgba(41,38,27,.5);font-variant-numeric:tabular-nums}

  .twk-sect{font-size:10px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;
    color:rgba(41,38,27,.45);padding:10px 0 0}
  .twk-sect:first-child{padding-top:0}

  .twk-field{appearance:none;box-sizing:border-box;width:100%;min-width:0;height:26px;padding:0 8px;
    border:.5px solid rgba(0,0,0,.1);border-radius:7px;
    background:rgba(255,255,255,.6);color:inherit;font:inherit;outline:none}
  .twk-field:focus{border-color:rgba(0,0,0,.25);background:rgba(255,255,255,.85)}
  select.twk-field{padding-right:22px;
    background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'><path fill='rgba(0,0,0,.5)' d='M0 0h10L5 6z'/></svg>");
    background-repeat:no-repeat;background-position:right 8px center}

  .twk-slider{appearance:none;-webkit-appearance:none;width:100%;height:4px;margin:6px 0;
    border-radius:999px;background:rgba(0,0,0,.12);outline:none}
  .twk-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;
    width:14px;height:14px;border-radius:50%;background:#fff;
    border:.5px solid rgba(0,0,0,.12);box-shadow:0 1px 3px rgba(0,0,0,.2);cursor:default}
  .twk-slider::-moz-range-thumb{width:14px;height:14px;border-radius:50%;
    background:#fff;border:.5px solid rgba(0,0,0,.12);box-shadow:0 1px 3px rgba(0,0,0,.2);cursor:default}

  .twk-seg{position:relative;display:flex;padding:2px;border-radius:8px;
    background:rgba(0,0,0,.06);user-select:none}
  .twk-seg-thumb{position:absolute;top:2px;bottom:2px;border-radius:6px;
    background:rgba(255,255,255,.9);box-shadow:0 1px 2px rgba(0,0,0,.12);
    transition:left .15s cubic-bezier(.3,.7,.4,1),width .15s}
  .twk-seg.dragging .twk-seg-thumb{transition:none}
  .twk-seg button{appearance:none;position:relative;z-index:1;flex:1;border:0;
    background:transparent;color:inherit;font:inherit;font-weight:500;min-height:22px;
    border-radius:6px;cursor:default;padding:4px 6px;line-height:1.2;
    overflow-wrap:anywhere}

  .twk-toggle{position:relative;width:32px;height:18px;border:0;border-radius:999px;
    background:rgba(0,0,0,.15);transition:background .15s;cursor:default;padding:0}
  .twk-toggle[data-on="1"]{background:#34c759}
  .twk-toggle i{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;
    background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s}
  .twk-toggle[data-on="1"] i{transform:translateX(14px)}

  .twk-num{display:flex;align-items:center;box-sizing:border-box;min-width:0;height:26px;padding:0 0 0 8px;
    border:.5px solid rgba(0,0,0,.1);border-radius:7px;background:rgba(255,255,255,.6)}
  .twk-num-lbl{font-weight:500;color:rgba(41,38,27,.6);cursor:ew-resize;
    user-select:none;padding-right:8px}
  .twk-num input{flex:1;min-width:0;height:100%;border:0;background:transparent;
    font:inherit;font-variant-numeric:tabular-nums;text-align:right;padding:0 8px 0 0;
    outline:none;color:inherit;-moz-appearance:textfield}
  .twk-num input::-webkit-inner-spin-button,.twk-num input::-webkit-outer-spin-button{
    -webkit-appearance:none;margin:0}
  .twk-num-unit{padding-right:8px;color:rgba(41,38,27,.45)}

  .twk-btn{appearance:none;height:26px;padding:0 12px;border:0;border-radius:7px;
    background:rgba(0,0,0,.78);color:#fff;font:inherit;font-weight:500;cursor:default}
  .twk-btn:hover{background:rgba(0,0,0,.88)}
  .twk-btn.secondary{background:rgba(0,0,0,.06);color:inherit}
  .twk-btn.secondary:hover{background:rgba(0,0,0,.1)}

  .twk-swatch{appearance:none;-webkit-appearance:none;width:56px;height:22px;
    border:.5px solid rgba(0,0,0,.1);border-radius:6px;padding:0;cursor:default;
    background:transparent;flex-shrink:0}
  .twk-swatch::-webkit-color-swatch-wrapper{padding:0}
  .twk-swatch::-webkit-color-swatch{border:0;border-radius:5.5px}
  .twk-swatch::-moz-color-swatch{border:0;border-radius:5.5px}

  .twk-chips{display:flex;gap:6px}
  .twk-chip{position:relative;appearance:none;flex:1;min-width:0;height:46px;
    padding:0;border:0;border-radius:6px;overflow:hidden;cursor:default;
    box-shadow:0 0 0 .5px rgba(0,0,0,.12),0 1px 2px rgba(0,0,0,.06);
    transition:transform .12s cubic-bezier(.3,.7,.4,1),box-shadow .12s}
  .twk-chip:hover{transform:translateY(-1px);
    box-shadow:0 0 0 .5px rgba(0,0,0,.18),0 4px 10px rgba(0,0,0,.12)}
  .twk-chip[data-on="1"]{box-shadow:0 0 0 1.5px rgba(0,0,0,.85),
    0 2px 6px rgba(0,0,0,.15)}
  .twk-chip>span{position:absolute;top:0;bottom:0;right:0;width:34%;
    display:flex;flex-direction:column;box-shadow:-1px 0 0 rgba(0,0,0,.1)}
  .twk-chip>span>i{flex:1;box-shadow:0 -1px 0 rgba(0,0,0,.1)}
  .twk-chip>span>i:first-child{box-shadow:none}
  .twk-chip svg{position:absolute;top:6px;left:6px;width:13px;height:13px;
    filter:drop-shadow(0 1px 1px rgba(0,0,0,.3))}
`;

// ── useTweaks ───────────────────────────────────────────────────────────────
// Single source of truth for tweak values. setTweak persists via the host
// (__edit_mode_set_keys → host rewrites the EDITMODE block on disk).
function useTweaks(defaults) {
  const [values, setValues] = React.useState(defaults);
  // Accepts either setTweak('key', value) or setTweak({ key: value, ... }) so a
  // useState-style call doesn't write a "[object Object]" key into the persisted
  // JSON block.
  const setTweak = React.useCallback((keyOrEdits, val) => {
    const edits = typeof keyOrEdits === 'object' && keyOrEdits !== null ? keyOrEdits : {
      [keyOrEdits]: val
    };
    setValues(prev => ({
      ...prev,
      ...edits
    }));
    window.parent.postMessage({
      type: '__edit_mode_set_keys',
      edits
    }, '*');
    // Same-window signal so in-page listeners (deck-stage rail thumbnails)
    // can react — the parent message only reaches the host, not peers.
    window.dispatchEvent(new CustomEvent('tweakchange', {
      detail: edits
    }));
  }, []);
  return [values, setTweak];
}

// ── TweaksPanel ─────────────────────────────────────────────────────────────
// Floating shell. Registers the protocol listener BEFORE announcing
// availability — if the announce ran first, the host's activate could land
// before our handler exists and the toolbar toggle would silently no-op.
// The close button posts __edit_mode_dismissed so the host's toolbar toggle
// flips off in lockstep; the host echoes __deactivate_edit_mode back which
// is what actually hides the panel.
function TweaksPanel({
  title = 'Tweaks',
  children
}) {
  const [open, setOpen] = React.useState(false);
  const dragRef = React.useRef(null);
  const offsetRef = React.useRef({
    x: 16,
    y: 16
  });
  const PAD = 16;
  const clampToViewport = React.useCallback(() => {
    const panel = dragRef.current;
    if (!panel) return;
    const w = panel.offsetWidth,
      h = panel.offsetHeight;
    const maxRight = Math.max(PAD, window.innerWidth - w - PAD);
    const maxBottom = Math.max(PAD, window.innerHeight - h - PAD);
    offsetRef.current = {
      x: Math.min(maxRight, Math.max(PAD, offsetRef.current.x)),
      y: Math.min(maxBottom, Math.max(PAD, offsetRef.current.y))
    };
    panel.style.right = offsetRef.current.x + 'px';
    panel.style.bottom = offsetRef.current.y + 'px';
  }, []);
  React.useEffect(() => {
    if (!open) return;
    clampToViewport();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', clampToViewport);
      return () => window.removeEventListener('resize', clampToViewport);
    }
    const ro = new ResizeObserver(clampToViewport);
    ro.observe(document.documentElement);
    return () => ro.disconnect();
  }, [open, clampToViewport]);
  React.useEffect(() => {
    const onMsg = e => {
      const t = e?.data?.type;
      if (t === '__activate_edit_mode') setOpen(true);else if (t === '__deactivate_edit_mode') setOpen(false);
    };
    window.addEventListener('message', onMsg);
    window.parent.postMessage({
      type: '__edit_mode_available'
    }, '*');
    return () => window.removeEventListener('message', onMsg);
  }, []);
  const dismiss = () => {
    setOpen(false);
    window.parent.postMessage({
      type: '__edit_mode_dismissed'
    }, '*');
  };
  const onDragStart = e => {
    const panel = dragRef.current;
    if (!panel) return;
    const r = panel.getBoundingClientRect();
    const sx = e.clientX,
      sy = e.clientY;
    const startRight = window.innerWidth - r.right;
    const startBottom = window.innerHeight - r.bottom;
    const move = ev => {
      offsetRef.current = {
        x: startRight - (ev.clientX - sx),
        y: startBottom - (ev.clientY - sy)
      };
      clampToViewport();
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  if (!open) return null;
  return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("style", null, __TWEAKS_STYLE), /*#__PURE__*/React.createElement("div", {
    ref: dragRef,
    className: "twk-panel",
    "data-omelette-chrome": "",
    style: {
      right: offsetRef.current.x,
      bottom: offsetRef.current.y
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "twk-hd",
    onMouseDown: onDragStart
  }, /*#__PURE__*/React.createElement("b", null, title), /*#__PURE__*/React.createElement("button", {
    className: "twk-x",
    "aria-label": "Close tweaks",
    onMouseDown: e => e.stopPropagation(),
    onClick: dismiss
  }, "\u2715")), /*#__PURE__*/React.createElement("div", {
    className: "twk-body"
  }, children)));
}

// ── Layout helpers ──────────────────────────────────────────────────────────

function TweakSection({
  label,
  children
}) {
  return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "twk-sect"
  }, label), children);
}
function TweakRow({
  label,
  value,
  children,
  inline = false
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: inline ? 'twk-row twk-row-h' : 'twk-row'
  }, /*#__PURE__*/React.createElement("div", {
    className: "twk-lbl"
  }, /*#__PURE__*/React.createElement("span", null, label), value != null && /*#__PURE__*/React.createElement("span", {
    className: "twk-val"
  }, value)), children);
}

// ── Controls ────────────────────────────────────────────────────────────────

function TweakSlider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  unit = '',
  onChange
}) {
  return /*#__PURE__*/React.createElement(TweakRow, {
    label: label,
    value: `${value}${unit}`
  }, /*#__PURE__*/React.createElement("input", {
    type: "range",
    className: "twk-slider",
    min: min,
    max: max,
    step: step,
    value: value,
    onChange: e => onChange(Number(e.target.value))
  }));
}
function TweakToggle({
  label,
  value,
  onChange
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "twk-row twk-row-h"
  }, /*#__PURE__*/React.createElement("div", {
    className: "twk-lbl"
  }, /*#__PURE__*/React.createElement("span", null, label)), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "twk-toggle",
    "data-on": value ? '1' : '0',
    role: "switch",
    "aria-checked": !!value,
    onClick: () => onChange(!value)
  }, /*#__PURE__*/React.createElement("i", null)));
}
function TweakRadio({
  label,
  value,
  options,
  onChange
}) {
  const trackRef = React.useRef(null);
  const [dragging, setDragging] = React.useState(false);
  // The active value is read by pointer-move handlers attached for the lifetime
  // of a drag — ref it so a stale closure doesn't fire onChange for every move.
  const valueRef = React.useRef(value);
  valueRef.current = value;

  // Segments wrap mid-word once per-segment width runs out. The track is
  // ~248px (280 panel − 28 body pad − 4 seg pad), each button loses 12px
  // to its own padding, and 11.5px system-ui averages ~6.3px/char — so 2
  // options fit ~16 chars each, 3 fit ~10. Past that (or >3 options), fall
  // back to a dropdown rather than wrap.
  const labelLen = o => String(typeof o === 'object' ? o.label : o).length;
  const maxLen = options.reduce((m, o) => Math.max(m, labelLen(o)), 0);
  const fitsAsSegments = maxLen <= ({
    2: 16,
    3: 10
  }[options.length] ?? 0);
  if (!fitsAsSegments) {
    // <select> emits strings — map back to the original option value so the
    // fallback stays type-preserving (numbers, booleans) like the segment path.
    const resolve = s => {
      const m = options.find(o => String(typeof o === 'object' ? o.value : o) === s);
      return m === undefined ? s : typeof m === 'object' ? m.value : m;
    };
    return /*#__PURE__*/React.createElement(TweakSelect, {
      label: label,
      value: value,
      options: options,
      onChange: s => onChange(resolve(s))
    });
  }
  const opts = options.map(o => typeof o === 'object' ? o : {
    value: o,
    label: o
  });
  const idx = Math.max(0, opts.findIndex(o => o.value === value));
  const n = opts.length;
  const segAt = clientX => {
    const r = trackRef.current.getBoundingClientRect();
    const inner = r.width - 4;
    const i = Math.floor((clientX - r.left - 2) / inner * n);
    return opts[Math.max(0, Math.min(n - 1, i))].value;
  };
  const onPointerDown = e => {
    setDragging(true);
    const v0 = segAt(e.clientX);
    if (v0 !== valueRef.current) onChange(v0);
    const move = ev => {
      if (!trackRef.current) return;
      const v = segAt(ev.clientX);
      if (v !== valueRef.current) onChange(v);
    };
    const up = () => {
      setDragging(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return /*#__PURE__*/React.createElement(TweakRow, {
    label: label
  }, /*#__PURE__*/React.createElement("div", {
    ref: trackRef,
    role: "radiogroup",
    onPointerDown: onPointerDown,
    className: dragging ? 'twk-seg dragging' : 'twk-seg'
  }, /*#__PURE__*/React.createElement("div", {
    className: "twk-seg-thumb",
    style: {
      left: `calc(2px + ${idx} * (100% - 4px) / ${n})`,
      width: `calc((100% - 4px) / ${n})`
    }
  }), opts.map(o => /*#__PURE__*/React.createElement("button", {
    key: o.value,
    type: "button",
    role: "radio",
    "aria-checked": o.value === value
  }, o.label))));
}
function TweakSelect({
  label,
  value,
  options,
  onChange
}) {
  return /*#__PURE__*/React.createElement(TweakRow, {
    label: label
  }, /*#__PURE__*/React.createElement("select", {
    className: "twk-field",
    value: value,
    onChange: e => onChange(e.target.value)
  }, options.map(o => {
    const v = typeof o === 'object' ? o.value : o;
    const l = typeof o === 'object' ? o.label : o;
    return /*#__PURE__*/React.createElement("option", {
      key: v,
      value: v
    }, l);
  })));
}
function TweakText({
  label,
  value,
  placeholder,
  onChange
}) {
  return /*#__PURE__*/React.createElement(TweakRow, {
    label: label
  }, /*#__PURE__*/React.createElement("input", {
    className: "twk-field",
    type: "text",
    value: value,
    placeholder: placeholder,
    onChange: e => onChange(e.target.value)
  }));
}
function TweakNumber({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange
}) {
  const clamp = n => {
    if (min != null && n < min) return min;
    if (max != null && n > max) return max;
    return n;
  };
  const startRef = React.useRef({
    x: 0,
    val: 0
  });
  const onScrubStart = e => {
    e.preventDefault();
    startRef.current = {
      x: e.clientX,
      val: value
    };
    const decimals = (String(step).split('.')[1] || '').length;
    const move = ev => {
      const dx = ev.clientX - startRef.current.x;
      const raw = startRef.current.val + dx * step;
      const snapped = Math.round(raw / step) * step;
      onChange(clamp(Number(snapped.toFixed(decimals))));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return /*#__PURE__*/React.createElement("div", {
    className: "twk-num"
  }, /*#__PURE__*/React.createElement("span", {
    className: "twk-num-lbl",
    onPointerDown: onScrubStart
  }, label), /*#__PURE__*/React.createElement("input", {
    type: "number",
    value: value,
    min: min,
    max: max,
    step: step,
    onChange: e => onChange(clamp(Number(e.target.value)))
  }), unit && /*#__PURE__*/React.createElement("span", {
    className: "twk-num-unit"
  }, unit));
}

// Relative-luminance contrast pick — checkmarks drawn over a swatch need to
// read on both #111 and #fafafa without per-option configuration. Hex input
// only (#rgb / #rrggbb); named or rgb()/hsl() colors fall through to "light".
function __twkIsLight(hex) {
  const h = String(hex).replace('#', '');
  const x = h.length === 3 ? h.replace(/./g, c => c + c) : h.padEnd(6, '0');
  const n = parseInt(x.slice(0, 6), 16);
  if (Number.isNaN(n)) return true;
  const r = n >> 16 & 255,
    g = n >> 8 & 255,
    b = n & 255;
  return r * 299 + g * 587 + b * 114 > 148000;
}
const __TwkCheck = ({
  light
}) => /*#__PURE__*/React.createElement("svg", {
  viewBox: "0 0 14 14",
  "aria-hidden": "true"
}, /*#__PURE__*/React.createElement("path", {
  d: "M3 7.2 5.8 10 11 4.2",
  fill: "none",
  strokeWidth: "2.2",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  stroke: light ? 'rgba(0,0,0,.78)' : '#fff'
}));

// TweakColor — curated color/palette picker. Each option is either a single
// hex string or an array of 1-5 hex strings; the card adapts — a lone color
// renders solid, a palette renders colors[0] as the hero (left ~2/3) with the
// rest stacked in a sharp column on the right. onChange emits the
// option in the shape it was passed (string stays string, array stays array).
// Without options it falls back to the native color input for back-compat.
function TweakColor({
  label,
  value,
  options,
  onChange
}) {
  if (!options || !options.length) {
    return /*#__PURE__*/React.createElement("div", {
      className: "twk-row twk-row-h"
    }, /*#__PURE__*/React.createElement("div", {
      className: "twk-lbl"
    }, /*#__PURE__*/React.createElement("span", null, label)), /*#__PURE__*/React.createElement("input", {
      type: "color",
      className: "twk-swatch",
      value: value,
      onChange: e => onChange(e.target.value)
    }));
  }
  // Native <input type=color> emits lowercase hex per the HTML spec, so
  // compare case-insensitively. String() guards JSON.stringify(undefined),
  // which returns the primitive undefined (no .toLowerCase).
  const key = o => String(JSON.stringify(o)).toLowerCase();
  const cur = key(value);
  return /*#__PURE__*/React.createElement(TweakRow, {
    label: label
  }, /*#__PURE__*/React.createElement("div", {
    className: "twk-chips",
    role: "radiogroup"
  }, options.map((o, i) => {
    const colors = Array.isArray(o) ? o : [o];
    const [hero, ...rest] = colors;
    const sup = rest.slice(0, 4);
    const on = key(o) === cur;
    return /*#__PURE__*/React.createElement("button", {
      key: i,
      type: "button",
      className: "twk-chip",
      role: "radio",
      "aria-checked": on,
      "data-on": on ? '1' : '0',
      "aria-label": colors.join(', '),
      title: colors.join(' · '),
      style: {
        background: hero
      },
      onClick: () => onChange(o)
    }, sup.length > 0 && /*#__PURE__*/React.createElement("span", null, sup.map((c, j) => /*#__PURE__*/React.createElement("i", {
      key: j,
      style: {
        background: c
      }
    }))), on && /*#__PURE__*/React.createElement(__TwkCheck, {
      light: __twkIsLight(hero)
    }));
  })));
}
function TweakButton({
  label,
  onClick,
  secondary = false
}) {
  return /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: secondary ? 'twk-btn secondary' : 'twk-btn',
    onClick: onClick
  }, label);
}
Object.assign(window, {
  useTweaks,
  TweaksPanel,
  TweakSection,
  TweakRow,
  TweakSlider,
  TweakToggle,
  TweakRadio,
  TweakSelect,
  TweakText,
  TweakNumber,
  TweakColor,
  TweakButton
});
})();

;(function(){
/* ============================================================
   AURUM — data, helpers, icon set
   exports to window: Icon, fmt, GAMES, TX, LEADERBOARD, WINS, PLAYERS, CRASH_HISTORY
   ============================================================ */

/* ---------- formatting ---------- */
const fmt = {
  usdt(n, dp = 2) {
    const v = Number(n);
    return v.toLocaleString("en-US", {
      minimumFractionDigits: dp,
      maximumFractionDigits: dp
    });
  },
  mult(n) {
    return Number(n).toFixed(2) + "×";
  },
  short(addr, a = 6, b = 6) {
    return addr.slice(0, a) + "…" + addr.slice(-b);
  },
  ago(min) {
    if (min < 1) return "now";
    if (min < 60) return min + "m";
    if (min < 1440) return Math.floor(min / 60) + "h";
    return Math.floor(min / 1440) + "d";
  }
};

/* ---------- icon set (stroke, 24 grid) ---------- */
const ICON_PATHS = {
  wallet: '<path d="M3 8.5A2.5 2.5 0 0 1 5.5 6H18a2 2 0 0 1 2 2v1H6.5a1.5 1.5 0 0 0 0 3H21v5a2 2 0 0 1-2 2H5.5A2.5 2.5 0 0 1 3 13.5v-5Z"/><circle cx="16.5" cy="13.5" r="1.1" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chevR: '<path d="M9 6l6 6-6 6"/>',
  chevL: '<path d="M15 6l-6 6 6 6"/>',
  chevD: '<path d="M6 9l6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 6.5"/>',
  shield: '<path d="M12 3l7 3v5c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6l7-3Z"/><path d="M9 12l2 2 4-4"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="15" r="1.2" fill="currentColor" stroke="none"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8Z"/>',
  trophy: '<path d="M7 4h10v3a5 5 0 0 1-10 0V4Z"/><path d="M7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M9 14h6M8 20h8M12 14v6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 4-6 8-6s8 2 8 6"/>',
  home: '<path d="M4 11l8-7 8 7M6 10v9h12v-9"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2M20 14v6h-6M18 18h2"/>',
  refresh: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M18 4v5h-5M6 20v-5h5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  warn: '<path d="M12 3l9 16H3L12 3Z"/><path d="M12 10v4M12 17h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  gift: '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M4 13h16M12 9v11M12 9S10 3 7 5s5 4 5 4ZM12 9s2-6 5-4-5 4-5 4Z"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6ZM10 19a2 2 0 0 0 4 0"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8M21 7v5M21 7h-5"/>',
  flame: '<path d="M12 3c1 3 4 4 4 8a4 4 0 0 1-8 0c0-1 .5-2 1-2.5C9 11 9 9 12 3Z"/>',
  spade: '<path d="M12 3c0 5-7 6-7 11a4 4 0 0 0 6 3c0 2-1 3-2 4h6c-1-1-2-2-2-4a4 4 0 0 0 6-3c0-5-7-6-7-11Z"/>',
  gem: '<path d="M6 3h12l3 6-9 12L3 9l3-6Z"/><path d="M3 9h18M9 3l-1 6 4 12 4-12-1-6"/>',
  bomb: '<circle cx="11" cy="14" r="7"/><path d="M16 8l2-2M18 6l1-1M16 6h3v3"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  cherry: '<path d="M7 20a3 3 0 1 1 0-6 3 3 0 0 1 0 6ZM16 20a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z"/><path d="M7 14c0-5 5-7 11-9M16 14c0-3 1-5 2-6"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'
};
function Icon({
  name,
  size = 20,
  stroke = 1.8,
  style,
  className
}) {
  const d = ICON_PATHS[name];
  return /*#__PURE__*/React.createElement("svg", {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: stroke,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    style: style,
    className: className,
    dangerouslySetInnerHTML: {
      __html: d
    }
  });
}

/* ---------- game catalog ---------- */
const GAMES = [{
  id: "crash",
  name: "Crash",
  glyph: "🚀",
  rtp: "99%",
  hue: 18,
  live: true,
  tag: "hot",
  desc: "Cash out before it busts"
}, {
  id: "mines",
  name: "Mines",
  glyph: "💎",
  rtp: "99%",
  hue: 158,
  tag: null,
  desc: "Find gems, dodge mines"
}, {
  id: "dice",
  name: "Dice",
  glyph: "🎲",
  rtp: "99%",
  hue: 230,
  tag: null,
  desc: "Roll over / under"
}, {
  id: "plinko",
  name: "Plinko",
  glyph: "🔻",
  rtp: "99%",
  hue: 280,
  tag: null,
  desc: "Drop & multiply"
}, {
  id: "roulette",
  name: "Roulette",
  glyph: "🎯",
  rtp: "97.3%",
  hue: 0,
  tag: null,
  desc: "European single-zero"
}, {
  id: "slots",
  name: "Slots",
  glyph: "🍒",
  rtp: "96.2%",
  hue: 45,
  tag: "new",
  desc: "3×5 · 20 lines"
}];

/* ---------- mock people / activity ---------- */
const NAMES = ["satoshi_x", "whale_07", "luna", "degenking", "mira", "0xVire", "cryptocat", "noir", "aria_w", "jett", "koda", "viper"];
const PLAYERS = [{
  n: "whale_07",
  bet: 250,
  cashed: 2.41,
  status: "out"
}, {
  n: "luna",
  bet: 120,
  cashed: null,
  status: "in"
}, {
  n: "0xVire",
  bet: 500,
  cashed: 1.82,
  status: "out"
}, {
  n: "degenking",
  bet: 80,
  cashed: null,
  status: "in"
}, {
  n: "mira",
  bet: 40,
  cashed: 3.10,
  status: "out"
}, {
  n: "noir",
  bet: 1000,
  cashed: null,
  status: "in"
}, {
  n: "jett",
  bet: 22,
  cashed: 1.21,
  status: "out"
}, {
  n: "koda",
  bet: 65,
  cashed: null,
  status: "in"
}];
const CRASH_HISTORY = [1.24, 2.07, 1.01, 8.43, 1.55, 3.21, 1.00, 12.6, 1.89, 2.44, 1.13, 5.67, 1.34];
const WINS = [{
  n: "satoshi_x",
  game: "Crash",
  mult: 12.4,
  amt: 3100
}, {
  n: "mira",
  game: "Mines",
  mult: 8.2,
  amt: 820
}, {
  n: "0xVire",
  game: "Dice",
  mult: 4.0,
  amt: 2000
}, {
  n: "luna",
  game: "Plinko",
  mult: 25.0,
  amt: 500
}, {
  n: "jett",
  game: "Slots",
  mult: 60.0,
  amt: 1200
}, {
  n: "koda",
  game: "Crash",
  mult: 3.1,
  amt: 465
}];
const LEADERBOARD = [{
  rank: 1,
  n: "satoshi_x",
  wagered: 184200,
  profit: 41200
}, {
  rank: 2,
  n: "noir",
  wagered: 152800,
  profit: 28900
}, {
  rank: 3,
  n: "0xVire",
  wagered: 121050,
  profit: 19400
}, {
  rank: 4,
  n: "whale_07",
  wagered: 98300,
  profit: 12750
}, {
  rank: 5,
  n: "luna",
  wagered: 76400,
  profit: 8200
}];
const TX = [{
  type: "deposit",
  amt: 500,
  status: "confirmed",
  conf: "32/32",
  min: 8
}, {
  type: "win",
  amt: 248.5,
  status: "confirmed",
  conf: null,
  min: 22,
  game: "Crash"
}, {
  type: "withdraw",
  amt: -300,
  status: "pending",
  conf: "4/32",
  min: 41
}, {
  type: "bet",
  amt: -50,
  status: "confirmed",
  conf: null,
  min: 44,
  game: "Mines"
}, {
  type: "deposit",
  amt: 1000,
  status: "confirmed",
  conf: "32/32",
  min: 1440
}, {
  type: "win",
  amt: 1820,
  status: "confirmed",
  conf: null,
  min: 1500,
  game: "Dice"
}];
Object.assign(window, {
  Icon,
  fmt,
  GAMES,
  NAMES,
  PLAYERS,
  CRASH_HISTORY,
  WINS,
  LEADERBOARD,
  TX
});
})();

;(function(){
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/* ============================================================
   AURUM — shared UI primitives
   exports: Btn, Pill, Chip, Card, Sheet, Toasts(host), Skeleton,
            Seg, Switch, Avatar, AmountField, Readout, FairBadge,
            ScreenHeader, EmptyState
   ============================================================ */
const {
  useState,
  useEffect,
  useRef,
  useCallback
} = React;
function Btn({
  variant = "gold",
  size,
  block,
  children,
  className = "",
  ...rest
}) {
  const cls = ["btn", `btn-${variant}`, size === "sm" ? "btn-sm" : "", block ? "btn-block" : "", className].filter(Boolean).join(" ");
  return /*#__PURE__*/React.createElement("button", _extends({
    className: cls
  }, rest), children);
}
function Pill({
  tone = "muted",
  live,
  children,
  style
}) {
  return /*#__PURE__*/React.createElement("span", {
    className: `pill pill-${tone} ${live ? "pill-live" : ""}`,
    style: style
  }, (live || tone === "win" || tone === "loss") && /*#__PURE__*/React.createElement("span", {
    className: "dot"
  }), children);
}
function Chip({
  active,
  children,
  onClick,
  style
}) {
  return /*#__PURE__*/React.createElement("button", {
    className: `chip ${active ? "is-active" : ""}`,
    onClick: onClick,
    style: style
  }, children);
}
function Card({
  pad,
  className = "",
  children,
  style
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: `card ${pad ? "card-pad" : ""} ${className}`,
    style: style
  }, children);
}
function Avatar({
  name,
  size = 28,
  style
}) {
  const ch = (name || "?").replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "?";
  return /*#__PURE__*/React.createElement("div", {
    className: "avatar",
    style: {
      width: size,
      height: size,
      fontSize: size * 0.4,
      ...style
    }
  }, ch);
}
function Seg({
  options,
  value,
  onChange
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "seg"
  }, options.map(o => /*#__PURE__*/React.createElement("button", {
    key: o.v,
    className: value === o.v ? "on" : "",
    onClick: () => onChange(o.v)
  }, o.label)));
}
function Switch({
  on,
  onChange
}) {
  return /*#__PURE__*/React.createElement("button", {
    className: `switch ${on ? "on" : ""}`,
    onClick: () => onChange(!on),
    "aria-pressed": on
  });
}
function Skeleton({
  w = "100%",
  h = 14,
  r,
  style
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "skel",
    style: {
      width: w,
      height: h,
      borderRadius: r,
      ...style
    }
  });
}

/* provably-fair trust badge — recurring motif */
function FairBadge({
  onClick,
  small
}) {
  return /*#__PURE__*/React.createElement("button", {
    className: "pill pill-info",
    onClick: onClick,
    style: {
      height: small ? 22 : 26,
      cursor: "pointer"
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "shield",
    size: small ? 12 : 14,
    stroke: 2
  }), "Provably Fair");
}

/* bottom sheet */
function Sheet({
  open,
  onClose,
  title,
  children,
  footer
}) {
  if (!open) return null;
  return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "sheet-scrim",
    onClick: onClose
  }), /*#__PURE__*/React.createElement("div", {
    className: "sheet noscroll",
    role: "dialog"
  }, /*#__PURE__*/React.createElement("div", {
    className: "sheet-grip"
  }), title && /*#__PURE__*/React.createElement("div", {
    className: "row-between",
    style: {
      marginBottom: 14
    }
  }, /*#__PURE__*/React.createElement("h3", {
    className: "sheet-title"
  }, title), /*#__PURE__*/React.createElement("button", {
    className: "tg-iconbtn",
    onClick: onClose
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "close",
    size: 20
  }))), children, footer));
}

/* toast host driven by a list + dismiss */
function ToastHost({
  toasts
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "toast-host"
  }, toasts.map(t => /*#__PURE__*/React.createElement("div", {
    key: t.id,
    className: "toast",
    style: t.tone === "loss" ? {
      borderColor: "oklch(0.68 0.18 22 / 0.5)"
    } : t.tone === "win" ? {
      borderColor: "oklch(0.78 0.13 158 / 0.5)"
    } : {}
  }, /*#__PURE__*/React.createElement(Icon, {
    name: t.tone === "loss" ? "warn" : t.tone === "win" ? "check" : "info",
    size: 18,
    style: {
      color: t.tone === "loss" ? "var(--loss)" : t.tone === "win" ? "var(--win)" : "var(--gold-text)",
      flex: "0 0 auto"
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      flex: 1
    }
  }, t.msg))));
}

/* amount field with currency-aware display */
function AmountField({
  label,
  value,
  onChange,
  unit = "USDT",
  chips,
  onChip,
  max
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "stack",
    style: {
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "field"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flabel"
  }, label), /*#__PURE__*/React.createElement("div", {
    className: "finput"
  }, /*#__PURE__*/React.createElement("input", {
    inputMode: "decimal",
    value: value,
    onChange: e => onChange(e.target.value.replace(/[^0-9.]/g, ""))
  }), /*#__PURE__*/React.createElement("span", {
    className: "unit"
  }, unit))), chips && /*#__PURE__*/React.createElement("div", {
    className: "chip-row"
  }, chips.map(c => /*#__PURE__*/React.createElement(Chip, {
    key: c,
    onClick: () => onChip(c)
  }, c))));
}
function Readout({
  items
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "readout"
  }, items.map(it => /*#__PURE__*/React.createElement("div", {
    className: "ro",
    key: it.k
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, it.k), /*#__PURE__*/React.createElement("div", {
    className: `v ${it.win ? "win" : ""}`
  }, it.v))));
}
function ScreenHeader({
  title,
  sub,
  onBack,
  right
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "row-between",
    style: {
      padding: "8px 0 14px"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 10
    }
  }, onBack && /*#__PURE__*/React.createElement("button", {
    className: "tg-iconbtn",
    onClick: onBack,
    style: {
      marginLeft: -6
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "chevL",
    size: 22
  })), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 700,
      fontSize: "var(--t-h2)",
      letterSpacing: "-0.01em"
    }
  }, title), sub && /*#__PURE__*/React.createElement("div", {
    className: "muted",
    style: {
      fontSize: "var(--t-xs)",
      marginTop: 1
    }
  }, sub))), right);
}
function EmptyState({
  icon = "clock",
  title,
  body
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "empty"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ic"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: icon,
    size: 34
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 700,
      color: "var(--text-sec)",
      marginBottom: 4
    }
  }, title), body && /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: "var(--t-sm)"
    }
  }, body));
}
Object.assign(window, {
  Btn,
  Pill,
  Chip,
  Card,
  Avatar,
  Seg,
  Switch,
  Skeleton,
  FairBadge,
  Sheet,
  ToastHost,
  AmountField,
  Readout,
  ScreenHeader,
  EmptyState
});
})();

;(function(){
/* ============================================================
   AURUM — Telegram chrome: status bar, header, MainButton, tab bar
   exports: TgStatusBar, TgHeader, MainButton, TabBar, Logo
   ============================================================ */

function Logo({
  size = 26
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      width: size,
      height: size,
      borderRadius: 8,
      background: "var(--grad-gold)",
      display: "grid",
      placeItems: "center",
      boxShadow: "var(--glow-gold)",
      flex: "0 0 auto"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-display)",
      fontWeight: 800,
      color: "#0a0d12",
      fontSize: size * 0.56,
      lineHeight: 1
    }
  }, "A"));
}
function TgStatusBar() {
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-status"
  }, /*#__PURE__*/React.createElement("span", {
    className: "mono",
    style: {
      fontWeight: 700
    }
  }, "9:41"), /*#__PURE__*/React.createElement("div", {
    className: "sb-right"
  }, /*#__PURE__*/React.createElement("svg", {
    width: "17",
    height: "11",
    viewBox: "0 0 17 11",
    fill: "currentColor"
  }, /*#__PURE__*/React.createElement("rect", {
    x: "0",
    y: "7",
    width: "3",
    height: "4",
    rx: "1"
  }), /*#__PURE__*/React.createElement("rect", {
    x: "4.5",
    y: "5",
    width: "3",
    height: "6",
    rx: "1"
  }), /*#__PURE__*/React.createElement("rect", {
    x: "9",
    y: "2.5",
    width: "3",
    height: "8.5",
    rx: "1"
  }), /*#__PURE__*/React.createElement("rect", {
    x: "13.5",
    y: "0",
    width: "3",
    height: "11",
    rx: "1",
    opacity: "0.4"
  })), /*#__PURE__*/React.createElement("svg", {
    width: "16",
    height: "11",
    viewBox: "0 0 16 11",
    fill: "currentColor"
  }, /*#__PURE__*/React.createElement("path", {
    d: "M8 2.2c2.3 0 4.4.9 6 2.4l-1.4 1.5A6.6 6.6 0 0 0 8 4.3 6.6 6.6 0 0 0 3.4 6L2 4.6A8.8 8.8 0 0 1 8 2.2Z"
  }), /*#__PURE__*/React.createElement("path", {
    d: "M8 6.1c1.2 0 2.3.5 3.1 1.3L8 10.6 4.9 7.4A4.4 4.4 0 0 1 8 6.1Z"
  })), /*#__PURE__*/React.createElement("svg", {
    width: "25",
    height: "12",
    viewBox: "0 0 25 12",
    fill: "none"
  }, /*#__PURE__*/React.createElement("rect", {
    x: "0.5",
    y: "0.5",
    width: "21",
    height: "11",
    rx: "3",
    stroke: "currentColor",
    opacity: "0.4"
  }), /*#__PURE__*/React.createElement("rect", {
    x: "2",
    y: "2",
    width: "16",
    height: "8",
    rx: "1.5",
    fill: "currentColor"
  }), /*#__PURE__*/React.createElement("rect", {
    x: "23",
    y: "3.5",
    width: "1.5",
    height: "5",
    rx: "0.75",
    fill: "currentColor",
    opacity: "0.5"
  }))));
}
function TgHeader({
  onMenu,
  onClose,
  balancePill
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-header"
  }, /*#__PURE__*/React.createElement("div", {
    className: "tg-title"
  }, /*#__PURE__*/React.createElement(Logo, {
    size: 28
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "nm"
  }, "AURUM"), /*#__PURE__*/React.createElement("div", {
    className: "sub"
  }, "mini app \xB7 bot"))), /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 4
    }
  }, balancePill, /*#__PURE__*/React.createElement("button", {
    className: "tg-iconbtn",
    onClick: onMenu,
    "aria-label": "menu"
  }, /*#__PURE__*/React.createElement("div", {
    className: "tg-dots"
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      width: 4,
      height: 4,
      borderRadius: 9,
      background: "currentColor"
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      width: 4,
      height: 4,
      borderRadius: 9,
      background: "currentColor"
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      width: 4,
      height: 4,
      borderRadius: 9,
      background: "currentColor"
    }
  }))), /*#__PURE__*/React.createElement("button", {
    className: "tg-iconbtn",
    onClick: onClose,
    "aria-label": "close"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "close",
    size: 20
  }))));
}

/* Telegram native bottom MainButton. config: {label, sub, tone, disabled, loading, icon, onClick} */
function MainButton({
  config
}) {
  if (!config) return null;
  const {
    label,
    sub,
    tone,
    disabled,
    loading,
    icon,
    onClick
  } = config;
  const cls = ["tg-mainbtn", tone === "win" ? "is-win" : tone === "loss" ? "is-loss" : "", disabled ? "is-disabled" : ""].filter(Boolean).join(" ");
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-mainbtn-wrap"
  }, /*#__PURE__*/React.createElement("button", {
    className: cls,
    onClick: disabled ? undefined : onClick
  }, loading ? /*#__PURE__*/React.createElement("span", {
    className: "spinner"
  }) : icon ? /*#__PURE__*/React.createElement(Icon, {
    name: icon,
    size: 20,
    stroke: 2.2
  }) : null, /*#__PURE__*/React.createElement("span", null, label), sub && /*#__PURE__*/React.createElement("span", {
    className: "mb-sub"
  }, "\xB7 ", sub)));
}
function TabBar({
  tab,
  onTab
}) {
  const tabs = [{
    id: "lobby",
    icon: "home",
    label: "Lobby"
  }, {
    id: "games",
    icon: "grid",
    label: "Games"
  }, {
    id: "wallet",
    icon: "wallet",
    label: "Wallet"
  }, {
    id: "profile",
    icon: "user",
    label: "Profile"
  }];
  return /*#__PURE__*/React.createElement("div", {
    className: "tabbar"
  }, tabs.map(t => /*#__PURE__*/React.createElement("button", {
    key: t.id,
    className: tab === t.id ? "on" : "",
    onClick: () => onTab(t.id)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: t.icon,
    size: 22,
    stroke: tab === t.id ? 2.1 : 1.8
  }), t.label)));
}
Object.assign(window, {
  Logo,
  TgStatusBar,
  TgHeader,
  MainButton,
  TabBar
});
})();

;(function(){
/* ============================================================
   AURUM — core screens: Onboarding, Lobby, Profile, Fairness, MenuSheet
   ============================================================ */
const {
  useState: useStateC,
  useEffect: useEffectC,
  useRef: useRefC
} = React;

/* ---------------- shared bits ---------------- */
function BalanceHeader({
  ctx,
  compact
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "balance-head fade-in"
  }, /*#__PURE__*/React.createElement("div", {
    className: "balance-row"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "balance-label"
  }, "Total balance"), /*#__PURE__*/React.createElement("div", {
    className: "balance-amt"
  }, /*#__PURE__*/React.createElement("span", {
    className: "num mono"
  }, ctx.fmtBalNum(ctx.balance)), /*#__PURE__*/React.createElement("span", {
    className: "cur"
  }, ctx.cur.code))), /*#__PURE__*/React.createElement(FairBadge, {
    small: true,
    onClick: () => ctx.nav("fairness")
  })), /*#__PURE__*/React.createElement("div", {
    className: "balance-actions"
  }, /*#__PURE__*/React.createElement(Btn, {
    variant: "gold",
    block: true,
    onClick: () => ctx.openSheet("deposit")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "plus",
    size: 18,
    stroke: 2.2
  }), "Deposit"), /*#__PURE__*/React.createElement(Btn, {
    variant: "ghost",
    block: true,
    onClick: () => ctx.openSheet("withdraw")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "arrowUp",
    size: 18,
    stroke: 2.2
  }), "Withdraw")));
}
function WinsTicker() {
  const items = [...WINS, ...WINS];
  return /*#__PURE__*/React.createElement("div", {
    className: "ticker",
    style: {
      margin: "16px -16px 0",
      padding: "0 16px"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "ticker-track"
  }, items.map((w, i) => /*#__PURE__*/React.createElement("div", {
    className: "ticker-item",
    key: i
  }, /*#__PURE__*/React.createElement("span", {
    className: "av"
  }, w.n.slice(0, 1).toUpperCase()), /*#__PURE__*/React.createElement("span", {
    className: "sec"
  }, w.n), /*#__PURE__*/React.createElement("span", {
    className: "muted",
    style: {
      fontSize: 10
    }
  }, w.game), /*#__PURE__*/React.createElement("span", {
    className: "mx"
  }, fmt.mult(w.mult))))));
}
function GameCard({
  g,
  onClick
}) {
  return /*#__PURE__*/React.createElement("button", {
    className: "game-card",
    onClick: onClick
  }, /*#__PURE__*/React.createElement("div", {
    className: "game-thumb",
    style: {
      background: `radial-gradient(120% 100% at 50% 0%, oklch(0.5 0.12 ${g.hue} / 0.45), var(--bg-2) 70%)`
    }
  }, g.live && /*#__PURE__*/React.createElement("span", {
    className: "badge-tl"
  }, /*#__PURE__*/React.createElement(Pill, {
    tone: "loss",
    live: true
  }, "Live")), g.tag === "hot" && !g.live && /*#__PURE__*/React.createElement("span", {
    className: "badge-tl"
  }, /*#__PURE__*/React.createElement(Pill, {
    tone: "gold"
  }, "Hot")), g.tag === "new" && /*#__PURE__*/React.createElement("span", {
    className: "badge-tl"
  }, /*#__PURE__*/React.createElement(Pill, {
    tone: "gold"
  }, "New")), /*#__PURE__*/React.createElement("span", {
    className: "glyph"
  }, g.glyph)), /*#__PURE__*/React.createElement("div", {
    className: "meta"
  }, /*#__PURE__*/React.createElement("div", {
    className: "nm"
  }, g.name), /*#__PURE__*/React.createElement("div", {
    className: "row"
  }, /*#__PURE__*/React.createElement("span", {
    className: "muted",
    style: {
      fontSize: 11
    }
  }, g.desc), /*#__PURE__*/React.createElement("span", {
    className: "rtp"
  }, "RTP ", g.rtp))));
}

/* live crash widget on lobby */
function CrashWidget({
  ctx
}) {
  const [m, setM] = useStateC(1.0);
  const [busted, setBusted] = useStateC(false);
  useEffectC(() => {
    let t0 = performance.now(),
      bust = 1.5 + Math.random() * 4;
    const iv = setInterval(() => {
      if (busted) return;
      const dt = (performance.now() - t0) / 1000;
      const val = Math.pow(1.07, dt * 14);
      if (val >= bust) {
        setM(bust);
        setBusted(true);
        setTimeout(() => {
          t0 = performance.now();
          bust = 1.5 + Math.random() * 4;
          setBusted(false);
        }, 1400);
      } else setM(val);
    }, 60);
    return () => clearInterval(iv);
  }, [busted]);
  return /*#__PURE__*/React.createElement("button", {
    className: "card",
    onClick: () => ctx.nav("crash"),
    style: {
      width: "100%",
      padding: 14,
      textAlign: "left",
      overflow: "hidden",
      position: "relative"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "row-between"
  }, /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 20
    }
  }, "\uD83D\uDE80"), /*#__PURE__*/React.createElement("span", {
    style: {
      fontWeight: 700
    }
  }, "Crash"), /*#__PURE__*/React.createElement(Pill, {
    tone: "loss",
    live: true
  }, "Live")), /*#__PURE__*/React.createElement(Icon, {
    name: "chevR",
    size: 18,
    className: "muted"
  })), /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 12,
      marginTop: 10
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "mono",
    style: {
      fontFamily: "var(--font-display)",
      fontWeight: 800,
      fontSize: 40,
      letterSpacing: "-0.03em",
      color: busted ? "var(--loss)" : "var(--gold-bright)",
      transition: "color .2s"
    }
  }, fmt.mult(m)), /*#__PURE__*/React.createElement("div", {
    className: "muted",
    style: {
      fontSize: 12
    }
  }, busted ? "Busted — next round…" : "Round in progress")), /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 5,
      marginTop: 12,
      flexWrap: "wrap"
    }
  }, CRASH_HISTORY.slice(0, 8).map((h, i) => /*#__PURE__*/React.createElement("span", {
    key: i,
    className: "mono",
    style: {
      fontSize: 11,
      fontWeight: 700,
      padding: "3px 7px",
      borderRadius: 7,
      background: "var(--bg-3)",
      color: h >= 2 ? "var(--win)" : "var(--text-muted)"
    }
  }, h.toFixed(2), "\xD7"))));
}

/* ---------------- LOBBY ---------------- */
function Lobby({
  ctx
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page fade-in"
  }, /*#__PURE__*/React.createElement(BalanceHeader, {
    ctx: ctx
  }), /*#__PURE__*/React.createElement(WinsTicker, null), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", null, "Live now")), /*#__PURE__*/React.createElement(CrashWidget, {
    ctx: ctx
  }), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", null, "Games"), /*#__PURE__*/React.createElement("span", {
    className: "link",
    onClick: () => ctx.nav("games")
  }, "All")), /*#__PURE__*/React.createElement("div", {
    className: "game-grid"
  }, GAMES.map(g => /*#__PURE__*/React.createElement(GameCard, {
    key: g.id,
    g: g,
    onClick: () => ctx.nav(g.id)
  }))), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", null, "Leaderboard"), /*#__PURE__*/React.createElement("span", {
    className: "link",
    onClick: () => ctx.nav("profile")
  }, "Weekly")), /*#__PURE__*/React.createElement(Card, null, /*#__PURE__*/React.createElement("div", {
    className: "list",
    style: {
      padding: "2px 14px"
    }
  }, LEADERBOARD.slice(0, 4).map(r => /*#__PURE__*/React.createElement("div", {
    className: "li tx-row",
    key: r.rank,
    style: {
      gap: 11
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "mono",
    style: {
      width: 18,
      fontWeight: 800,
      color: r.rank === 1 ? "var(--gold-bright)" : "var(--text-muted)"
    }
  }, r.rank), /*#__PURE__*/React.createElement(Avatar, {
    name: r.n,
    size: 30
  }), /*#__PURE__*/React.createElement("div", {
    className: "tx-main"
  }, /*#__PURE__*/React.createElement("div", {
    className: "t1"
  }, r.n), /*#__PURE__*/React.createElement("div", {
    className: "t2 mono"
  }, "Wagered ", fmt.usdt(r.wagered, 0))), /*#__PURE__*/React.createElement("span", {
    className: "tx-amt in"
  }, "+", fmt.usdt(r.profit, 0)))))), /*#__PURE__*/React.createElement("p", {
    className: "muted",
    style: {
      fontSize: 11,
      textAlign: "center",
      marginTop: 24,
      lineHeight: 1.5
    }
  }, "18+ \xB7 Play responsibly \xB7 Every round is provably fair"));
}

/* ---------------- GAMES tab ---------------- */
function GamesTab({
  ctx
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page fade-in"
  }, /*#__PURE__*/React.createElement(ScreenHeader, {
    title: "Games",
    sub: "6 originals \xB7 all provably fair",
    right: /*#__PURE__*/React.createElement(FairBadge, {
      small: true,
      onClick: () => ctx.nav("fairness")
    })
  }), /*#__PURE__*/React.createElement("div", {
    className: "game-grid"
  }, GAMES.map(g => /*#__PURE__*/React.createElement(GameCard, {
    key: g.id,
    g: g,
    onClick: () => ctx.nav(g.id)
  }))));
}

/* ---------------- ONBOARDING / age gate ---------------- */
function Onboarding({
  ctx
}) {
  const [step, setStep] = useStateC(0);
  const [adult, setAdult] = useStateC(false);
  const steps = [{
    ic: "shield",
    t: "Provably fair, always",
    b: "Every bet is generated from a hashed server seed you can verify yourself. No house edge tricks — just math you can check."
  }, {
    ic: "wallet",
    t: "Your crypto, your control",
    b: "Deposit and withdraw USDT directly to your wallet. Non-custodial flow, on-chain confirmations, no holds."
  }, {
    ic: "lock",
    t: "Play responsibly",
    b: "Set deposit & loss limits, take a break with reality checks, or self-exclude any time. We surface the tools up front."
  }];
  const s = steps[step];
  const last = step === steps.length - 1;
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page has-mainbtn fade-in",
    style: {
      display: "flex",
      flexDirection: "column",
      minHeight: "100%",
      paddingTop: 12
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 6,
      justifyContent: "center",
      marginTop: 8
    }
  }, steps.map((_, i) => /*#__PURE__*/React.createElement("span", {
    key: i,
    style: {
      width: i === step ? 22 : 7,
      height: 7,
      borderRadius: 9,
      background: i === step ? "var(--gold)" : "var(--bg-4)",
      transition: "all .3s"
    }
  }))), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      display: "flex",
      flexDirection: "column",
      justifyContent: "center",
      textAlign: "center",
      padding: "20px 6px"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: 86,
      height: 86,
      borderRadius: 24,
      margin: "0 auto 26px",
      background: "var(--surface-grad)",
      border: "1px solid var(--border-gold)",
      display: "grid",
      placeItems: "center",
      boxShadow: "var(--glow-gold)"
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: s.ic,
    size: 40,
    stroke: 1.6,
    style: {
      color: "var(--gold-bright)"
    }
  })), /*#__PURE__*/React.createElement("h1", {
    style: {
      fontSize: 27,
      fontWeight: 800,
      letterSpacing: "-0.02em",
      margin: "0 0 12px"
    }
  }, s.t), /*#__PURE__*/React.createElement("p", {
    className: "sec",
    style: {
      fontSize: 15,
      lineHeight: 1.55,
      margin: "0 auto",
      maxWidth: 300
    }
  }, s.b)), last && /*#__PURE__*/React.createElement("button", {
    className: "center",
    onClick: () => setAdult(!adult),
    style: {
      gap: 11,
      background: "var(--bg-2)",
      border: "1px solid var(--border)",
      borderRadius: "var(--r-md)",
      padding: 13,
      textAlign: "left",
      width: "100%"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      width: 22,
      height: 22,
      borderRadius: 6,
      border: "1.5px solid var(--border-gold)",
      background: adult ? "var(--gold)" : "transparent",
      display: "grid",
      placeItems: "center",
      flex: "0 0 auto"
    }
  }, adult && /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 15,
    stroke: 3,
    style: {
      color: "#0a0d12"
    }
  })), /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 13,
      lineHeight: 1.4
    },
    className: "sec"
  }, "I confirm I am ", /*#__PURE__*/React.createElement("b", {
    style: {
      color: "var(--text-pri)"
    }
  }, "18 or older"), " and agree to the Terms & Responsible Gaming policy.")), /*#__PURE__*/React.createElement(MainButton, {
    config: {
      label: last ? "Enter Aurum" : "Continue",
      icon: last ? "arrowRight" : null,
      disabled: last && !adult,
      onClick: () => last ? ctx.finishOnboarding() : setStep(step + 1)
    }
  }));
}

/* ---------------- FAIRNESS VERIFIER ---------------- */
function Fairness({
  ctx
}) {
  const [client, setClient] = useStateC("aurum-7f3c9");
  const [revealed, setRevealed] = useStateC(false);
  const [verified, setVerified] = useStateC(false);
  const serverHash = "8c4f1e7a93b0d6f2e15a7c0934bb2e8d77f1a6c2904e3b8157da6f0e2c9b14a3";
  const serverSeed = revealed ? "e91d7b…42af09 (revealed)" : "•••••••• hidden until rotated ••••••••";
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page has-mainbtn fade-in"
  }, /*#__PURE__*/React.createElement(ScreenHeader, {
    title: "Provably fair",
    sub: "Verify any round yourself",
    onBack: ctx.back
  }), /*#__PURE__*/React.createElement(Card, {
    pad: true,
    style: {
      display: "flex",
      flexDirection: "column",
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 10
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: 40,
      height: 40,
      borderRadius: 11,
      background: "var(--info-soft)",
      display: "grid",
      placeItems: "center"
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "shield",
    size: 22,
    style: {
      color: "var(--info)"
    }
  })), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 700
    }
  }, "How it works"), /*#__PURE__*/React.createElement("div", {
    className: "muted",
    style: {
      fontSize: 12
    }
  }, "SHA-256(server seed \xB7 client seed \xB7 nonce)"))), /*#__PURE__*/React.createElement("p", {
    className: "sec",
    style: {
      fontSize: 13,
      lineHeight: 1.55,
      margin: "6px 0 0"
    }
  }, "We commit to a hashed server seed ", /*#__PURE__*/React.createElement("i", null, "before"), " you play. You set your own client seed. The outcome is derived from both \u2014 so neither side can cheat. Rotate to reveal the old seed and re-hash to confirm.")), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", {
    style: {
      fontSize: 15
    }
  }, "Server seed (hashed)"), verified && /*#__PURE__*/React.createElement("span", {
    className: "verified-stamp"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 15,
    stroke: 3
  }), "Verified")), /*#__PURE__*/React.createElement("div", {
    className: "hashbox"
  }, serverHash), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", {
    style: {
      fontSize: 15
    }
  }, "Revealed server seed")), /*#__PURE__*/React.createElement("div", {
    className: "hashbox",
    style: {
      color: revealed ? "var(--gold-text)" : "var(--text-muted)"
    }
  }, serverSeed), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", {
    style: {
      fontSize: 15
    }
  }, "Your client seed")), /*#__PURE__*/React.createElement("div", {
    className: "field"
  }, /*#__PURE__*/React.createElement("div", {
    className: "finput"
  }, /*#__PURE__*/React.createElement("input", {
    value: client,
    onChange: e => setClient(e.target.value),
    style: {
      fontSize: 15
    }
  }), /*#__PURE__*/React.createElement(Icon, {
    name: "copy",
    size: 16,
    className: "muted"
  }))), /*#__PURE__*/React.createElement("div", {
    className: "readout",
    style: {
      marginTop: 14
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "ro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, "Nonce"), /*#__PURE__*/React.createElement("div", {
    className: "v mono"
  }, "1,284")), /*#__PURE__*/React.createElement("div", {
    className: "ro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, "Result"), /*#__PURE__*/React.createElement("div", {
    className: "v mono",
    style: {
      color: verified ? "var(--win)" : "var(--text-pri)"
    }
  }, verified ? "2.41× ✓" : "—"))), verified && /*#__PURE__*/React.createElement("div", {
    className: "banner banner-info",
    style: {
      marginTop: 14
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 18
  }), "Re-computed hash matches. This round was fair."), /*#__PURE__*/React.createElement(MainButton, {
    config: !revealed ? {
      label: "Rotate & reveal seed",
      icon: "refresh",
      onClick: () => {
        setRevealed(true);
        ctx.toast("Server seed rotated & revealed", "info");
      }
    } : {
      label: verified ? "Verified ✓" : "Verify outcome",
      icon: verified ? "check" : "shield",
      tone: verified ? "win" : undefined,
      onClick: () => {
        setVerified(true);
        ctx.toast("Outcome verified — fair", "win");
      }
    }
  }));
}

/* ---------------- MENU SHEET ---------------- */
function MenuSheet({
  ctx,
  onClose
}) {
  const items = [{
    ic: "shield",
    t: "Provably fair",
    go: () => {
      onClose();
      ctx.nav("fairness");
    }
  }, {
    ic: "clock",
    t: "Transaction history",
    go: () => {
      onClose();
      ctx.nav("wallet");
    }
  }, {
    ic: "gift",
    t: "Refer & earn",
    go: () => {
      onClose();
      ctx.nav("profile");
    }
  }, {
    ic: "lock",
    t: "Responsible gaming",
    go: () => {
      onClose();
      ctx.nav("profile");
    }
  }, {
    ic: "bolt",
    t: "Simulate disconnect",
    go: () => {
      onClose();
      ctx.simulateDisconnect();
    }
  }, {
    ic: "info",
    t: "Support & FAQ",
    go: onClose
  }];
  return /*#__PURE__*/React.createElement(Sheet, {
    open: true,
    onClose: onClose,
    title: "Menu"
  }, /*#__PURE__*/React.createElement("div", {
    className: "list"
  }, items.map(it => /*#__PURE__*/React.createElement("button", {
    key: it.t,
    className: "li tx-row",
    onClick: it.go,
    style: {
      width: "100%",
      textAlign: "left"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "tx-ic"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: it.ic,
    size: 20,
    style: {
      color: "var(--gold-text)"
    }
  })), /*#__PURE__*/React.createElement("div", {
    className: "tx-main"
  }, /*#__PURE__*/React.createElement("div", {
    className: "t1"
  }, it.t)), /*#__PURE__*/React.createElement(Icon, {
    name: "chevR",
    size: 18,
    className: "muted"
  })))), /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 8,
      marginTop: 14
    }
  }, /*#__PURE__*/React.createElement(Btn, {
    variant: "ghost",
    block: true,
    onClick: () => {
      onClose();
      ctx.setTheme(ctx.theme === "dark" ? "light" : "dark");
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: ctx.theme === "dark" ? "info" : "info",
    size: 18
  }), ctx.theme === "dark" ? "Light theme" : "Dark theme")));
}
Object.assign(window, {
  BalanceHeader,
  WinsTicker,
  GameCard,
  CrashWidget,
  Lobby,
  GamesTab,
  Onboarding,
  Fairness,
  MenuSheet
});
})();

;(function(){
/* ============================================================
   AURUM — Wallet screen, Deposit & Withdraw sheets
   ============================================================ */
const {
  useState: useStateW
} = React;
const DEPOSIT_ADDR = "TQn9Y2khEsLJW1ChVWFMSMeRDow5Kcbq9F";
const DEPOSIT_MEMO = "AURUM-90241";
function txMeta(t) {
  if (t.type === "deposit") return {
    ic: "arrowDown",
    color: "var(--win)",
    label: "Deposit",
    cls: "in",
    sign: "+"
  };
  if (t.type === "withdraw") return {
    ic: "arrowUp",
    color: "var(--text-pri)",
    label: "Withdrawal",
    cls: "out",
    sign: ""
  };
  if (t.type === "win") return {
    ic: "trophy",
    color: "var(--gold-text)",
    label: `Win · ${t.game}`,
    cls: "in",
    sign: "+"
  };
  return {
    ic: "dice",
    color: "var(--text-sec)",
    label: `Bet · ${t.game}`,
    cls: "out",
    sign: ""
  };
}
function TxRow({
  t,
  ctx
}) {
  const m = txMeta(t);
  const statusPill = t.status === "pending" ? /*#__PURE__*/React.createElement(Pill, {
    tone: "muted"
  }, /*#__PURE__*/React.createElement("span", {
    className: "spinner",
    style: {
      width: 9,
      height: 9,
      borderWidth: 1.5
    }
  }), t.conf) : /*#__PURE__*/React.createElement(Pill, {
    tone: "win"
  }, "Confirmed");
  return /*#__PURE__*/React.createElement("div", {
    className: "li tx-row"
  }, /*#__PURE__*/React.createElement("div", {
    className: "tx-ic"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: m.ic,
    size: 19,
    style: {
      color: m.color
    }
  })), /*#__PURE__*/React.createElement("div", {
    className: "tx-main"
  }, /*#__PURE__*/React.createElement("div", {
    className: "t1"
  }, m.label), /*#__PURE__*/React.createElement("div", {
    className: "t2 center",
    style: {
      gap: 7
    }
  }, statusPill, /*#__PURE__*/React.createElement("span", null, fmt.ago(t.min), " ago"))), /*#__PURE__*/React.createElement("span", {
    className: `tx-amt ${m.cls}`
  }, m.sign, ctx.fmtBalNum(Math.abs(t.amt))));
}
function Wallet({
  ctx
}) {
  const [filter, setFilter] = useStateW("all");
  const shown = TX.filter(t => filter === "all" || filter === "in" && t.amt > 0 || filter === "out" && t.amt < 0);
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page fade-in"
  }, /*#__PURE__*/React.createElement(ScreenHeader, {
    title: "Wallet",
    sub: "USDT \xB7 TRC-20 network",
    right: /*#__PURE__*/React.createElement(FairBadge, {
      small: true,
      onClick: () => ctx.nav("fairness")
    })
  }), /*#__PURE__*/React.createElement(Card, {
    pad: true,
    style: {
      background: "var(--surface-grad)",
      position: "relative",
      overflow: "hidden"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "balance-label"
  }, "Available balance"), /*#__PURE__*/React.createElement("div", {
    className: "balance-amt",
    style: {
      marginTop: 6
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "num mono",
    style: {
      fontSize: 34
    }
  }, ctx.fmtBalNum(ctx.balance)), /*#__PURE__*/React.createElement("span", {
    className: "cur"
  }, ctx.cur.code)), /*#__PURE__*/React.createElement("div", {
    className: "balance-actions"
  }, /*#__PURE__*/React.createElement(Btn, {
    variant: "gold",
    block: true,
    onClick: () => ctx.openSheet("deposit")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "plus",
    size: 18,
    stroke: 2.2
  }), "Deposit"), /*#__PURE__*/React.createElement(Btn, {
    variant: "ghost",
    block: true,
    onClick: () => ctx.openSheet("withdraw")
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "arrowUp",
    size: 18,
    stroke: 2.2
  }), "Withdraw"))), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", null, "Activity")), /*#__PURE__*/React.createElement(Seg, {
    options: [{
      v: "all",
      label: "All"
    }, {
      v: "in",
      label: "Received"
    }, {
      v: "out",
      label: "Sent"
    }],
    value: filter,
    onChange: setFilter
  }), /*#__PURE__*/React.createElement(Card, {
    style: {
      marginTop: 12,
      padding: "2px 14px"
    }
  }, shown.length ? /*#__PURE__*/React.createElement("div", {
    className: "list"
  }, shown.map((t, i) => /*#__PURE__*/React.createElement(TxRow, {
    key: i,
    t: t,
    ctx: ctx
  }))) : /*#__PURE__*/React.createElement(EmptyState, {
    icon: "clock",
    title: "No transactions yet",
    body: "Your deposits, bets and wins will show up here."
  })));
}

/* ---------------- DEPOSIT SHEET ---------------- */
function DepositSheet({
  ctx,
  onClose
}) {
  const [copied, setCopied] = useStateW(null);
  const copy = (txt, which) => {
    ctx.toast("Copied to clipboard", "info");
    setCopied(which);
    setTimeout(() => setCopied(null), 1500);
  };
  // simple deterministic QR-ish matrix
  const cells = [];
  for (let i = 0; i < 169; i++) {
    const r = Math.floor(i / 13),
      c = i % 13;
    const corner = r < 3 && c < 3 || r < 3 && c > 9 || r > 9 && c < 3;
    cells.push(corner || (r * 7 + c * 5 + (r ^ c) * 3) % 3 === 0);
  }
  return /*#__PURE__*/React.createElement(Sheet, {
    open: true,
    onClose: onClose,
    title: "Deposit USDT"
  }, /*#__PURE__*/React.createElement("div", {
    className: "banner banner-info",
    style: {
      marginBottom: 16
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "info",
    size: 18
  }), "Send only ", /*#__PURE__*/React.createElement("b", {
    style: {
      margin: "0 3px"
    }
  }, "USDT (TRC-20)"), " to this address."), /*#__PURE__*/React.createElement("div", {
    style: {
      width: 168,
      height: 168,
      margin: "0 auto 18px",
      padding: 12,
      background: "#fff",
      borderRadius: "var(--r-md)",
      display: "grid",
      gridTemplateColumns: "repeat(13,1fr)",
      gap: 1
    }
  }, cells.map((on, i) => /*#__PURE__*/React.createElement("div", {
    key: i,
    style: {
      background: on ? "#0a0d12" : "#fff",
      borderRadius: 1
    }
  }))), /*#__PURE__*/React.createElement("div", {
    className: "stack",
    style: {
      gap: 12
    }
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "balance-label",
    style: {
      marginBottom: 6
    }
  }, "Wallet address"), /*#__PURE__*/React.createElement("button", {
    className: "field center",
    onClick: () => copy(DEPOSIT_ADDR, "addr"),
    style: {
      justifyContent: "space-between",
      gap: 10,
      width: "100%"
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "mono",
    style: {
      fontSize: 13,
      wordBreak: "break-all",
      textAlign: "left"
    }
  }, DEPOSIT_ADDR), /*#__PURE__*/React.createElement(Icon, {
    name: copied === "addr" ? "check" : "copy",
    size: 18,
    style: {
      color: copied === "addr" ? "var(--win)" : "var(--gold-text)",
      flex: "0 0 auto"
    }
  }))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "balance-label",
    style: {
      marginBottom: 6
    }
  }, "Memo / tag ", /*#__PURE__*/React.createElement("span", {
    className: "muted",
    style: {
      textTransform: "none",
      letterSpacing: 0
    }
  }, "\xB7 required")), /*#__PURE__*/React.createElement("button", {
    className: "field center",
    onClick: () => copy(DEPOSIT_MEMO, "memo"),
    style: {
      justifyContent: "space-between",
      gap: 10,
      width: "100%"
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "mono",
    style: {
      fontSize: 15
    }
  }, DEPOSIT_MEMO), /*#__PURE__*/React.createElement(Icon, {
    name: copied === "memo" ? "check" : "copy",
    size: 18,
    style: {
      color: copied === "memo" ? "var(--win)" : "var(--gold-text)",
      flex: "0 0 auto"
    }
  })))), /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 8,
      marginTop: 16,
      justifyContent: "center"
    }
  }, /*#__PURE__*/React.createElement(Pill, {
    tone: "muted"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "clock",
    size: 12
  }), "~1 min \xB7 32 confirmations"), /*#__PURE__*/React.createElement(FairBadge, {
    small: true,
    onClick: () => {
      onClose();
      ctx.nav("fairness");
    }
  })), /*#__PURE__*/React.createElement(Btn, {
    variant: "gold",
    block: true,
    style: {
      marginTop: 18
    },
    onClick: () => {
      ctx.toast("Demo: +500 USDT credited", "win");
      ctx.setBalance(b => b + 500);
      onClose();
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 18,
    stroke: 2.2
  }), "Simulate confirmed deposit"));
}

/* ---------------- WITHDRAW SHEET ---------------- */
function WithdrawSheet({
  ctx,
  onClose
}) {
  const [amt, setAmt] = useStateW("");
  const [addr, setAddr] = useStateW("");
  const n = parseFloat(amt) || 0;
  const fee = 1;
  const insufficient = n > ctx.balance;
  const tooSmall = n > 0 && n < 10;
  const valid = n >= 10 && !insufficient && addr.length > 20;
  const recv = Math.max(0, n - fee);
  return /*#__PURE__*/React.createElement(Sheet, {
    open: true,
    onClose: onClose,
    title: "Withdraw USDT"
  }, /*#__PURE__*/React.createElement("div", {
    className: "stack",
    style: {
      gap: 14
    }
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement(AmountField, {
    label: "Amount",
    value: amt,
    onChange: setAmt,
    unit: ctx.cur.code,
    chips: ["10", "50", "Max"],
    onChip: c => setAmt(c === "Max" ? String(ctx.balance) : c)
  }), /*#__PURE__*/React.createElement("div", {
    className: "row-between",
    style: {
      marginTop: 8,
      fontSize: 12
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "muted"
  }, "Available: ", /*#__PURE__*/React.createElement("span", {
    className: "mono"
  }, ctx.fmtBalNum(ctx.balance))), /*#__PURE__*/React.createElement("span", {
    className: "muted"
  }, "Min 10 \xB7 Fee ", fee, " ", ctx.cur.code))), /*#__PURE__*/React.createElement("div", {
    className: "field"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flabel"
  }, "Destination address (TRC-20)"), /*#__PURE__*/React.createElement("div", {
    className: "finput"
  }, /*#__PURE__*/React.createElement("input", {
    value: addr,
    onChange: e => setAddr(e.target.value),
    placeholder: "T\u2026",
    style: {
      fontSize: 14
    }
  }))), insufficient && /*#__PURE__*/React.createElement("div", {
    className: "banner banner-loss"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "warn",
    size: 18
  }), "Insufficient funds \u2014 reduce the amount."), tooSmall && !insufficient && /*#__PURE__*/React.createElement("div", {
    className: "banner banner-warn"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "warn",
    size: 18
  }), "Minimum withdrawal is 10 ", ctx.cur.code, "."), /*#__PURE__*/React.createElement("div", {
    className: "readout"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, "Network fee"), /*#__PURE__*/React.createElement("div", {
    className: "v mono"
  }, fmt.usdt(fee), " ", ctx.cur.code)), /*#__PURE__*/React.createElement("div", {
    className: "ro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, "You receive"), /*#__PURE__*/React.createElement("div", {
    className: "v mono win"
  }, ctx.fmtBalNum(recv))))), /*#__PURE__*/React.createElement(Btn, {
    variant: valid ? "gold" : "ghost",
    block: true,
    style: {
      marginTop: 18,
      opacity: valid ? 1 : 0.5,
      pointerEvents: valid ? "auto" : "none"
    },
    onClick: () => {
      ctx.setBalance(b => b - n);
      ctx.toast("Withdrawal submitted · 4/32 confirmations", "info");
      onClose();
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "arrowUp",
    size: 18,
    stroke: 2.2
  }), "Withdraw ", n > 0 ? ctx.fmtBalNum(n) : ""));
}
Object.assign(window, {
  Wallet,
  DepositSheet,
  WithdrawSheet,
  TxRow
});
})();

;(function(){
/* ============================================================
   AURUM — Profile / Responsible-gaming center
   ============================================================ */
const {
  useState: useStateP
} = React;
function StatTile({
  k,
  v,
  tone
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "card card-pad",
    style: {
      flex: 1,
      textAlign: "center",
      padding: "13px 8px"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "mono",
    style: {
      fontWeight: 800,
      fontSize: 19,
      color: tone || "var(--text-pri)"
    }
  }, v), /*#__PURE__*/React.createElement("div", {
    className: "muted",
    style: {
      fontSize: 11,
      marginTop: 3
    }
  }, k));
}
function LimitRow({
  ic,
  title,
  sub,
  value,
  on,
  onToggle,
  danger
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "li tx-row",
    style: {
      alignItems: "center"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "tx-ic",
    style: {
      background: danger ? "var(--loss-soft)" : "var(--bg-3)"
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: ic,
    size: 19,
    style: {
      color: danger ? "var(--loss)" : "var(--gold-text)"
    }
  })), /*#__PURE__*/React.createElement("div", {
    className: "tx-main"
  }, /*#__PURE__*/React.createElement("div", {
    className: "t1"
  }, title), /*#__PURE__*/React.createElement("div", {
    className: "t2"
  }, sub)), value ? /*#__PURE__*/React.createElement("span", {
    className: "mono sec",
    style: {
      fontWeight: 700,
      fontSize: 13
    }
  }, value) : /*#__PURE__*/React.createElement(Switch, {
    on: on,
    onChange: onToggle
  }));
}
function Profile({
  ctx
}) {
  const [depLimit, setDepLimit] = useStateP(true);
  const [lossLimit, setLossLimit] = useStateP(false);
  const [reality, setReality] = useStateP(true);
  const [excluded, setExcluded] = useStateP(false);
  const [copied, setCopied] = useStateP(false);
  if (excluded) {
    return /*#__PURE__*/React.createElement("div", {
      className: "tg-page fade-in"
    }, /*#__PURE__*/React.createElement(ScreenHeader, {
      title: "Profile"
    }), /*#__PURE__*/React.createElement(Card, {
      pad: true,
      style: {
        textAlign: "center",
        padding: "30px 20px"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        width: 70,
        height: 70,
        borderRadius: 20,
        margin: "0 auto 18px",
        background: "var(--loss-soft)",
        display: "grid",
        placeItems: "center"
      }
    }, /*#__PURE__*/React.createElement(Icon, {
      name: "lock",
      size: 32,
      style: {
        color: "var(--loss)"
      }
    })), /*#__PURE__*/React.createElement("h2", {
      style: {
        margin: "0 0 8px",
        fontSize: 20
      }
    }, "Account self-excluded"), /*#__PURE__*/React.createElement("p", {
      className: "sec",
      style: {
        fontSize: 14,
        lineHeight: 1.55,
        margin: "0 auto 20px",
        maxWidth: 280
      }
    }, "Play is paused until ", /*#__PURE__*/React.createElement("b", {
      className: "mono",
      style: {
        color: "var(--text-pri)"
      }
    }, "Jun 30, 2026"), ". Betting is disabled. You can still withdraw your balance."), /*#__PURE__*/React.createElement(Btn, {
      variant: "ghost",
      block: true,
      onClick: () => setExcluded(false)
    }, "Withdraw remaining balance"), /*#__PURE__*/React.createElement("p", {
      className: "muted",
      style: {
        fontSize: 11,
        marginTop: 16
      }
    }, "Need help now? Contact a support line \u2014 link in menu.")));
  }
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page fade-in"
  }, /*#__PURE__*/React.createElement(ScreenHeader, {
    title: "Profile",
    right: /*#__PURE__*/React.createElement("button", {
      className: "tg-iconbtn",
      onClick: () => ctx.openSheet("menu")
    }, /*#__PURE__*/React.createElement(Icon, {
      name: "settings",
      size: 20
    }))
  }), /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 14
    }
  }, /*#__PURE__*/React.createElement(Avatar, {
    name: "aria_w",
    size: 58,
    style: {
      fontSize: 22
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontWeight: 800,
      fontSize: 19
    }
  }, "aria_w"), /*#__PURE__*/React.createElement(Pill, {
    tone: "gold"
  }, "VIP \xB7 Gold")), /*#__PURE__*/React.createElement("div", {
    className: "muted",
    style: {
      fontSize: 12,
      marginTop: 3
    }
  }, "Member since 2024 \xB7 Verified"))), /*#__PURE__*/React.createElement("div", {
    className: "flex",
    style: {
      gap: 10,
      marginTop: 18
    }
  }, /*#__PURE__*/React.createElement(StatTile, {
    k: "Wagered",
    v: fmt.usdt(76400, 0)
  }), /*#__PURE__*/React.createElement(StatTile, {
    k: "Net profit",
    v: "+" + fmt.usdt(8200, 0),
    tone: "var(--win)"
  }), /*#__PURE__*/React.createElement(StatTile, {
    k: "Win rate",
    v: "51.4%"
  })), /*#__PURE__*/React.createElement(Card, {
    pad: true,
    style: {
      marginTop: 12
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "row-between",
    style: {
      marginBottom: 9
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontWeight: 700,
      fontSize: 14
    }
  }, "Progress to Platinum"), /*#__PURE__*/React.createElement("span", {
    className: "mono sec",
    style: {
      fontSize: 12
    }
  }, "76.4k / 100k")), /*#__PURE__*/React.createElement("div", {
    style: {
      height: 8,
      borderRadius: 9,
      background: "var(--bg-3)",
      overflow: "hidden"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: "76%",
      height: "100%",
      background: "var(--grad-gold)",
      boxShadow: "var(--glow-gold)"
    }
  }))), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", null, "Refer & earn")), /*#__PURE__*/React.createElement(Card, {
    pad: true,
    style: {
      background: "radial-gradient(120% 120% at 100% 0%, rgba(212,175,55,0.16), var(--bg-2) 60%)"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 11
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: 40,
      height: 40,
      borderRadius: 11,
      background: "var(--gold-text)",
      display: "grid",
      placeItems: "center"
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "gift",
    size: 22,
    style: {
      color: "#0a0d12"
    }
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 700
    }
  }, "Earn 25% of the house edge"), /*#__PURE__*/React.createElement("div", {
    className: "muted",
    style: {
      fontSize: 12
    }
  }, "from everyone you invite, forever"))), /*#__PURE__*/React.createElement("button", {
    className: "field center",
    onClick: () => {
      setCopied(true);
      ctx.toast("Referral link copied", "info");
      setTimeout(() => setCopied(false), 1500);
    },
    style: {
      justifyContent: "space-between",
      width: "100%",
      marginTop: 12
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "mono",
    style: {
      fontSize: 13
    }
  }, "t.me/aurum_bot?start=aria_w"), /*#__PURE__*/React.createElement(Icon, {
    name: copied ? "check" : "copy",
    size: 18,
    style: {
      color: copied ? "var(--win)" : "var(--gold-text)"
    }
  }))), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", null, "Responsible gaming"), /*#__PURE__*/React.createElement("span", {
    className: "verified-stamp",
    style: {
      color: "var(--text-muted)",
      fontSize: 11
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "shield",
    size: 13
  }), "Always on")), /*#__PURE__*/React.createElement(Card, {
    style: {
      padding: "2px 14px"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "list"
  }, /*#__PURE__*/React.createElement(LimitRow, {
    ic: "wallet",
    title: "Daily deposit limit",
    sub: depLimit ? "Capped at 500 USDT / day" : "No limit set",
    on: depLimit,
    onToggle: setDepLimit
  }), /*#__PURE__*/React.createElement(LimitRow, {
    ic: "trend",
    title: "Loss limit",
    sub: lossLimit ? "Capped at 200 USDT / day" : "No limit set",
    on: lossLimit,
    onToggle: setLossLimit
  }), /*#__PURE__*/React.createElement(LimitRow, {
    ic: "clock",
    title: "Reality check",
    sub: reality ? "Reminder every 60 min" : "Off",
    on: reality,
    onToggle: setReality
  }), /*#__PURE__*/React.createElement(LimitRow, {
    ic: "info",
    title: "Session time today",
    sub: "Across all games",
    value: "1h 12m"
  }))), /*#__PURE__*/React.createElement(Card, {
    style: {
      padding: "2px 14px",
      marginTop: 12,
      borderColor: "var(--border-gold)"
    }
  }, /*#__PURE__*/React.createElement("button", {
    className: "li tx-row",
    onClick: () => setExcluded(true),
    style: {
      width: "100%",
      textAlign: "left"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "tx-ic",
    style: {
      background: "var(--loss-soft)"
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "lock",
    size: 19,
    style: {
      color: "var(--loss)"
    }
  })), /*#__PURE__*/React.createElement("div", {
    className: "tx-main"
  }, /*#__PURE__*/React.createElement("div", {
    className: "t1",
    style: {
      color: "var(--loss)"
    }
  }, "Self-exclude"), /*#__PURE__*/React.createElement("div", {
    className: "t2"
  }, "Pause your account for 30 days or more")), /*#__PURE__*/React.createElement(Icon, {
    name: "chevR",
    size: 18,
    className: "muted"
  }))), /*#__PURE__*/React.createElement("p", {
    className: "muted",
    style: {
      fontSize: 11,
      textAlign: "center",
      marginTop: 20,
      lineHeight: 1.5
    }
  }, "Gambling can be addictive. 18+ only.", /*#__PURE__*/React.createElement("br", null), "If it stops being fun, take a break."));
}
Object.assign(window, {
  Profile,
  StatTile,
  LimitRow
});
})();

;(function(){
/* ============================================================
   AURUM — Crash (hero). Curve renderer with 3 treatments,
   full state machine, auto-cashout, live players, history row.
   variant: "area" | "neon" | "ribbon"
   ============================================================ */
const {
  useState: useStateCr,
  useEffect: useEffectCr,
  useRef: useRefCr,
  useMemo: useMemoCr
} = React;

/* curve geometry from a list of {t, m} */
function buildCurve(pts, W, H, maxM) {
  if (pts.length < 2) return {
    line: "",
    area: "",
    hx: 0,
    hy: H
  };
  const pad = 8;
  const top = 14,
    bot = H - 10;
  const xAt = i => pad + i / (pts.length - 1) * (W - pad * 2);
  const yAt = m => {
    const lo = Math.log(1),
      hi = Math.log(Math.max(maxM, 1.6));
    const f = (Math.log(m) - lo) / (hi - lo || 1);
    return bot - f * (bot - top);
  };
  let line = "";
  pts.forEach((p, i) => {
    line += (i === 0 ? "M" : "L") + xAt(i).toFixed(1) + " " + yAt(p.m).toFixed(1) + " ";
  });
  const last = pts.length - 1;
  const area = line + `L${xAt(last).toFixed(1)} ${bot} L${xAt(0).toFixed(1)} ${bot} Z`;
  return {
    line,
    area,
    hx: xAt(last),
    hy: yAt(pts[last].m)
  };
}
function CrashCurve({
  pts,
  mult,
  phase,
  variant,
  color
}) {
  const W = 320,
    H = 188;
  const maxM = Math.max(mult * 1.05, 1.8);
  const {
    line,
    area,
    hx,
    hy
  } = buildCurve(pts, W, H, maxM);
  const crashed = phase === "crashed";
  const stroke = crashed ? "var(--loss)" : color;
  return /*#__PURE__*/React.createElement("svg", {
    viewBox: `0 0 ${W} ${H}`,
    width: "100%",
    height: H,
    preserveAspectRatio: "none",
    style: {
      display: "block"
    }
  }, /*#__PURE__*/React.createElement("defs", null, /*#__PURE__*/React.createElement("linearGradient", {
    id: "crFill",
    x1: "0",
    y1: "0",
    x2: "0",
    y2: "1"
  }, /*#__PURE__*/React.createElement("stop", {
    offset: "0%",
    stopColor: stroke,
    stopOpacity: "0.34"
  }), /*#__PURE__*/React.createElement("stop", {
    offset: "100%",
    stopColor: stroke,
    stopOpacity: "0"
  })), /*#__PURE__*/React.createElement("linearGradient", {
    id: "crStroke",
    x1: "0",
    y1: "1",
    x2: "1",
    y2: "0"
  }, /*#__PURE__*/React.createElement("stop", {
    offset: "0%",
    stopColor: "#3fcf8e"
  }), /*#__PURE__*/React.createElement("stop", {
    offset: "55%",
    stopColor: "var(--gold-bright)"
  }), /*#__PURE__*/React.createElement("stop", {
    offset: "100%",
    stopColor: "#ff7a45"
  })), /*#__PURE__*/React.createElement("filter", {
    id: "crGlow",
    x: "-40%",
    y: "-40%",
    width: "180%",
    height: "180%"
  }, /*#__PURE__*/React.createElement("feGaussianBlur", {
    stdDeviation: "3.4",
    result: "b"
  }), /*#__PURE__*/React.createElement("feMerge", null, /*#__PURE__*/React.createElement("feMergeNode", {
    in: "b"
  }), /*#__PURE__*/React.createElement("feMergeNode", {
    in: "SourceGraphic"
  })))), variant === "neon" && [0.25, 0.5, 0.75].map(f => /*#__PURE__*/React.createElement("line", {
    key: f,
    x1: "0",
    y1: H * f,
    x2: W,
    y2: H * f,
    stroke: "var(--border)",
    strokeWidth: "1"
  })), variant === "area" && /*#__PURE__*/React.createElement("path", {
    d: area,
    fill: "url(#crFill)"
  }), variant === "ribbon" && /*#__PURE__*/React.createElement("path", {
    d: area,
    fill: "url(#crFill)"
  }), /*#__PURE__*/React.createElement("path", {
    d: line,
    fill: "none",
    stroke: crashed ? "var(--loss)" : variant === "neon" ? "url(#crStroke)" : stroke,
    strokeWidth: variant === "ribbon" ? 5 : 3,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    filter: variant === "neon" ? "url(#crGlow)" : undefined,
    style: {
      transition: "stroke .15s"
    }
  }), !crashed && pts.length > 1 && /*#__PURE__*/React.createElement("g", null, /*#__PURE__*/React.createElement("circle", {
    cx: hx,
    cy: hy,
    r: variant === "neon" ? 9 : 6,
    fill: stroke,
    opacity: "0.25"
  }, /*#__PURE__*/React.createElement("animate", {
    attributeName: "r",
    values: variant === "neon" ? "7;13;7" : "5;9;5",
    dur: "1.1s",
    repeatCount: "indefinite"
  })), /*#__PURE__*/React.createElement("circle", {
    cx: hx,
    cy: hy,
    r: variant === "neon" ? 4.5 : 4,
    fill: variant === "neon" ? "#fff" : stroke
  })), crashed && pts.length > 1 && /*#__PURE__*/React.createElement("text", {
    x: hx,
    y: Math.max(hy - 10, 16),
    textAnchor: "end",
    fill: "var(--loss)",
    fontFamily: "var(--font-mono)",
    fontWeight: "800",
    fontSize: "13"
  }, "\u2715 ", fmt.mult(mult)));
}
function HistoryRow({
  history
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "center noscroll",
    style: {
      gap: 6,
      overflowX: "auto",
      padding: "2px 0"
    }
  }, history.map((h, i) => /*#__PURE__*/React.createElement("span", {
    key: i,
    className: "mono",
    style: {
      flex: "0 0 auto",
      fontSize: 11,
      fontWeight: 700,
      padding: "4px 8px",
      borderRadius: 7,
      background: h >= 2 ? "var(--win-soft)" : "var(--bg-3)",
      color: h >= 2 ? "var(--win)" : "var(--text-muted)"
    }
  }, h.toFixed(2), "\xD7")));
}
function CrashGame({
  ctx,
  variant: variantProp
}) {
  const [variant, setVariant] = useStateCr(variantProp || "area");
  const [phase, setPhase] = useStateCr("betting"); // betting | running | crashed
  const [mult, setMult] = useStateCr(1.0);
  const [count, setCount] = useStateCr(5.0);
  const [pts, setPts] = useStateCr([{
    t: 0,
    m: 1
  }]);
  const [history, setHistory] = useStateCr(CRASH_HISTORY.slice());
  const [bet, setBet] = useStateCr("25");
  const [auto, setAuto] = useStateCr("2.00");
  const [placed, setPlaced] = useStateCr(false); // bet committed for this round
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
    setMult(1);
    setPts([{
      t: 0,
      m: 1
    }]);
    setCashedAt(null);
    setLastWin(null);
    cashedRef.current = null;
    let c = 5.0;
    cdRef.current = setInterval(() => {
      c -= 0.1;
      if (c <= 0) {
        clearInterval(cdRef.current);
        startRunning();
      }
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
        setMult(cm);
        setPts(p => [...p, {
          t: dt,
          m: cm
        }]);
        setPhase("crashed");
        setHistory(h => [cm, ...h].slice(0, 14));
        if (placedRef.current && cashedRef.current == null) ctx.toast("Crashed — bet lost", "loss");
        setTimeout(() => {
          placedRef.current = false;
          setPlaced(false);
          setPhase("betting");
          setCount(5);
        }, 2600);
        return;
      }
      setMult(m);
      setPts(p => p.length > 240 ? p : [...p, {
        t: dt,
        m
      }]);
      if (placedRef.current && cashedRef.current == null && autoRef.current && m >= autoRef.current) doCashout(m, true);
    }, 55);
  }
  useEffectCr(() => () => {
    clearInterval(loopRef.current);
    clearInterval(cdRef.current);
  }, []);
  function doCashout(atMult, isAuto) {
    if (cashedRef.current != null) return;
    const m = atMult || mult;
    const profit = betRef.current * m;
    cashedRef.current = m;
    setCashedAt(m);
    setLastWin(profit);
    ctx.setBalance(b => b + profit);
    ctx.toast(`${isAuto ? "Auto " : ""}cashed out at ${fmt.mult(m)} · +${ctx.fmtBalNum(profit)}`, "win");
  }
  const n = parseFloat(bet) || 0;
  const insufficient = n > ctx.balance;
  const liveColor = mult >= 5 ? "#ff7a45" : mult >= 2 ? "var(--gold-bright)" : "#3fcf8e";

  // main button by phase
  let mb;
  if (phase === "betting") mb = {
    label: placed ? "Bet placed · waiting" : "Place bet",
    sub: placed ? null : ctx.fmtBalNum(n),
    tone: undefined,
    disabled: insufficient || placed,
    icon: placed ? "check" : "bolt",
    onClick: () => {
      if (!placed) {
        ctx.setBalance(b => b - n);
        placedRef.current = true;
        setPlaced(true);
      }
    }
  };else if (phase === "running" && placed && cashedAt == null) mb = {
    label: "Cash out",
    sub: ctx.fmtBalNum(n * mult),
    tone: "win",
    icon: "arrowUp",
    onClick: () => doCashout(mult, false)
  };else if (phase === "running") mb = {
    label: cashedAt ? `Cashed ${fmt.mult(cashedAt)}` : "Round in progress",
    disabled: true,
    tone: cashedAt ? "win" : undefined
  };else mb = {
    label: "Round over",
    disabled: true
  };
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page has-mainbtn fade-in"
  }, /*#__PURE__*/React.createElement(ScreenHeader, {
    title: "Crash",
    sub: "0.01 \u2013 1000 USDT",
    onBack: ctx.back,
    right: /*#__PURE__*/React.createElement("div", {
      className: "center",
      style: {
        gap: 6
      }
    }, /*#__PURE__*/React.createElement(Pill, {
      tone: "loss",
      live: true
    }, "Live"), /*#__PURE__*/React.createElement(FairBadge, {
      small: true,
      onClick: () => ctx.nav("fairness")
    }))
  }), /*#__PURE__*/React.createElement(Card, {
    style: {
      padding: 12,
      position: "relative",
      overflow: "hidden"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      inset: 0,
      background: phase === "crashed" ? "radial-gradient(80% 80% at 50% 30%, var(--loss-soft), transparent 70%)" : "radial-gradient(90% 90% at 50% 20%, rgba(212,175,55,0.08), transparent 70%)",
      pointerEvents: "none",
      transition: "background .3s"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: "relative",
      textAlign: "center",
      paddingTop: 6
    }
  }, phase === "betting" ? /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "muted",
    style: {
      fontSize: 12,
      fontWeight: 700,
      letterSpacing: "0.08em",
      textTransform: "uppercase"
    }
  }, "Next round in"), /*#__PURE__*/React.createElement("div", {
    className: "mono",
    style: {
      fontFamily: "var(--font-display)",
      fontWeight: 800,
      fontSize: 52,
      letterSpacing: "-0.03em",
      lineHeight: 1.05
    }
  }, count.toFixed(1), "s")) : /*#__PURE__*/React.createElement("div", {
    className: "mono",
    style: {
      fontFamily: "var(--font-display)",
      fontWeight: 800,
      fontSize: 56,
      letterSpacing: "-0.03em",
      lineHeight: 1,
      color: phase === "crashed" ? "var(--loss)" : liveColor,
      transition: "color .2s",
      textShadow: phase === "running" ? "0 0 30px rgba(212,175,55,0.4)" : "none"
    }
  }, fmt.mult(mult))), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 6
    }
  }, /*#__PURE__*/React.createElement(CrashCurve, {
    pts: pts,
    mult: mult,
    phase: phase,
    variant: variant,
    color: "var(--gold-bright)"
  })), cashedAt && phase === "running" && /*#__PURE__*/React.createElement("div", {
    className: "banner banner-win",
    style: {
      position: "absolute",
      left: 12,
      right: 12,
      bottom: 12,
      justifyContent: "center"
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 16
  }), "Cashed out at ", fmt.mult(cashedAt), " \xB7 +", ctx.fmtBalNum(lastWin))), /*#__PURE__*/React.createElement("div", {
    className: "center",
    style: {
      gap: 8,
      marginTop: 12
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "muted",
    style: {
      fontSize: 11,
      fontWeight: 700,
      textTransform: "uppercase",
      letterSpacing: "0.06em"
    }
  }, "Curve"), /*#__PURE__*/React.createElement(Seg, {
    options: [{
      v: "area",
      label: "Area"
    }, {
      v: "neon",
      label: "Neon"
    }, {
      v: "ribbon",
      label: "Ribbon"
    }],
    value: variant,
    onChange: setVariant
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 12
    }
  }, /*#__PURE__*/React.createElement(HistoryRow, {
    history: history
  })), /*#__PURE__*/React.createElement("div", {
    className: "flex",
    style: {
      gap: 10,
      marginTop: 14
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1
    }
  }, /*#__PURE__*/React.createElement(AmountField, {
    label: "Bet",
    value: bet,
    onChange: setBet,
    unit: ctx.cur.code,
    chips: ["½", "2×", "Max"],
    onChip: c => setBet(c === "Max" ? String(ctx.balance) : c === "½" ? String(+(n / 2).toFixed(2)) : String(+(n * 2).toFixed(2)))
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "field"
  }, /*#__PURE__*/React.createElement("div", {
    className: "flabel"
  }, "Auto cash-out"), /*#__PURE__*/React.createElement("div", {
    className: "finput"
  }, /*#__PURE__*/React.createElement("input", {
    inputMode: "decimal",
    value: auto,
    onChange: e => setAuto(e.target.value.replace(/[^0-9.]/g, ""))
  }), /*#__PURE__*/React.createElement("span", {
    className: "unit"
  }, "\xD7"))), /*#__PURE__*/React.createElement("div", {
    className: "readout",
    style: {
      marginTop: 8
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "ro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, "Win chance"), /*#__PURE__*/React.createElement("div", {
    className: "v"
  }, auto ? Math.min(99, 99 / parseFloat(auto || 2)).toFixed(1) : "—", "%"))))), insufficient && /*#__PURE__*/React.createElement("div", {
    className: "banner banner-loss",
    style: {
      marginTop: 12
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "warn",
    size: 18
  }), "Insufficient balance for this bet."), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", {
    style: {
      fontSize: 15
    }
  }, "Live players"), /*#__PURE__*/React.createElement("span", {
    className: "muted",
    style: {
      fontSize: 12
    }
  }, PLAYERS.length, " in round")), /*#__PURE__*/React.createElement(Card, {
    style: {
      padding: "2px 14px"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "list"
  }, PLAYERS.map(p => {
    const out = p.status === "out";
    return /*#__PURE__*/React.createElement("div", {
      className: "li tx-row",
      key: p.n,
      style: {
        padding: "9px 2px"
      }
    }, /*#__PURE__*/React.createElement(Avatar, {
      name: p.n,
      size: 28
    }), /*#__PURE__*/React.createElement("div", {
      className: "tx-main"
    }, /*#__PURE__*/React.createElement("div", {
      className: "t1",
      style: {
        fontSize: 13
      }
    }, p.n)), out ? /*#__PURE__*/React.createElement(Pill, {
      tone: "win"
    }, fmt.mult(p.cashed)) : /*#__PURE__*/React.createElement(Pill, {
      tone: "muted"
    }, /*#__PURE__*/React.createElement("span", {
      className: "spinner",
      style: {
        width: 9,
        height: 9,
        borderWidth: 1.5
      }
    }), "in"), /*#__PURE__*/React.createElement("span", {
      className: "tx-amt mono",
      style: {
        fontSize: 13,
        color: out ? "var(--win)" : "var(--text-sec)",
        minWidth: 56
      }
    }, out ? "+" + ctx.fmtBalNum(p.bet * p.cashed) : ctx.fmtBalNum(p.bet)));
  }))), /*#__PURE__*/React.createElement(MainButton, {
    config: mb
  }));
}
Object.assign(window, {
  CrashGame,
  CrashCurve,
  HistoryRow
});
})();

;(function(){
/* ============================================================
   AURUM — Mines, Dice, Plinko
   ============================================================ */
const {
  useState: useStateG,
  useEffect: useEffectG,
  useRef: useRefG
} = React;
function GameTop({
  ctx,
  title,
  sub
}) {
  return /*#__PURE__*/React.createElement(ScreenHeader, {
    title: title,
    sub: sub,
    onBack: ctx.back,
    right: /*#__PURE__*/React.createElement("div", {
      className: "center",
      style: {
        gap: 6
      }
    }, /*#__PURE__*/React.createElement(Pill, {
      tone: "muted",
      style: {
        height: 22
      }
    }, "RTP 99%"), /*#__PURE__*/React.createElement(FairBadge, {
      small: true,
      onClick: () => ctx.nav("fairness")
    }))
  });
}

/* ===================== MINES ===================== */
function Mines({
  ctx
}) {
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
  function multAfter(k) {
    let m = 1;
    for (let i = 0; i < k; i++) m *= (SIZE - i) / (safe - i);
    return m * 0.99;
  }
  const curMult = multAfter(picks);
  const nextMult = multAfter(picks + 1);
  function start() {
    const set = new Set();
    while (set.size < mines) set.add(Math.floor(Math.random() * SIZE));
    setMineSet(set);
    setCells(Array(SIZE).fill(null));
    setPicks(0);
    setDead(false);
    setActive(true);
    ctx.setBalance(b => b - n);
  }
  function pick(i) {
    if (!active || dead || cells[i]) return;
    const c = cells.slice();
    if (mineSet.has(i)) {
      c[i] = "mine";
      mineSet.forEach(m => {
        if (!c[m]) c[m] = "mine-rev";
      });
      setCells(c);
      setDead(true);
      setActive(false);
      ctx.toast("Hit a mine — bet lost", "loss");
    } else {
      c[i] = "gem";
      setCells(c);
      setPicks(picks + 1);
    }
  }
  function cashout() {
    const win = n * curMult;
    ctx.setBalance(b => b + win);
    setActive(false);
    ctx.toast(`Cashed out · +${ctx.fmtBalNum(win)}`, "win");
    mineSet.forEach(m => setCells(cc => {
      const x = cc.slice();
      if (!x[m]) x[m] = "mine-rev";
      return x;
    }));
  }
  const mb = active ? picks > 0 ? {
    label: "Cash out",
    sub: ctx.fmtBalNum(n * curMult),
    tone: "win",
    icon: "arrowUp",
    onClick: cashout
  } : {
    label: "Pick a tile…",
    disabled: true
  } : {
    label: "Place bet & start",
    sub: ctx.fmtBalNum(n),
    icon: "bolt",
    disabled: n > ctx.balance,
    onClick: start
  };
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page has-mainbtn fade-in"
  }, /*#__PURE__*/React.createElement(GameTop, {
    ctx: ctx,
    title: "Mines",
    sub: "Find the gems"
  }), /*#__PURE__*/React.createElement(Card, {
    pad: true
  }, /*#__PURE__*/React.createElement("div", {
    className: "row-between",
    style: {
      marginBottom: 12
    }
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "muted",
    style: {
      fontSize: 11,
      fontWeight: 700,
      textTransform: "uppercase",
      letterSpacing: "0.06em"
    }
  }, "Multiplier"), /*#__PURE__*/React.createElement("div", {
    className: "mono",
    style: {
      fontFamily: "var(--font-display)",
      fontWeight: 800,
      fontSize: 30,
      color: "var(--gold-bright)"
    }
  }, fmt.mult(active ? curMult : 1))), /*#__PURE__*/React.createElement("div", {
    style: {
      textAlign: "right"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "muted",
    style: {
      fontSize: 11
    }
  }, "Next tile"), /*#__PURE__*/React.createElement("div", {
    className: "mono win",
    style: {
      fontWeight: 700,
      fontSize: 15
    }
  }, fmt.mult(nextMult)))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "grid",
      gridTemplateColumns: "repeat(5,1fr)",
      gap: 8
    }
  }, cells.map((c, i) => /*#__PURE__*/React.createElement("button", {
    key: i,
    onClick: () => pick(i),
    disabled: !active,
    style: {
      aspectRatio: "1",
      borderRadius: 12,
      border: "1px solid var(--border)",
      display: "grid",
      placeItems: "center",
      fontSize: 24,
      background: c === "gem" ? "var(--win-soft)" : c === "mine" ? "var(--loss-soft)" : c === "mine-rev" ? "rgba(255,255,255,0.03)" : "var(--bg-3)",
      borderColor: c === "gem" ? "oklch(0.78 0.13 158 / 0.5)" : c === "mine" ? "oklch(0.68 0.18 22 / 0.6)" : "var(--border)",
      transform: c ? "scale(1)" : "scale(1)",
      transition: "all .15s var(--ease-spring)",
      opacity: !active && !c ? 0.5 : 1
    }
  }, c === "gem" ? "💎" : c === "mine" || c === "mine-rev" ? "💣" : "")))), !active && /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", {
    style: {
      fontSize: 15
    }
  }, "Mines"), /*#__PURE__*/React.createElement("span", {
    className: "mono sec"
  }, mines)), /*#__PURE__*/React.createElement("div", {
    className: "chip-row"
  }, [1, 3, 5, 10].map(m => /*#__PURE__*/React.createElement(Chip, {
    key: m,
    active: mines === m,
    onClick: () => setMines(m)
  }, m)))), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 14
    }
  }, /*#__PURE__*/React.createElement(AmountField, {
    label: "Bet",
    value: bet,
    onChange: setBet,
    unit: ctx.cur.code,
    chips: ["½", "2×", "Max"],
    onChip: c => setBet(c === "Max" ? String(ctx.balance) : c === "½" ? String(+(n / 2).toFixed(2)) : String(+(n * 2).toFixed(2)))
  })), /*#__PURE__*/React.createElement(MainButton, {
    config: mb
  }));
}

/* ===================== DICE ===================== */
function Dice({
  ctx
}) {
  const [target, setTarget] = useStateG(50);
  const [over, setOver] = useStateG(true);
  const [bet, setBet] = useStateG("25");
  const [roll, setRoll] = useStateG(null);
  const [rolling, setRolling] = useStateG(false);
  const [won, setWon] = useStateG(null);
  const n = parseFloat(bet) || 0;
  const chance = over ? 100 - target : target;
  const mult = chance > 0 ? 99 / chance : 0;
  function doRoll() {
    if (rolling || n > ctx.balance) return;
    setRolling(true);
    setWon(null);
    ctx.setBalance(b => b - n);
    const final = Math.round(Math.random() * 1000) / 10;
    let i = 0;
    const iv = setInterval(() => {
      setRoll(Math.round(Math.random() * 1000) / 10);
      if (++i > 12) {
        clearInterval(iv);
        finish(final);
      }
    }, 45);
  }
  function finish(final) {
    setRoll(final);
    setRolling(false);
    const win = over ? final > target : final < target;
    if (win) {
      const w = n * mult;
      ctx.setBalance(b => b + w);
      setWon(true);
      ctx.toast(`Rolled ${final.toFixed(2)} · +${ctx.fmtBalNum(w)}`, "win");
    } else {
      setWon(false);
      ctx.toast(`Rolled ${final.toFixed(2)} · lost`, "loss");
    }
  }
  const pct = target;
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page has-mainbtn fade-in"
  }, /*#__PURE__*/React.createElement(GameTop, {
    ctx: ctx,
    title: "Dice",
    sub: "Roll over or under"
  }), /*#__PURE__*/React.createElement(Card, {
    pad: true
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      textAlign: "center",
      marginBottom: 18
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "mono",
    style: {
      fontFamily: "var(--font-display)",
      fontWeight: 800,
      fontSize: 52,
      letterSpacing: "-0.02em",
      color: roll == null ? "var(--text-muted)" : won === true ? "var(--win)" : won === false ? "var(--loss)" : "var(--text-pri)",
      transition: "color .2s"
    }
  }, roll == null ? "00.00" : roll.toFixed(2))), /*#__PURE__*/React.createElement("div", {
    style: {
      position: "relative",
      height: 38,
      marginBottom: 6
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      top: 14,
      left: 0,
      right: 0,
      height: 10,
      borderRadius: 9,
      background: "var(--bg-3)",
      overflow: "hidden"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      top: 0,
      bottom: 0,
      left: over ? `${pct}%` : 0,
      right: over ? 0 : `${100 - pct}%`,
      background: "var(--win-soft)"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      top: 0,
      bottom: 0,
      left: over ? 0 : `${pct}%`,
      right: over ? `${100 - pct}%` : 0,
      background: "var(--loss-soft)"
    }
  })), /*#__PURE__*/React.createElement("input", {
    type: "range",
    min: "2",
    max: "98",
    value: target,
    onChange: e => setTarget(+e.target.value),
    style: {
      position: "absolute",
      top: 8,
      left: 0,
      width: "100%",
      margin: 0,
      accentColor: "var(--gold)",
      height: 22
    }
  })), /*#__PURE__*/React.createElement("div", {
    className: "row-between mono",
    style: {
      fontSize: 11,
      color: "var(--text-muted)"
    }
  }, /*#__PURE__*/React.createElement("span", null, "0"), /*#__PURE__*/React.createElement("span", {
    style: {
      color: "var(--gold-text)",
      fontWeight: 700
    }
  }, "Target ", target), /*#__PURE__*/React.createElement("span", null, "100"))), /*#__PURE__*/React.createElement("div", {
    className: "flex",
    style: {
      gap: 10,
      marginTop: 12
    }
  }, /*#__PURE__*/React.createElement(Seg, {
    options: [{
      v: "under",
      label: "Roll Under"
    }, {
      v: "over",
      label: "Roll Over"
    }],
    value: over ? "over" : "under",
    onChange: v => setOver(v === "over")
  })), /*#__PURE__*/React.createElement("div", {
    className: "readout",
    style: {
      marginTop: 12
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "ro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, "Multiplier"), /*#__PURE__*/React.createElement("div", {
    className: "v mono"
  }, fmt.mult(mult))), /*#__PURE__*/React.createElement("div", {
    className: "ro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, "Win chance"), /*#__PURE__*/React.createElement("div", {
    className: "v mono"
  }, chance.toFixed(0), "%")), /*#__PURE__*/React.createElement("div", {
    className: "ro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, "Payout"), /*#__PURE__*/React.createElement("div", {
    className: "v mono win"
  }, ctx.fmtBalNum(n * mult)))), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 12
    }
  }, /*#__PURE__*/React.createElement(AmountField, {
    label: "Bet",
    value: bet,
    onChange: setBet,
    unit: ctx.cur.code,
    chips: ["½", "2×", "Max"],
    onChip: c => setBet(c === "Max" ? String(ctx.balance) : c === "½" ? String(+(n / 2).toFixed(2)) : String(+(n * 2).toFixed(2)))
  })), /*#__PURE__*/React.createElement(MainButton, {
    config: {
      label: rolling ? "Rolling…" : "Roll dice",
      sub: rolling ? null : ctx.fmtBalNum(n),
      icon: "dice",
      loading: rolling,
      disabled: n > ctx.balance,
      onClick: doRoll
    }
  }));
}

/* ===================== PLINKO ===================== */
const PLINKO_MULTS = {
  low: [5.6, 2.1, 1.3, 1.0, 0.7, 0.5, 0.7, 1.0, 1.3, 2.1, 5.6],
  med: [13, 3, 1.4, 0.8, 0.4, 0.3, 0.4, 0.8, 1.4, 3, 13],
  high: [29, 4, 1.5, 0.4, 0.2, 0.2, 0.2, 0.4, 1.5, 4, 29]
};
function Plinko({
  ctx
}) {
  const ROWS = 10;
  const [risk, setRisk] = useStateG("med");
  const [bet, setBet] = useStateG("25");
  const [ball, setBall] = useStateG(null); // {col, row} during fall
  const [landed, setLanded] = useStateG(null); // bucket index
  const [dropping, setDropping] = useStateG(false);
  const mults = PLINKO_MULTS[risk];
  const n = parseFloat(bet) || 0;
  function drop() {
    if (dropping || n > ctx.balance) return;
    setDropping(true);
    setLanded(null);
    ctx.setBalance(b => b - n);
    let col = 0,
      row = 0;
    setBall({
      col: 0,
      row: 0
    });
    const iv = setInterval(() => {
      row++;
      if (Math.random() > 0.5) col++;
      if (row >= ROWS) {
        clearInterval(iv);
        const bucket = col;
        setBall(null);
        finish(bucket);
      } else setBall({
        col,
        row
      });
    }, 90);
  }
  function finish(bucket) {
    setLanded(bucket);
    setDropping(false);
    const m = mults[bucket];
    const w = n * m;
    ctx.setBalance(b => b + w);
    ctx.toast(`${fmt.mult(m)} · ${m >= 1 ? "+" : ""}${ctx.fmtBalNum(w)}`, m >= 1 ? "win" : "loss");
  }
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page has-mainbtn fade-in"
  }, /*#__PURE__*/React.createElement(GameTop, {
    ctx: ctx,
    title: "Plinko",
    sub: "Drop & multiply"
  }), /*#__PURE__*/React.createElement(Card, {
    pad: true,
    style: {
      position: "relative"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: "relative",
      height: 196
    }
  }, Array.from({
    length: ROWS
  }).map((_, r) => /*#__PURE__*/React.createElement("div", {
    key: r,
    style: {
      position: "absolute",
      top: `${r / (ROWS - 1) * 88}%`,
      left: "50%",
      transform: "translateX(-50%)",
      display: "flex",
      gap: 16
    }
  }, Array.from({
    length: r + 2
  }).map((_, c) => {
    const isBall = ball && ball.row === r && ball.col === c;
    return /*#__PURE__*/React.createElement("span", {
      key: c,
      style: {
        width: 7,
        height: 7,
        borderRadius: 9,
        background: isBall ? "transparent" : "var(--border-strong)",
        position: "relative"
      }
    }, isBall && /*#__PURE__*/React.createElement("span", {
      style: {
        position: "absolute",
        inset: -5,
        borderRadius: 9,
        background: "var(--gold-bright)",
        boxShadow: "var(--glow-gold)"
      }
    }));
  })))), /*#__PURE__*/React.createElement("div", {
    className: "flex",
    style: {
      gap: 3,
      marginTop: 4
    }
  }, mults.map((m, i) => /*#__PURE__*/React.createElement("div", {
    key: i,
    style: {
      flex: 1,
      textAlign: "center",
      padding: "6px 0",
      borderRadius: 7,
      fontSize: 10,
      fontWeight: 800,
      fontFamily: "var(--font-mono)",
      background: landed === i ? "var(--gold)" : m >= 5 ? "var(--loss-soft)" : m >= 1 ? "var(--bg-4)" : "var(--bg-3)",
      color: landed === i ? "#0a0d12" : m >= 5 ? "var(--loss)" : m >= 1 ? "var(--text-pri)" : "var(--text-muted)",
      transition: "all .2s",
      transform: landed === i ? "translateY(-3px)" : "none"
    }
  }, m, "\xD7")))), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", {
    style: {
      fontSize: 15
    }
  }, "Risk")), /*#__PURE__*/React.createElement(Seg, {
    options: [{
      v: "low",
      label: "Low"
    }, {
      v: "med",
      label: "Medium"
    }, {
      v: "high",
      label: "High"
    }],
    value: risk,
    onChange: setRisk
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 14
    }
  }, /*#__PURE__*/React.createElement(AmountField, {
    label: "Bet",
    value: bet,
    onChange: setBet,
    unit: ctx.cur.code,
    chips: ["½", "2×", "Max"],
    onChip: c => setBet(c === "Max" ? String(ctx.balance) : c === "½" ? String(+(n / 2).toFixed(2)) : String(+(n * 2).toFixed(2)))
  })), /*#__PURE__*/React.createElement(MainButton, {
    config: {
      label: dropping ? "Dropping…" : "Drop ball",
      sub: dropping ? null : ctx.fmtBalNum(n),
      icon: "bolt",
      loading: dropping,
      disabled: n > ctx.balance,
      onClick: drop
    }
  }));
}
Object.assign(window, {
  Mines,
  Dice,
  Plinko,
  GameTop
});
})();

;(function(){
/* ============================================================
   AURUM — Roulette, Slots
   ============================================================ */
const {
  useState: useStateG2,
  useEffect: useEffectG2,
  useRef: useRefG2
} = React;

/* ===================== ROULETTE ===================== */
const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const WHEEL_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
function colorOf(r) {
  return r === 0 ? "green" : REDS.has(r) ? "red" : "black";
}
function Roulette({
  ctx
}) {
  const [bet, setBet] = useStateG2("25");
  const [chips, setChips] = useStateG2({}); // key -> staked amount
  const [angle, setAngle] = useStateG2(0);
  const [spinning, setSpinning] = useStateG2(false);
  const [result, setResult] = useStateG2(null);
  const n = parseFloat(bet) || 0;
  const totalStake = Object.values(chips).reduce((a, b) => a + b, 0);

  // conic gradient for wheel
  const seg = 360 / 37;
  const grad = WHEEL_ORDER.map((num, i) => {
    const c = colorOf(num);
    const col = c === "green" ? "#1f8a5b" : c === "red" ? "#c0392f" : "#2f3542";
    return `${col} ${i * seg}deg ${(i + 1) * seg}deg`;
  }).join(",");
  function place(key) {
    if (spinning || n <= 0) return;
    setChips(c => {
      const x = {
        ...c
      };
      if (x[key]) delete x[key];else x[key] = n;
      return x;
    });
  }
  const payouts = {
    red: 2,
    black: 2,
    even: 2,
    odd: 2,
    low: 2,
    high: 2,
    d1: 3,
    d2: 3,
    d3: 3
  };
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
    setSpinning(true);
    setResult(null);
    ctx.setBalance(b => b - totalStake);
    const r = Math.floor(Math.random() * 37);
    const idx = WHEEL_ORDER.indexOf(r);
    const target = 360 * 5 + (360 - (idx * seg + seg / 2));
    setAngle(a => a - a % 360 + target);
    setTimeout(() => {
      setResult(r);
      setSpinning(false);
      let win = 0;
      Object.entries(chips).forEach(([k, amt]) => {
        if (wins(r, k)) win += amt * payouts[k];
      });
      if (win > 0) {
        ctx.setBalance(b => b + win);
        ctx.toast(`${r} ${colorOf(r)} · +${ctx.fmtBalNum(win)}`, "win");
      } else ctx.toast(`${r} ${colorOf(r)} · no win`, "loss");
      setChips({});
    }, 3600);
  }
  const cell = (key, label, tone) => /*#__PURE__*/React.createElement("button", {
    onClick: () => place(key),
    style: {
      position: "relative",
      flex: 1,
      padding: "11px 4px",
      borderRadius: 10,
      fontWeight: 700,
      fontSize: 12,
      background: tone === "red" ? "rgba(179,50,47,0.22)" : tone === "black" ? "rgba(255,255,255,0.05)" : "var(--bg-3)",
      border: "1px solid " + (chips[key] ? "var(--gold)" : "var(--border)"),
      color: "var(--text-pri)",
      transition: "all .12s"
    }
  }, label, chips[key] && /*#__PURE__*/React.createElement("span", {
    style: {
      position: "absolute",
      top: -7,
      right: -5,
      width: 20,
      height: 20,
      borderRadius: 9,
      background: "var(--gold)",
      color: "#0a0d12",
      fontSize: 9,
      fontWeight: 800,
      display: "grid",
      placeItems: "center",
      border: "2px solid var(--bg-1)"
    }
  }, chips[key]));
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page has-mainbtn fade-in"
  }, /*#__PURE__*/React.createElement(GameTop, {
    ctx: ctx,
    title: "Roulette",
    sub: "European \xB7 single zero"
  }), /*#__PURE__*/React.createElement(Card, {
    pad: true,
    style: {
      display: "flex",
      flexDirection: "column",
      alignItems: "center"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: "relative",
      width: 188,
      height: 188
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      top: -3,
      left: "50%",
      transform: "translateX(-50%)",
      zIndex: 3,
      width: 0,
      height: 0,
      borderLeft: "8px solid transparent",
      borderRight: "8px solid transparent",
      borderTop: "13px solid var(--gold-bright)"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      width: "100%",
      height: "100%",
      borderRadius: "50%",
      background: `conic-gradient(${grad})`,
      transform: `rotate(${angle}deg)`,
      transition: spinning ? "transform 3.5s cubic-bezier(0.15,0.6,0.2,1)" : "none",
      boxShadow: "0 0 0 6px var(--bg-3), 0 0 0 8px var(--border-gold), var(--shadow-pop)"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      inset: "32%",
      borderRadius: "50%",
      background: "var(--bg-1)",
      border: "1px solid var(--border-gold)",
      display: "grid",
      placeItems: "center"
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "mono",
    style: {
      fontFamily: "var(--font-display)",
      fontWeight: 800,
      fontSize: 30,
      color: result == null ? "var(--text-muted)" : colorOf(result) === "red" ? "#e06b68" : colorOf(result) === "green" ? "var(--win)" : "var(--text-pri)"
    }
  }, result == null ? "—" : result)))), /*#__PURE__*/React.createElement("div", {
    className: "stack",
    style: {
      gap: 8,
      marginTop: 14
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "flex",
    style: {
      gap: 6
    }
  }, cell("d1", "1st 12"), cell("d2", "2nd 12"), cell("d3", "3rd 12")), /*#__PURE__*/React.createElement("div", {
    className: "flex",
    style: {
      gap: 6
    }
  }, cell("low", "1-18"), cell("even", "EVEN"), cell("red", "RED", "red"), cell("black", "BLACK", "black"), cell("odd", "ODD"), cell("high", "19-36"))), /*#__PURE__*/React.createElement("div", {
    className: "readout",
    style: {
      marginTop: 14
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "ro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, "Chip size"), /*#__PURE__*/React.createElement("div", {
    className: "v mono"
  }, ctx.fmtBalNum(n))), /*#__PURE__*/React.createElement("div", {
    className: "ro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, "Total staked"), /*#__PURE__*/React.createElement("div", {
    className: "v mono"
  }, ctx.fmtBalNum(totalStake)))), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 12
    }
  }, /*#__PURE__*/React.createElement(AmountField, {
    label: "Chip size",
    value: bet,
    onChange: setBet,
    unit: ctx.cur.code,
    chips: ["5", "25", "100"],
    onChip: c => setBet(c)
  })), /*#__PURE__*/React.createElement(MainButton, {
    config: {
      label: spinning ? "Spinning…" : totalStake ? "Spin" : "Place a chip",
      sub: spinning || !totalStake ? null : ctx.fmtBalNum(totalStake),
      icon: "refresh",
      loading: spinning,
      disabled: !totalStake || totalStake > ctx.balance,
      onClick: spin
    }
  }));
}

/* ===================== SLOTS ===================== */
const SYMS = ["🍒", "🍋", "🔔", "⭐", "💎", "7️⃣"];
const PAY = {
  "🍒": 5,
  "🍋": 8,
  "🔔": 12,
  "⭐": 25,
  "💎": 50,
  "7️⃣": 100
};
function randSym() {
  return SYMS[Math.floor(Math.random() * SYMS.length)];
}
function Slots({
  ctx
}) {
  const [bet, setBet] = useStateG2("25");
  const [grid, setGrid] = useStateG2(() => Array.from({
    length: 5
  }, () => [randSym(), randSym(), randSym()]));
  const [spinning, setSpinning] = useStateG2(false);
  const [stoppedCols, setStoppedCols] = useStateG2(5);
  const [win, setWin] = useStateG2(null);
  const [winLines, setWinLines] = useStateG2([]);
  const n = parseFloat(bet) || 0;
  const ivRef = useRefG2(null);
  function evaluate(g) {
    let total = 0;
    const lines = [];
    for (let row = 0; row < 3; row++) {
      const first = g[0][row];
      let len = 1;
      while (len < 5 && g[len][row] === first) len++;
      if (len >= 3) {
        const mult = PAY[first] * (len === 5 ? 1 : len === 4 ? 0.4 : 0.15);
        total += n * mult;
        lines.push(row);
      }
    }
    return {
      total,
      lines
    };
  }
  function spin() {
    if (spinning || n > ctx.balance) return;
    setSpinning(true);
    setWin(null);
    setWinLines([]);
    setStoppedCols(0);
    ctx.setBalance(b => b - n);
    ivRef.current = setInterval(() => setGrid(gg => gg.map((col, ci) => ci < 5 ? [randSym(), randSym(), randSym()] : col)), 70);
    const final = Array.from({
      length: 5
    }, () => [randSym(), randSym(), randSym()]);
    // bias a small chance of a win line
    if (Math.random() < 0.4) {
      const s = randSym();
      const row = Math.floor(Math.random() * 3);
      const len = 3 + Math.floor(Math.random() * 3);
      for (let c = 0; c < len; c++) final[c][row] = s;
    }
    [0, 1, 2, 3, 4].forEach(c => setTimeout(() => {
      setGrid(gg => {
        const x = gg.map(col => col.slice());
        x[c] = final[c];
        return x;
      });
      setStoppedCols(c + 1);
      if (c === 4) {
        clearInterval(ivRef.current);
        const res = evaluate(final);
        setSpinning(false);
        if (res.total > 0) {
          ctx.setBalance(b => b + res.total);
          setWin(res.total);
          setWinLines(res.lines);
          ctx.toast(`Win · +${ctx.fmtBalNum(res.total)}`, "win");
        } else ctx.toast("No win — spin again", "loss");
      }
    }, 450 + c * 260));
  }
  useEffectG2(() => () => clearInterval(ivRef.current), []);
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page has-mainbtn fade-in"
  }, /*#__PURE__*/React.createElement(GameTop, {
    ctx: ctx,
    title: "Slots",
    sub: "3\xD75 \xB7 20 lines"
  }), /*#__PURE__*/React.createElement(Card, {
    pad: true,
    style: {
      position: "relative",
      overflow: "hidden"
    }
  }, win != null && /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      inset: 0,
      zIndex: 4,
      background: "radial-gradient(70% 70% at 50% 40%, rgba(212,175,55,0.22), transparent 70%)",
      display: "grid",
      placeItems: "center",
      pointerEvents: "none",
      animation: "fade-in .3s"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      textAlign: "center"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 13,
      fontWeight: 800,
      letterSpacing: "0.1em",
      color: "var(--gold-bright)",
      textTransform: "uppercase"
    }
  }, "Big win"), /*#__PURE__*/React.createElement("div", {
    className: "mono win",
    style: {
      fontFamily: "var(--font-display)",
      fontWeight: 800,
      fontSize: 34
    }
  }, "+", ctx.fmtBalNum(win)))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "grid",
      gridTemplateColumns: "repeat(5,1fr)",
      gap: 6
    }
  }, grid.map((col, ci) => /*#__PURE__*/React.createElement("div", {
    key: ci,
    className: "stack",
    style: {
      gap: 6
    }
  }, col.map((s, ri) => {
    const hot = winLines.includes(ri);
    return /*#__PURE__*/React.createElement("div", {
      key: ri,
      style: {
        aspectRatio: "1",
        borderRadius: 11,
        display: "grid",
        placeItems: "center",
        fontSize: 27,
        background: hot ? "var(--gold)" : "var(--bg-3)",
        border: "1px solid " + (hot ? "var(--gold-bright)" : "var(--border)"),
        filter: ci >= stoppedCols ? "blur(1.4px)" : "none",
        transition: "background .2s, filter .1s"
      }
    }, s);
  }))))), /*#__PURE__*/React.createElement("div", {
    className: "section-title"
  }, /*#__PURE__*/React.createElement("h2", {
    style: {
      fontSize: 15
    }
  }, "Paytable"), /*#__PURE__*/React.createElement("span", {
    className: "muted",
    style: {
      fontSize: 11
    }
  }, "5-of-a-kind")), /*#__PURE__*/React.createElement(Card, {
    pad: true
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: "grid",
      gridTemplateColumns: "repeat(3,1fr)",
      gap: 10
    }
  }, SYMS.map(s => /*#__PURE__*/React.createElement("div", {
    key: s,
    className: "center",
    style: {
      gap: 8,
      justifyContent: "center"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 20
    }
  }, s), /*#__PURE__*/React.createElement("span", {
    className: "mono win",
    style: {
      fontWeight: 700,
      fontSize: 13
    }
  }, PAY[s], "\xD7"))))), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 14
    }
  }, /*#__PURE__*/React.createElement(AmountField, {
    label: "Bet per spin",
    value: bet,
    onChange: setBet,
    unit: ctx.cur.code,
    chips: ["½", "2×", "Max"],
    onChip: c => setBet(c === "Max" ? String(ctx.balance) : c === "½" ? String(+(n / 2).toFixed(2)) : String(+(n * 2).toFixed(2)))
  })), /*#__PURE__*/React.createElement(MainButton, {
    config: {
      label: spinning ? "Spinning…" : "Spin",
      sub: spinning ? null : ctx.fmtBalNum(n),
      icon: "refresh",
      loading: spinning,
      disabled: n > ctx.balance,
      onClick: spin
    }
  }));
}
Object.assign(window, {
  Roulette,
  Slots
});
})();

;(function(){
/* ============================================================
   AURUM — app root: navigation, state, theme, tweaks, overlays
   ============================================================ */
const {
  useState: useStateA,
  useEffect: useEffectA,
  useMemo: useMemoA,
  useRef: useRefA
} = React;
const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "currency": "USDT",
  "startBalance": 2500,
  "hideBalance": false,
  "theme": "dark",
  "accent": ["#d4af37", "#f0d98c", "#e8e2d0"]
} /*EDITMODE-END*/;
const CURRENCIES = {
  USDT: {
    code: "USDT",
    dp: 2
  },
  USD: {
    code: "USD",
    dp: 2
  },
  TON: {
    code: "TON",
    dp: 2
  },
  Credits: {
    code: "CR",
    dp: 0
  }
};
const TAB_IDS = ["lobby", "games", "wallet", "profile"];
function LobbySkeleton() {
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-page"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      padding: "8px 2px"
    }
  }, /*#__PURE__*/React.createElement(Skeleton, {
    w: 90,
    h: 11
  }), /*#__PURE__*/React.createElement(Skeleton, {
    w: 180,
    h: 38,
    style: {
      marginTop: 10
    }
  }), /*#__PURE__*/React.createElement("div", {
    className: "flex",
    style: {
      gap: 8,
      marginTop: 16
    }
  }, /*#__PURE__*/React.createElement(Skeleton, {
    h: 44,
    r: 14
  }), /*#__PURE__*/React.createElement(Skeleton, {
    h: 44,
    r: 14
  }))), /*#__PURE__*/React.createElement(Skeleton, {
    h: 120,
    r: 18,
    style: {
      marginTop: 20
    }
  }), /*#__PURE__*/React.createElement("div", {
    className: "game-grid",
    style: {
      marginTop: 20
    }
  }, [0, 1, 2, 3].map(i => /*#__PURE__*/React.createElement(Skeleton, {
    key: i,
    h: 150,
    r: 18
  }))));
}
function CasinoApp() {
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
  const cur = CURRENCIES[t.currency] || CURRENCIES.USDT;
  const [balance, setBalance] = useStateA(t.startBalance);
  const [onboarded, setOnboarded] = useStateA(() => {
    if (location.search.indexOf("onboard=1") >= 0) return false;
    if (location.hash && location.hash !== "#") return true;
    try {
      return localStorage.getItem("aurum_onboarded") === "1";
    } catch (e) {
      return false;
    }
  });
  const [tab, setTab] = useStateA("lobby");
  const [stack, setStack] = useStateA([]);
  const [sheet, setSheet] = useStateA(null);
  const [toasts, setToasts] = useStateA([]);
  const [online, setOnline] = useStateA(true);
  const [booting, setBooting] = useStateA(true);
  const toastId = useRefA(0);

  // sync demo balance when the tweak changes
  useEffectA(() => {
    setBalance(t.startBalance);
  }, [t.startBalance]);

  // deep-link via hash (used by the canvas overview)
  useEffectA(() => {
    const h = (location.hash || "").replace("#", "");
    if (!h) return;
    if (TAB_IDS.includes(h)) setTab(h);else {
      setStack([h]);
    }
  }, []);

  // first-load skeleton
  useEffectA(() => {
    const id = setTimeout(() => setBooting(false), 850);
    return () => clearTimeout(id);
  }, []);
  const current = stack.length ? stack[stack.length - 1] : tab;
  const showTabBar = stack.length === 0 && onboarded;
  function toast(msg, tone) {
    const id = ++toastId.current;
    setToasts(ts => [...ts, {
      id,
      msg,
      tone
    }]);
    setTimeout(() => setToasts(ts => ts.filter(x => x.id !== id)), 2600);
  }
  function nav(id) {
    if (TAB_IDS.includes(id)) {
      setTab(id);
      setStack([]);
    } else setStack(s => [...s, id]);
    document.querySelector(".tg-scroll") && (document.querySelector(".tg-scroll").scrollTop = 0);
  }
  function back() {
    setStack(s => s.slice(0, -1));
  }
  function simulateDisconnect() {
    setOnline(false);
    setTimeout(() => {
      setOnline(true);
      toast("Reconnected — round resumed", "win");
    }, 3200);
  }
  function finishOnboarding() {
    try {
      localStorage.setItem("aurum_onboarded", "1");
    } catch (e) {}
    setOnboarded(true);
    setBooting(true);
    setTimeout(() => setBooting(false), 700);
  }
  const ctx = {
    balance,
    setBalance,
    cur,
    fmtBalNum: n => t.hideBalance ? "••••" : fmt.usdt(n, cur.dp),
    theme: t.theme,
    setTheme: v => setTweak("theme", v),
    nav,
    back,
    toast,
    openSheet: id => setSheet(id),
    closeSheet: () => setSheet(null),
    finishOnboarding,
    simulateDisconnect
  };
  function renderScreen() {
    if (!onboarded) return /*#__PURE__*/React.createElement(Onboarding, {
      ctx: ctx
    });
    if (booting && current === "lobby" && stack.length === 0) return /*#__PURE__*/React.createElement(LobbySkeleton, null);
    switch (current) {
      case "lobby":
        return /*#__PURE__*/React.createElement(Lobby, {
          ctx: ctx
        });
      case "games":
        return /*#__PURE__*/React.createElement(GamesTab, {
          ctx: ctx
        });
      case "wallet":
        return /*#__PURE__*/React.createElement(Wallet, {
          ctx: ctx
        });
      case "profile":
        return /*#__PURE__*/React.createElement(Profile, {
          ctx: ctx
        });
      case "fairness":
        return /*#__PURE__*/React.createElement(Fairness, {
          ctx: ctx
        });
      case "crash":
        return /*#__PURE__*/React.createElement(CrashGame, {
          ctx: ctx
        });
      case "mines":
        return /*#__PURE__*/React.createElement(Mines, {
          ctx: ctx
        });
      case "dice":
        return /*#__PURE__*/React.createElement(Dice, {
          ctx: ctx
        });
      case "plinko":
        return /*#__PURE__*/React.createElement(Plinko, {
          ctx: ctx
        });
      case "roulette":
        return /*#__PURE__*/React.createElement(Roulette, {
          ctx: ctx
        });
      case "slots":
        return /*#__PURE__*/React.createElement(Slots, {
          ctx: ctx
        });
      default:
        return /*#__PURE__*/React.createElement(Lobby, {
          ctx: ctx
        });
    }
  }
  const accentStyle = {
    "--gold": t.accent[0],
    "--gold-bright": t.accent[1],
    "--champagne": t.accent[2] || t.accent[1],
    "--gold-deep": t.accent[0]
  };
  return /*#__PURE__*/React.createElement("div", {
    className: "tg-app",
    "data-theme": t.theme,
    style: accentStyle
  }, /*#__PURE__*/React.createElement(TgStatusBar, null), onboarded && /*#__PURE__*/React.createElement(TgHeader, {
    onMenu: () => setSheet("menu"),
    onClose: () => toast("Closing mini app…", "info"),
    balancePill: /*#__PURE__*/React.createElement("button", {
      className: "pill pill-gold",
      style: {
        height: 26,
        cursor: "pointer"
      },
      onClick: () => nav("wallet")
    }, /*#__PURE__*/React.createElement(Icon, {
      name: "wallet",
      size: 13,
      stroke: 2
    }), /*#__PURE__*/React.createElement("span", {
      className: "mono"
    }, ctx.fmtBalNum(balance)))
  }), !online && /*#__PURE__*/React.createElement("div", {
    className: "banner banner-warn",
    style: {
      margin: "0 16px",
      borderRadius: 12,
      animation: "scr-in .2s"
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "spinner",
    style: {
      borderTopColor: "var(--warn)"
    }
  }), "Connection lost \u2014 reconnecting to the round\u2026"), /*#__PURE__*/React.createElement(ToastHost, {
    toasts: toasts
  }), /*#__PURE__*/React.createElement("div", {
    className: "tg-scroll noscroll"
  }, renderScreen()), showTabBar && /*#__PURE__*/React.createElement(TabBar, {
    tab: tab,
    onTab: nav
  }), sheet === "menu" && /*#__PURE__*/React.createElement(MenuSheet, {
    ctx: ctx,
    onClose: () => setSheet(null)
  }), sheet === "deposit" && /*#__PURE__*/React.createElement(DepositSheet, {
    ctx: ctx,
    onClose: () => setSheet(null)
  }), sheet === "withdraw" && /*#__PURE__*/React.createElement(WithdrawSheet, {
    ctx: ctx,
    onClose: () => setSheet(null)
  }), /*#__PURE__*/React.createElement(TweaksPanel, null, /*#__PURE__*/React.createElement(TweakSection, {
    label: "Balance & currency"
  }), /*#__PURE__*/React.createElement(TweakSelect, {
    label: "Currency",
    value: t.currency,
    options: ["USDT", "USD", "TON", "Credits"],
    onChange: v => setTweak("currency", v)
  }), /*#__PURE__*/React.createElement(TweakSlider, {
    label: "Demo balance",
    value: t.startBalance,
    min: 0,
    max: 10000,
    step: 250,
    unit: " " + cur.code,
    onChange: v => setTweak("startBalance", v)
  }), /*#__PURE__*/React.createElement(TweakToggle, {
    label: "Hide balance (privacy)",
    value: t.hideBalance,
    onChange: v => setTweak("hideBalance", v)
  }), /*#__PURE__*/React.createElement(TweakSection, {
    label: "Look"
  }), /*#__PURE__*/React.createElement(TweakRadio, {
    label: "Theme",
    value: t.theme,
    options: ["dark", "light"],
    onChange: v => setTweak("theme", v)
  }), /*#__PURE__*/React.createElement(TweakColor, {
    label: "Accent",
    value: t.accent,
    options: [["#d4af37", "#f0d98c", "#e8e2d0"], ["#9fb3c8", "#dce6f0", "#eef2f6"], ["#2fae74", "#6fe0a8", "#d6f0e2"], ["#5b8def", "#9cc0ff", "#dce8ff"]],
    onChange: v => setTweak("accent", v)
  })));
}
ReactDOM.createRoot(document.getElementById("root")).render(/*#__PURE__*/React.createElement(CasinoApp, null));
})();
