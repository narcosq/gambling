/* ============================================================
   AURUM — Onboarding / age gate (3 steps).
   ============================================================ */
import { useState } from 'react';
import { Icon, type IconName } from '@/lib/icons';
import { strings } from '@/lib/i18n';
import { MainButton } from '@/components/chrome';
import { usePrefsStore } from '@/store/prefsStore';

interface Step {
  ic: IconName;
  t: string;
  b: string;
}

const STEPS: Step[] = [
  {
    ic: 'shield',
    t: 'Provably fair, always',
    b: 'Every bet is generated from a hashed server seed you can verify yourself. No house edge tricks — just math you can check.',
  },
  {
    ic: 'wallet',
    t: 'Your crypto, your control',
    b: 'Deposit and withdraw USDT directly to your wallet. Non-custodial flow, on-chain confirmations, no holds.',
  },
  {
    ic: 'lock',
    t: 'Play responsibly',
    b: 'Set deposit & loss limits, take a break with reality checks, or self-exclude any time. We surface the tools up front.',
  },
];

export function Onboarding() {
  const finishOnboarding = usePrefsStore((s) => s.finishOnboarding);
  const [step, setStep] = useState(0);
  const [adult, setAdult] = useState(false);
  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div
      className="tg-page has-mainbtn fade-in"
      style={{ display: 'flex', flexDirection: 'column', minHeight: '100%', paddingTop: 12 }}
    >
      <div className="center" style={{ gap: 6, justifyContent: 'center', marginTop: 8 }}>
        {STEPS.map((_, i) => (
          <span
            key={i}
            style={{
              width: i === step ? 22 : 7,
              height: 7,
              borderRadius: 9,
              background: i === step ? 'var(--gold)' : 'var(--bg-4)',
              transition: 'all .3s',
            }}
          />
        ))}
      </div>
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          textAlign: 'center',
          padding: '20px 6px',
        }}
      >
        <div
          style={{
            width: 86,
            height: 86,
            borderRadius: 24,
            margin: '0 auto 26px',
            background: 'var(--surface-grad)',
            border: '1px solid var(--border-gold)',
            display: 'grid',
            placeItems: 'center',
            boxShadow: 'var(--glow-gold)',
          }}
        >
          <Icon name={s.ic} size={40} stroke={1.6} style={{ color: 'var(--gold-bright)' }} />
        </div>
        <h1 style={{ fontSize: 27, fontWeight: 800, letterSpacing: '-0.02em', margin: '0 0 12px' }}>
          {s.t}
        </h1>
        <p className="sec" style={{ fontSize: 15, lineHeight: 1.55, margin: '0 auto', maxWidth: 300 }}>
          {s.b}
        </p>
      </div>
      {last && (
        <button
          className="center"
          onClick={() => setAdult(!adult)}
          style={{
            gap: 11,
            background: 'var(--bg-2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--r-md)',
            padding: 13,
            textAlign: 'left',
            width: '100%',
          }}
        >
          <span
            style={{
              width: 22,
              height: 22,
              borderRadius: 6,
              border: '1.5px solid var(--border-gold)',
              background: adult ? 'var(--gold)' : 'transparent',
              display: 'grid',
              placeItems: 'center',
              flex: '0 0 auto',
            }}
          >
            {adult && <Icon name="check" size={15} stroke={3} style={{ color: '#0a0d12' }} />}
          </span>
          <span style={{ fontSize: 13, lineHeight: 1.4 }} className="sec">
            I confirm I am <b style={{ color: 'var(--text-pri)' }}>18 or older</b> and agree to the
            Terms & Responsible Gaming policy.
          </span>
        </button>
      )}
      <MainButton
        config={{
          label: last ? strings.onboarding.enter : strings.onboarding.continue,
          icon: last ? 'arrowRight' : null,
          disabled: last && !adult,
          onClick: () => (last ? finishOnboarding() : setStep(step + 1)),
        }}
      />
    </div>
  );
}
