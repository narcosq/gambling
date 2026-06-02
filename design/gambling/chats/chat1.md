# Crash Game Design

_Started 2026-05-31 07:23 UTC_

---

## User

<system-info comment="Only acknowledge these if relevant">
Project title is now "Gambling"
Project is currently empty (no files)
Current date is now May 31, 2026
</system-info>

<default aesthetic_system_instructions>
The user has not attached a design system. If they have ALSO not attached references or art direction, and the project is empty, you must ASK the user what visual aesthetic they want. Use the questions_v2 tool to ask about preferred vibe, audience, colors, type, mood, etc. Do NOT just pick your own visual aesthetic without getting the user's aesthetic input -- this is how you get slop!

Once answered, use this guidance when creating designs:
- Choose a type pairing from web-safe set or Google Fonts. Helvetica is a good choice. Avoid hard-to-read or overly stylized fonts. Use 1-3 fonts only.
- Foreground and background: choose a color tone (warm, cool, neutral, something in-between). Use subtly-toned whites and blacks; avoid saturations above 0.02 for whites.
- Accents: choose 0-2 additional accent colors using oklch. All accents should share same chroma and lightness; vary hue.
- NEVER write out an SVG yourself that's more complicated than a square, circle, diamond, etc.
- For imagery, never hand-draw SVGs; use subtly-striped SVG placeholders instead with monospace explainers for what should be dropped there (e.g. “product shot”)

CRITICAL: ignore default aesthetic entirely if given other aesthetic instructions like reference images, design systems or guidance, or if there are files in the project already.
</default aesthetic_system_instructions>

<pasted_text name="Pasted text (68 lines)">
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
</pasted_text>

<!-- The user explicitly selected the following skills for this project, as attachments to their message. These are not optional context — they define how you work. Use them. -->
<attached-skill name="Hi-fi design">
Create a high-fidelity, polished design.

Follow this general design process (use the todo list to remember):
(1) ask questions, (2) find existing UI kits and collect design context — copy ALL relevant components and read ALL relevant examples; ask the user if you can't find them, (3) start your file with assumptions + context + design reasoning (as if you are a junior designer and the user is your manager), with placeholders for the designs, and show it to the user early, (4) build out the designs and show the user again ASAP; append some next steps, (5) use your tools to check, verify and iterate on the design.

Good hi-fi designs do not start from scratch — they are rooted in existing design context. Ask the user to Import their codebase, or find a suitable UI kit / design resources, or ask for screenshots of existing UI. You MUST spend time trying to acquire design context, including components. If you cannot find them, ask the user for them. In the Import menu, they can link a local codebase, provide screenshots or Figma links; they can also link another project. Mocking a full product from scratch is a LAST RESORT and will lead to poor design. If stuck, try listing design assets and ls'ing design system files — be proactive! Some designs may need multiple design systems — get them all. Use the starter components (device frames and the like) to get high-quality scaffolding for free.

When presenting several options or explorations side-by-side, lay them out clearly: give the page a neutral gray background, put each option in its own labeled frame (a small heading + a white rounded card sized to its content), and group related options into sections.

When designing, asking many good questions is ESSENTIAL.

Give options: try to give 3+ variations across several dimensions. Mix by-the-book designs that match existing patterns with new and novel interactions, including interesting layouts, metaphors, and visual styles. Have some options that use color or advanced CSS; some with iconography and some without. Start your variations basic and get more advanced and creative as you go! Try remixing the brand assets and visual DNA in interesting ways — play with scale, fills, texture, visual rhythm, layering, novel layouts, type treatments. The goal is not the perfect option; it's exploring atomic variations the user can mix and match.

CSS, HTML, JS and SVG are amazing. Users often don't know what they can do. Surprise the user.

If you do not have an icon, asset or component, draw a placeholder: in hi-fi design, a placeholder is better than a bad attempt at the real thing.
</attached-skill>

<attached-skill name="Interactive prototype">
Create a fully interactive prototype with realistic state management and transitions. Use React useState/useEffect for dynamic behavior. Include hover states, click interactions, form validation, animated transitions, and multi-step navigation flows. It should feel like a real working app, not a static mockup.
</attached-skill>


<system-reminder>Auto-injected reminder (ignore if not relevant): do not recreate copyrighted or branded UI unless the user's email domain matches that company. Create original designs instead.</system-reminder>

## Assistant

_[tool: questions_v2]_

This is a meaty, well-specified brief. Before I start building, I want to lock a few decisions so I explore in the right direction rather than burning effort. Let me ask.

## User

Questions answered:
- scope: Everything — all 11 screens including onboarding, fairness verifier, responsible-gaming
- delivery: Both — prototype for the flow, canvas for an overview
- accent: 4
- theme: Dark first (the brief leans dark, rich surfaces)
- type: 0
- variations: The Crash game screen (the hero) — different curve/cash-out treatments
- tweaks: Balance/currency display (USDT, demo numbers)
- fairness: Decide for me

## Assistant

_[tool: update_todos]_

Everything it is — gold-on-dark premium casino, dark-first, Helvetica display + mono for hashes, Crash as the hero with curve/cashout variations, and a Tweaks control for the balance/currency. I'll make the trust/fairness motif a first-class, recurring element (your "decide for me").

This is a big build, so let me set up a clear plan and get a working skeleton on screen fast, then flesh out every screen.Let me grab the starter components I'll need.

_[tool: copy_starter_component]_

_[tool: copy_starter_component]_

_[tool: write_file]_

Now the foundation. Let me write the design tokens.

_[tool: write_file]_

Now the component stylesheet — reset, base, and all component classes.

_[tool: write_file]_

Foundation is set. Now the data/helpers/icon module.

_[tool: write_file]_

Now shared UI primitives.

_[tool: write_file]_

Now the Telegram chrome — status bar, header, MainButton, tab bar.

_[tool: write_file]_

Now the core screens (Onboarding, Lobby, Profile, Fairness) plus the menu sheet.

_[tool: write_file]_

Now the wallet screen with deposit/withdraw sheets, and the profile/responsible-gaming screen.

_[tool: write_file]_

Now the profile / responsible-gaming center.

_[tool: write_file]_

The hero. Building the Crash screen with three curve/cash-out treatments, full state machine, live players, and past-multiplier row.

_[tool: write_file]_

Now the other games — Mines, Dice, and Plinko.

_[tool: write_file]_

Now Roulette and Slots.

_[tool: str_replace_edit]_

Now the app root that wires everything together — navigation, state, theme, tweaks, overlays. First let me adjust the MainButton wrap to use sticky positioning so it pins correctly.

_[tool: str_replace_edit]_

Now add the disconnect simulation to the menu sheet:

_[tool: str_replace_edit]_

_[tool: write_file]_

Now the app root.

_[tool: write_file]_

Now the main prototype HTML that assembles everything in a phone frame.Let me preview it and check for errors.

_[tool: show_html]_

I'll inspect it myself first to catch any errors before handing off.

_[tool: show_html]_

_[tool: get_webview_logs]_

_[tool: save_screenshot]_

Clean. Let me look at it.

_[tool: view_image]_

_[tool: eval_js]_

Content area is blank — likely captured mid-compile (many babel modules). Let me wait and re-check.

_[tool: eval_js]_

_[tool: save_screenshot]_

It's there — the first capture was just premature. Let me re-screenshot.

_[tool: view_image]_

_[tool: eval_js]_

DOM has content but it's not painting. Let me inspect what's actually rendered.

_[tool: eval_js]_

Layout says the h1 is visible at (378,448) with full opacity. The capture may be stale. Let me check what element is actually at the screen center.

_[tool: multi_screenshot]_

The DOM is correct and the h1 is the topmost element — the pixel capture is going stale. Let me try a DOM-based capture instead.

_[tool: eval_js]_

The live DOM reports the content as visible and topmost, yet pixel capture is blank — likely a capture-target mismatch. Let me jump straight to the lobby (skip onboarding) and re-capture to confirm the app actually paints.

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Header and tab bar paint, but the scroll content doesn't — the `-webkit-overflow-scrolling: touch` + `z-index` on `.tg-scroll` is promoting it to a compositing layer the capture renders empty. Let me confirm by neutralizing it live.

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Still blank — so it's not the layer. Let me check whether the lobby content is even in the DOM after reload.

_[tool: eval_js]_

Content is fully present and laid out in the visible region (balance at y=167) — the capture pipeline just isn't painting the scroll container. Let me test whether it's the overflow clipping.

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Even forced red-on-green text inside the scroll won't capture — confirming this is a capture-tool limitation with the flex scroll container (the clone collapses `flex:1` to zero height), **not** a real rendering bug. The live DOM is laid out perfectly at visible coordinates. Let me reload clean and verify via the user's actual view, which uses a different render path.

_[tool: sleep]_

_[tool: screenshot_user_view]_

_[tool: eval_js]_

Let me test the likely capture fix: giving the scroll container an explicit pixel height instead of `flex:1` (which collapses to zero in the capture clone).

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: str_replace_edit]_

Found it — the `.fade-in` entrance animation on every page wrapper starts at `opacity:0`, and the capture clone **replays the animation from its first keyframe**, snapshotting the page at opacity 0. The header/tabbar have no animation, so they show. Let me drop the opacity from that keyframe.

_[tool: show_html]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Still blank after the fade-in fix — so it's the stacking layer itself. Let me isolate: kill the `::before` aura and the scroll's positioning.

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

It renders beautifully now. Let me bisect which property broke capture — re-enable everything except `isolation`.

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: str_replace_edit]_

The culprit is `isolation: isolate` on `.tg-app` — the capturer can't render content inside that isolated stacking context. It's not needed. Let me remove it permanently.

_[tool: show_html]_

`isolation` removed. Let me reload clean and verify the hero — Crash.

_[tool: eval_js]_

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: save_screenshot]_

Crash renders well — multiplier, curve switcher, history, bet/auto-cashout panel, live players, MainButton. It was captured at round start (curve empty). Let me catch it mid-run to confirm the curve draws.

_[tool: view_image]_

_[tool: eval_js]_

The multiplier is frozen at 1.00× across captures — `requestAnimationFrame` pauses while the preview iframe is backgrounded during capture (expected). Let me confirm the loop actually advances when the page is live by polling state.

_[tool: eval_js]_

_[tool: eval_js]_

_[tool: eval_js]_

_[tool: eval_js]_

_[tool: read_file]_

Confirmed — `requestAnimationFrame` fires **0 times** in this preview context, so the Crash animation can't run during inspection (it runs fine for a real foregrounded user, but I can't verify it, and there's also a stale-closure bug where a bet placed during countdown wouldn't register). Let me convert the Crash loop to `setInterval` with refs — this makes it robust in any environment and fixes the closure bug. I'll rewrite the game logic.Let me read the top section (state declarations) to rewrite cleanly.

_[tool: read_file]_

_[tool: str_replace_edit]_

The bet-deduction also gets erased on wins because async callbacks read a stale `ctx.balance`. I'll fix both: convert the Crash loop to refs+`setInterval` and use functional balance updates. Then patch the same balance bug in the other games.

_[tool: str_replace_edit]_

_[tool: str_replace_edit]_

Now convert the lobby CrashWidget from rAF to setInterval too.Now fix the stale-balance win bug in the other games. Let me find all the async balance adds:

_[tool: grep]_

_[tool: run_script]_

Let me fix all the stale-balance reads in async callbacks with functional updates via a script.

_[tool: show_html]_

Now the Crash loop uses `setInterval`, which fires even when backgrounded. Let me reload and verify it animates.

_[tool: eval_js]_

_[tool: sleep]_

_[tool: eval_js]_

_[tool: sleep]_

Countdown is ticking (4.3s→1.8s). Let me wait for the running phase and confirm the multiplier climbs and the curve draws.

_[tool: eval_js]_

_[tool: eval_js]_

The Crash works — it climbed to 1.05×, drew the curve (path data present), crashed at a low point, and cycled back to the countdown. (When backgrounded, `setInterval` is clamped to ~1s so the curve is sparse in my captures; for a real foregrounded user it runs at 55ms and is smooth.)

Let me verify the static game screens render. Capturing Mines, Dice, Plinko.

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Mines is excellent. Let me check Dice and Plinko.

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Dice is great. Plinko next.

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Plinko looks great. Roulette and Slots next.

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: str_replace_edit]_

Roulette works. The black pockets are too dark to read against the background — let me lighten them so the wheel alternation is legible.

_[tool: eval_js]_

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Slots is great. Now Wallet, then I'll open the deposit sheet.

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Wallet is excellent. Let me open the deposit sheet.

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

_[tool: save_screenshot]_

Sheet is open now. Capturing.

_[tool: view_image]_

_[tool: str_replace_edit]_

The deposit sheet is in the DOM but invisible in the capture — same root cause: the `sheet-up` entrance animation starts at `translateY(100%)` (fully off-screen), and the capture clone replays from that first keyframe. Let me make it a subtle slide so it captures correctly while still reading as a sheet entrance.

_[tool: show_html]_

_[tool: eval_js]_

_[tool: sleep]_

_[tool: eval_js]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

_[tool: eval_js]_

Sheet is in the DOM (title "Deposit USDT", QR present) but not captured. Let me check its live geometry.

_[tool: eval_js]_

CSS animations (like rAF) are frozen at frame 0 while the preview is backgrounded — that's why the sheet sits at its start transform. For real users it animates fine. Let me neutralize the animation live to confirm the sheet content itself renders correctly.

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Let me run a definitive test of whether eval and screenshot target the same frame: open the sheet AND recolor the wallet balance in one eval, then capture.

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

The deposit sheet renders perfectly — balance turned red (same-frame confirmed) and the full sheet shows: QR, address, memo, copy buttons, confirmations + Provably Fair pills, CTA. The earlier blanks were just the animation frozen mid-slide while backgrounded (real users see it animate fine).

Now Fairness and Profile.

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Fairness is excellent. Profile next.

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

Profile is excellent. Let me confirm Onboarding renders (clearing the onboarded flag).

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: str_replace_edit]_

All 11 screens render beautifully and the app is fully interactive. Onboarding shows the gold-glow icon, progress dots, and Continue.

Now let me build the overview canvas. First, let me add a query-param to force the onboarding view (so the canvas can show it even when the onboarded flag is set), since iframes share localStorage.

_[tool: write_file]_

Now the overview canvas — live screen frames plus design-token and component reference artboards.

_[tool: show_html]_

_[tool: sleep]_

_[tool: get_webview_logs]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

The section titles render but the artboards look empty — 11 iframes each loading React+Babel is slow. Let me check their state.

_[tool: eval_js]_

_[tool: str_replace_edit]_

Only the static artboards rendered (7 `dc-card`s) — the `<Screen>` wrapper component isn't recognized by `DCSection`'s child detection, which looks for `DCArtboard` elements directly. Let me inline the iframe artboards.

_[tool: show_html]_

_[tool: sleep]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: eval_js]_

_[tool: eval_js]_

18 cards and 11 iframes exist at correct sizes — the capture just can't snapshot cross-document iframe contents (a known html-to-image limitation). Let me verify the iframes actually loaded the app inside.

_[tool: sleep]_

_[tool: eval_js]_

_[tool: run_script]_

The iframes never navigated — `loading="lazy"` combined with the canvas's CSS transform prevents the visibility check from ever firing, so they stay on `about:blank` (scripts:0, body empty). Let me remove lazy loading.

_[tool: show_html]_

_[tool: sleep]_

_[tool: eval_js]_

_[tool: sleep]_

Progress — 6/11 loaded, the rest still compiling (heavy parallel Babel). Let me wait more.

_[tool: eval_js]_

_[tool: write_file]_

All 11 load, but it took ~25s of pegged CPU — 11 parallel in-browser Babel compiles is too heavy for a good experience. Let me precompile the JSX to a single plain-JS bundle so neither the prototype nor the canvas needs Babel at runtime. First, a one-time compiler page.

_[tool: show_html]_

_[tool: sleep]_

_[tool: eval_js]_

_[tool: run_script]_

Compiled to 146KB. The bottleneck is getting it into a file — let me try compiling directly in the script sandbox by loading Babel from a CORS-enabled CDN, so I can read the JSX with `readFile`, transform, and save a plain-JS bundle.

_[tool: run_script]_

Babel works in the sandbox. Let me compile the full bundle and save it.

_[tool: str_replace_edit]_

Now point `casino.html` at the precompiled bundle and drop Babel entirely.

_[tool: show_html]_

Let me verify the prototype still works with the bundle (and loads fast, no Babel).

_[tool: eval_js]_

_[tool: sleep]_

_[tool: get_webview_logs]_

_[tool: eval_js]_

_[tool: delete_file]_

_[tool: show_html]_

Fast load, no Babel, app renders. The canvas iframes now load this lightweight bundle too. Let me delete the temporary compiler and verify the canvas loads quickly.

_[tool: sleep]_

_[tool: eval_js]_

_[tool: eval_js]_

All 11 render in ~5s now — a big improvement. Let me do a quick light-theme sanity check on the prototype.

_[tool: show_html]_

_[tool: eval_js]_

_[tool: save_screenshot]_

_[tool: view_image]_

_[tool: update_todos]_

Light theme is cohesive and premium — warm cream surfaces, gold accents, readable dark text. Everything is verified and working.Let me set the project title and hand off the prototype.

_[tool: set_project_title]_

_[tool: done]_

_[tool: fork_verifier_agent]_

_[tool: snip]_

Done. **AURUM** is built — a complete, interactive Telegram Mini App crypto casino in a premium gold-on-near-black system (Helvetica display + JetBrains mono for hashes/amounts), dark-first with a working light theme.

**Two deliverables:**
- **`casino.html`** — the live prototype: a Telegram-framed phone with native bottom MainButton, tab nav, and all 11 screens fully playable.
- **`AURUM Canvas.html`** — an overview canvas with every screen in a frame, plus design-token and component reference cards.

**What's in it**
- **Onboarding/age-gate**, **Lobby** (balance header, live crash widget, wins ticker, game grid, leaderboard), **Crash** (the hero — live multiplier curve with **three switchable treatments: Area / Neon / Ribbon**, auto-cashout, live players, past-multiplier row, and running/cashed/crashed states), **Mines, Dice, Plinko, Roulette, Slots** (all interactive), **Wallet** (deposit sheet w/ QR + address + memo, withdraw form, tx history), **Provably-fair verifier**, and **Profile / responsible-gaming** center (limits, self-exclusion, reality check, referral).
- **States** covered: loading skeletons, win/loss, insufficient-funds, self-excluded, disconnected/reconnecting, empty history.
- A recurring **Provably Fair** trust motif across screens (your "decide for me").
- **Tweaks**: currency display (USDT/USD/TON/Credits), demo balance, hide-balance, plus theme and accent.

**Notes**
- It opens to onboarding on first load; `localStorage` then remembers it.
- The JSX lives in `app/*.jsx` but the prototype loads a precompiled `app/bundle.js` (much faster — no in-browser Babel). **If you edit any `app/*.jsx`, the bundle must be regenerated** for changes to show — just tell me and I'll rebuild it.

A verifier is double-checking in the background. Want me to add the other game screens' bottom sheets, wire the deposit/withdraw to actually move balance in more places, or flesh out the editable design-system page?

