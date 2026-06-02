/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // AURUM design tokens are exposed as CSS variables in src/styles/tokens.css.
      // Tailwind utilities map onto those variables so utility tweaks stay on-brand.
      colors: {
        'bg-0': 'var(--bg-0)',
        'bg-1': 'var(--bg-1)',
        'bg-2': 'var(--bg-2)',
        'bg-3': 'var(--bg-3)',
        'bg-4': 'var(--bg-4)',
        gold: 'var(--gold)',
        'gold-bright': 'var(--gold-bright)',
        'gold-deep': 'var(--gold-deep)',
        'gold-text': 'var(--gold-text)',
        'text-pri': 'var(--text-pri)',
        'text-sec': 'var(--text-sec)',
        'text-muted': 'var(--text-muted)',
        win: 'var(--win)',
        loss: 'var(--loss)',
        warn: 'var(--warn)',
        info: 'var(--info)',
      },
      fontFamily: {
        display: 'var(--font-display)',
        body: 'var(--font-body)',
        mono: 'var(--font-mono)',
      },
      borderRadius: {
        xs: 'var(--r-xs)',
        sm: 'var(--r-sm)',
        md: 'var(--r-md)',
        lg: 'var(--r-lg)',
        xl: 'var(--r-xl)',
        pill: 'var(--r-pill)',
      },
    },
  },
  // The ported app.css uses semantic class names; Tailwind preflight would
  // clash with those resets, so we disable preflight and keep app.css authoritative.
  corePlugins: {
    preflight: false,
  },
  plugins: [],
};
