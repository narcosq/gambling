# 04 — DESIGN PROMPT (paste into the design tool)

> Paste everything below the line into Claude Design (or any UI design tool). It is
> self‑contained. The goal is a complete, mobile‑first visual system for a Telegram
> Mini App crypto casino, from which the frontend in `03-WEBAPP-SPEC.md` is built.

---

Design a **Telegram Mini App crypto casino** — a mobile‑first product that lives inside
Telegram. Deliver a cohesive, production‑grade visual system: a design‑token sheet, the
core components, and high‑fidelity screens.

**Platform constraints (must respect)**
- Renders inside Telegram on a phone. Design at ~390px width, tall scroll, with safe‑area
  insets top and bottom. No browser chrome.
- Must adapt to Telegram light/dark themes: define neutral surfaces driven by theme
  variables, plus the casino's own accent palette that works on both.
- One primary action mapped to Telegram's native bottom MainButton per screen.
- Touch‑first: large tap targets, thumb‑reachable primary actions.

**Brand & mood**
- Premium crypto‑native casino: confident, modern, trustworthy — *not* tacky neon‑Vegas.
  Think a sleek fintech app that happens to be a casino.
- Dark base with deep, rich surfaces; restrained neon/electric accent (one or two accent
  hues) for wins, multipliers, and CTAs; subtle glassmorphism and soft glow only where it
  earns attention. Crisp typography, generous spacing, tasteful motion.
- Communicate fairness and safety visually (a "provably fair" badge/verified motif),
  because trust is the product.

**Deliver these design tokens**
- Color: background tiers, card surfaces, borders, text (primary/secondary/muted),
  accent, success(win)/danger(loss)/warning, and a multiplier gradient for crash.
- Typography scale (display for multipliers/balance, body, mono for hashes/amounts).
- Spacing, radii, shadows/glows, and a small motion spec (durations, easings, haptic cues).

**Core components**
- Balance header (USDT amount, deposit + withdraw buttons, profile/menu).
- Game card (thumbnail, title, RTP badge, "live" indicator for crash).
- Bet panel (amount input, ½ / 2× / Max chips, payout & win‑chance readout, primary CTA).
- Result chips, multiplier badges, win/loss banners (honest — no fake near‑miss on loss).
- Bottom sheets (deposit with address + memo + QR + copy; withdraw form).
- Transaction row (status pill, confirmations, amount, time).
- Provably‑fair verifier card (seed hash mono text, client seed field, nonce, "rotate &
  reveal", verify result).
- Leaderboard row, recent‑wins ticker, toast/error states, loading skeletons, empty states.

**Screens to design (high fidelity)**
1. Onboarding / age‑gate with a short "provably fair" explainer.
2. Lobby: balance header, game grid, live crash widget, leaderboard teaser, wins ticker.
3. **Crash** game screen — the hero: large live multiplier curve, bet + auto‑cashout
   controls, a glowing cash‑out button, live players list, and a row of past crash
   multipliers. Show the running, the cashed‑out, and the crashed states.
4. **Mines** — grid with gems/mines, mine‑count selector, growing multiplier, cash‑out.
5. **Dice** — target slider, over/under, payout readout, roll result.
6. **Plinko** — peg field + multiplier buckets, rows/risk selectors.
7. **Roulette** — European wheel + chip bet board.
8. **Slots** — 3×5 reels + paytable + win celebration.
9. Wallet: deposit sheet and withdraw sheet, transaction history.
10. Fairness verifier screen.
11. Profile / Responsible‑gaming center: limits, self‑exclusion, reality‑check, referral.

**States to include**: default, loading, win, loss, error/insufficient funds,
self‑excluded/limit‑reached, disconnected (crash reconnecting), and empty history.

**Output**: a design‑token reference, the component set, and the screens above, all
internally consistent and ready for a React + Tailwind implementation. Favor clarity and
honest, trustworthy feel over flashiness; make the crash screen feel alive and the wallet
feel safe.
