/* ============================================================
   AURUM — Profile / Responsible-gaming + Security center.

   Everything here is REAL (no fabricated stats):
   - Identity, balances, RG limits and 2FA status come from api.me().
   - Wagered / Net / Win-rate are aggregated from api.history() — and the
     whole stat strip is hidden when there is no settled history rather
     than showing invented numbers.
   - The referral link is built from the real Telegram username + the
     configured bot username.
   - RG controls (daily deposit / loss limit, reality-check reminder) are
     wired to api.setRgLimits with the authoritative current state; self-
     exclusion uses api.selfExclude and reflects rg_limits.self_excluded_until.
   - SECURITY: TOTP 2FA status + enroll flow (api.enroll2fa → otpauth QR via
     the vendored src/lib/qr.ts → api.enable2fa) and api.disable2fa.

   Stats the backend does not expose (VIP tier, member-since, tier progress)
   are deliberately omitted instead of fabricated.
   ============================================================ */
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Icon, type IconName } from '@/lib/icons';
import { fmt } from '@/lib/format';
import { encodeQr, qrToSvg } from '@/lib/qr';
import { Btn, Card, Avatar, Pill, Switch, ScreenHeader, Skeleton } from '@/components/primitives';
import { useGameCtx } from '@/hooks/useGameCtx';
import { useAppStore } from '@/store/appStore';
import { api } from '@/api';
import { BOT_USERNAME } from '@/api/config';
import { ApiError } from '@/api/errors';
import type { MeResponse, HistoryEntry, TwoFactorEnrollment } from '@/api/types';

function errMessage(e: unknown): string {
  if (e instanceof ApiError) return e.toastMessage;
  if (e instanceof Error) return e.message;
  return 'Something went wrong';
}

function StatTile({ k, v, tone }: { k: string; v: string; tone?: string }) {
  return (
    <div className="card card-pad" style={{ flex: 1, textAlign: 'center', padding: '13px 8px' }}>
      <div className="mono" style={{ fontWeight: 800, fontSize: 19, color: tone || 'var(--text-pri)' }}>
        {v}
      </div>
      <div className="muted" style={{ fontSize: 11, marginTop: 3 }}>
        {k}
      </div>
    </div>
  );
}

function LimitRow({
  ic,
  title,
  sub,
  value,
  on,
  onToggle,
  danger,
}: {
  ic: IconName;
  title: string;
  sub: string;
  value?: ReactNode;
  on?: boolean;
  onToggle?: (v: boolean) => void;
  danger?: boolean;
}) {
  return (
    <div className="li tx-row" style={{ alignItems: 'center' }}>
      <div className="tx-ic" style={{ background: danger ? 'var(--loss-soft)' : 'var(--bg-3)' }}>
        <Icon name={ic} size={19} style={{ color: danger ? 'var(--loss)' : 'var(--gold-text)' }} />
      </div>
      <div className="tx-main">
        <div className="t1">{title}</div>
        <div className="t2">{sub}</div>
      </div>
      {value !== undefined ? (
        <span className="mono sec" style={{ fontWeight: 700, fontSize: 13 }}>
          {value}
        </span>
      ) : (
        <Switch on={on ?? false} onChange={onToggle ?? (() => undefined)} />
      )}
    </div>
  );
}

/* ---- derived history aggregates ---- */
interface Aggregates {
  wagered: number;
  net: number;
  winRate: number;
  rounds: number;
}
function aggregate(items: HistoryEntry[]): Aggregates {
  let wagered = 0;
  let payout = 0;
  let wins = 0;
  for (const h of items) {
    const bet = Number(h.bet);
    const pay = Number(h.payout);
    wagered += bet;
    payout += pay;
    if (pay > 0) wins += 1;
  }
  return {
    wagered,
    net: payout - wagered,
    winRate: items.length ? (wins / items.length) * 100 : 0,
    rounds: items.length,
  };
}

/* ---- 2FA enroll panel ---- */
function SecuritySection({ me }: { me: MeResponse | undefined }) {
  const ctx = useGameCtx();
  const qc = useQueryClient();
  const enabled = me?.two_factor_enabled ?? false;

  const [mode, setMode] = useState<'idle' | 'enrolling' | 'disabling'>('idle');
  const [enrollment, setEnrollment] = useState<TwoFactorEnrollment | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const qrSvg = useMemo(() => {
    if (!enrollment) return '';
    try {
      return qrToSvg(encodeQr(enrollment.otpauthUri, 'M'), 160);
    } catch {
      return '';
    }
  }, [enrollment]);

  const startEnroll = async () => {
    setBusy(true);
    try {
      const e = await api.enroll2fa();
      setEnrollment(e);
      setMode('enrolling');
      setCode('');
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
    } finally {
      setBusy(false);
    }
  };

  const confirmEnable = async () => {
    if (!/^\d{6}$/.test(code) || busy) return;
    setBusy(true);
    try {
      await api.enable2fa(code);
      await qc.invalidateQueries({ queryKey: ['me'] });
      setMode('idle');
      setEnrollment(null);
      setCode('');
      ctx.toast('Two-factor authentication enabled', 'win');
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
    } finally {
      setBusy(false);
    }
  };

  const confirmDisable = async () => {
    if (!/^\d{6}$/.test(code) || busy) return;
    setBusy(true);
    try {
      await api.disable2fa(code);
      await qc.invalidateQueries({ queryKey: ['me'] });
      setMode('idle');
      setCode('');
      ctx.toast('Two-factor authentication disabled', 'info');
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    setMode('idle');
    setEnrollment(null);
    setCode('');
  };

  return (
    <>
      <div className="section-title">
        <h2>Security</h2>
        <span
          className="verified-stamp"
          style={{ color: enabled ? undefined : 'var(--text-muted)', fontSize: 11 }}
        >
          <Icon name={enabled ? 'check' : 'lock'} size={13} />
          {enabled ? '2FA on' : '2FA off'}
        </span>
      </div>
      <Card style={{ padding: '2px 14px' }}>
        <div className="list">
          <div className="li tx-row" style={{ alignItems: 'center' }}>
            <div className="tx-ic" style={{ background: 'var(--bg-3)' }}>
              <Icon name="lock" size={19} style={{ color: 'var(--gold-text)' }} />
            </div>
            <div className="tx-main">
              <div className="t1">Two-factor authentication</div>
              <div className="t2">
                {enabled
                  ? 'Required to authorize withdrawals'
                  : 'Protect withdrawals with a TOTP code'}
              </div>
            </div>
            {mode === 'idle' &&
              (enabled ? (
                <Btn variant="ghost" size="sm" onClick={() => setMode('disabling')}>
                  Disable
                </Btn>
              ) : (
                <Btn variant="gold" size="sm" disabled={busy} onClick={() => void startEnroll()}>
                  {busy ? '…' : 'Enable'}
                </Btn>
              ))}
          </div>
        </div>

        {/* Enroll flow: QR + secret + code confirmation. */}
        {mode === 'enrolling' && enrollment && (
          <div className="stack" style={{ gap: 12, padding: '4px 0 14px' }}>
            <div className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
              Scan this with an authenticator app (or enter the secret manually), then enter the
              6-digit code to finish.
            </div>
            <div
              role="img"
              aria-label="2FA enrollment QR code"
              style={{
                width: 160,
                height: 160,
                margin: '0 auto',
                padding: 10,
                background: '#fff',
                borderRadius: 'var(--r-md)',
              }}
              // SVG is derived from our own vendored encoder over the otpauth URI.
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
            <div>
              <div className="balance-label" style={{ marginBottom: 6 }}>
                Secret key
              </div>
              <button
                className="field center"
                style={{ justifyContent: 'space-between', gap: 10, width: '100%' }}
                onClick={() => {
                  void navigator.clipboard?.writeText(enrollment.secret).catch(() => undefined);
                  ctx.toast('Secret copied', 'info');
                }}
              >
                <span className="mono" style={{ fontSize: 13, wordBreak: 'break-all', textAlign: 'left' }}>
                  {enrollment.secret}
                </span>
                <Icon name="copy" size={18} style={{ color: 'var(--gold-text)', flex: '0 0 auto' }} />
              </button>
            </div>
            <div className="field">
              <div className="flabel">6-digit code</div>
              <div className="finput">
                <input
                  inputMode="numeric"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  style={{ fontSize: 16, letterSpacing: '0.2em' }}
                  aria-label="2fa enrollment code"
                />
                <Icon name="lock" size={16} style={{ color: 'var(--gold-text)' }} />
              </div>
            </div>
            <div className="center" style={{ gap: 8 }}>
              <Btn
                variant="gold"
                size="sm"
                disabled={busy || !/^\d{6}$/.test(code)}
                onClick={() => void confirmEnable()}
              >
                <Icon name="check" size={16} stroke={2.2} />
                Confirm & enable
              </Btn>
              <Btn variant="ghost" size="sm" onClick={cancel}>
                Cancel
              </Btn>
            </div>
          </div>
        )}

        {/* Disable flow: confirm with a current code. */}
        {mode === 'disabling' && (
          <div className="stack" style={{ gap: 12, padding: '4px 0 14px' }}>
            <div className="muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
              Enter a current authenticator code to turn 2FA off.
            </div>
            <div className="field">
              <div className="flabel">6-digit code</div>
              <div className="finput">
                <input
                  inputMode="numeric"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  style={{ fontSize: 16, letterSpacing: '0.2em' }}
                  aria-label="2fa disable code"
                />
                <Icon name="lock" size={16} style={{ color: 'var(--loss)' }} />
              </div>
            </div>
            <div className="center" style={{ gap: 8 }}>
              <Btn
                variant="ghost"
                size="sm"
                disabled={busy || !/^\d{6}$/.test(code)}
                onClick={() => void confirmDisable()}
              >
                <Icon name="lock" size={16} stroke={2.2} />
                Disable 2FA
              </Btn>
              <Btn variant="ghost" size="sm" onClick={cancel}>
                Cancel
              </Btn>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}

export function Profile() {
  const ctx = useGameCtx();
  const qc = useQueryClient();
  const openSheet = useAppStore((s) => s.openSheet);
  const [copied, setCopied] = useState(false);

  const { data: me, isLoading } = useQuery({ queryKey: ['me'], queryFn: () => api.me() });
  const { data: history } = useQuery({ queryKey: ['history'], queryFn: () => api.history() });

  const agg = useMemo(() => aggregate(history?.items ?? []), [history]);

  const rg = me?.rg_limits;
  const username = me?.user.username ?? me?.user.first_name ?? 'player';
  const selfExcludedUntil = rg?.self_excluded_until ?? null;
  const excluded = selfExcludedUntil != null && Date.parse(selfExcludedUntil) > Date.now();

  const referralLink = `t.me/${BOT_USERNAME}?start=${username}`;

  // RG toggles reflect the authoritative current limits and persist on change.
  const depLimitOn = rg?.daily_deposit != null;
  const lossLimitOn = rg?.daily_loss != null;
  const realityOn = (rg?.reality_check_minutes ?? 0) > 0;

  async function patchRg(limits: Record<string, unknown>, toast: string) {
    try {
      await api.setRgLimits(limits);
      await qc.invalidateQueries({ queryKey: ['me'] });
      ctx.toast(toast, 'info');
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
    }
  }
  const toggleDep = (v: boolean) =>
    void patchRg({ daily_deposit: v ? '500' : null }, v ? 'Deposit limit on' : 'Deposit limit off');
  const toggleLoss = (v: boolean) =>
    void patchRg({ daily_loss: v ? '200' : null }, v ? 'Loss limit on' : 'Loss limit off');
  const toggleReality = (v: boolean) =>
    void patchRg(
      { reality_check_minutes: v ? 60 : null },
      v ? 'Reality check on' : 'Reality check off',
    );

  async function selfExclude() {
    try {
      await api.selfExclude(30);
      await qc.invalidateQueries({ queryKey: ['me'] });
      ctx.toast('Account self-excluded for 30 days', 'info');
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
    }
  }

  if (excluded) {
    const until = new Date(selfExcludedUntil as string).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return (
      <div className="tg-page fade-in">
        <ScreenHeader title="Profile" />
        <Card pad style={{ textAlign: 'center', padding: '30px 20px' }}>
          <div
            style={{
              width: 70,
              height: 70,
              borderRadius: 20,
              margin: '0 auto 18px',
              background: 'var(--loss-soft)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <Icon name="lock" size={32} style={{ color: 'var(--loss)' }} />
          </div>
          <h2 style={{ margin: '0 0 8px', fontSize: 20 }}>Account self-excluded</h2>
          <p className="sec" style={{ fontSize: 14, lineHeight: 1.55, margin: '0 auto 20px', maxWidth: 280 }}>
            Play is paused until{' '}
            <b className="mono" style={{ color: 'var(--text-pri)' }}>
              {until}
            </b>
            . Betting is disabled. You can still withdraw your balance.
          </p>
          <Btn variant="ghost" block onClick={() => ctx.nav('wallet')}>
            Withdraw remaining balance
          </Btn>
          <p className="muted" style={{ fontSize: 11, marginTop: 16 }}>
            Need help now? Contact a support line — link in menu.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="tg-page fade-in">
      <ScreenHeader
        title="Profile"
        right={
          <button className="tg-iconbtn" onClick={() => openSheet('menu')} aria-label="settings">
            <Icon name="settings" size={20} />
          </button>
        }
      />

      <div className="center" style={{ gap: 14 }}>
        <Avatar name={username} size={58} style={{ fontSize: 22 }} />
        <div style={{ flex: 1 }}>
          <div className="center" style={{ gap: 8 }}>
            <span style={{ fontWeight: 800, fontSize: 19 }}>{username}</span>
            {me?.two_factor_enabled && (
              <Pill tone="info">
                <Icon name="shield" size={12} />
                Secured
              </Pill>
            )}
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
            {me ? `Balance ${fmt.usdt(Number(me.balances[0]?.amount ?? 0))} ${me.balances[0]?.currency ?? ''}` : 'Loading…'}
          </div>
        </div>
      </div>

      {/* Stats — derived from real settled history; hidden when none. */}
      {isLoading ? (
        <div className="flex" style={{ gap: 10, marginTop: 18 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="card card-pad" style={{ flex: 1, padding: '13px 8px' }}>
              <Skeleton w="60%" h={18} style={{ margin: '0 auto' }} />
              <Skeleton w="40%" h={10} style={{ margin: '8px auto 0' }} />
            </div>
          ))}
        </div>
      ) : agg.rounds > 0 ? (
        <div className="flex" style={{ gap: 10, marginTop: 18 }}>
          <StatTile k="Wagered" v={fmt.usdt(agg.wagered, 0)} />
          <StatTile
            k="Net profit"
            v={(agg.net >= 0 ? '+' : '') + fmt.usdt(agg.net, 0)}
            tone={agg.net >= 0 ? 'var(--win)' : 'var(--loss)'}
          />
          <StatTile k="Win rate" v={`${agg.winRate.toFixed(1)}%`} />
        </div>
      ) : (
        <Card pad style={{ marginTop: 18, textAlign: 'center' }}>
          <div className="muted" style={{ fontSize: 13 }}>
            Play a few rounds — your wagered, net and win-rate stats appear here.
          </div>
        </Card>
      )}

      <div className="section-title">
        <h2>Refer &amp; earn</h2>
      </div>
      <Card pad style={{ background: 'radial-gradient(120% 120% at 100% 0%, rgba(212,175,55,0.16), var(--bg-2) 60%)' }}>
        <div className="center" style={{ gap: 11 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 11,
              background: 'var(--gold-text)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <Icon name="gift" size={22} style={{ color: '#0a0d12' }} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700 }}>Earn 25% of the house edge</div>
            <div className="muted" style={{ fontSize: 12 }}>
              from everyone you invite, forever
            </div>
          </div>
        </div>
        <button
          className="field center"
          onClick={() => {
            void navigator.clipboard?.writeText(referralLink).catch(() => undefined);
            setCopied(true);
            ctx.toast('Referral link copied', 'info');
            setTimeout(() => setCopied(false), 1500);
          }}
          style={{ justifyContent: 'space-between', width: '100%', marginTop: 12 }}
        >
          <span className="mono" style={{ fontSize: 13, wordBreak: 'break-all', textAlign: 'left' }}>
            {referralLink}
          </span>
          <Icon name={copied ? 'check' : 'copy'} size={18} style={{ color: copied ? 'var(--win)' : 'var(--gold-text)', flex: '0 0 auto' }} />
        </button>
      </Card>

      <div className="section-title">
        <h2>Responsible gaming</h2>
        <span className="verified-stamp" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
          <Icon name="shield" size={13} />
          Always on
        </span>
      </div>
      <Card style={{ padding: '2px 14px' }}>
        <div className="list">
          <LimitRow
            ic="wallet"
            title="Daily deposit limit"
            sub={depLimitOn ? `Capped at ${fmt.usdt(Number(rg?.daily_deposit), 0)} USDT / day` : 'No limit set'}
            on={depLimitOn}
            onToggle={toggleDep}
          />
          <LimitRow
            ic="trend"
            title="Loss limit"
            sub={lossLimitOn ? `Capped at ${fmt.usdt(Number(rg?.daily_loss), 0)} USDT / day` : 'No limit set'}
            on={lossLimitOn}
            onToggle={toggleLoss}
          />
          <LimitRow
            ic="clock"
            title="Reality check"
            sub={realityOn ? `Reminder every ${rg?.reality_check_minutes} min` : 'Off'}
            on={realityOn}
            onToggle={toggleReality}
          />
          {rg?.session_minutes != null && (
            <LimitRow
              ic="info"
              title="Session limit"
              sub="Max play time per session"
              value={`${rg.session_minutes}m`}
            />
          )}
        </div>
      </Card>

      {/* Security / 2FA */}
      <SecuritySection me={me} />

      <Card style={{ padding: '2px 14px', marginTop: 12, borderColor: 'var(--border-gold)' }}>
        <button className="li tx-row" onClick={() => void selfExclude()} style={{ width: '100%', textAlign: 'left' }}>
          <div className="tx-ic" style={{ background: 'var(--loss-soft)' }}>
            <Icon name="lock" size={19} style={{ color: 'var(--loss)' }} />
          </div>
          <div className="tx-main">
            <div className="t1" style={{ color: 'var(--loss)' }}>
              Self-exclude
            </div>
            <div className="t2">Pause your account for 30 days or more</div>
          </div>
          <Icon name="chevR" size={18} className="muted" />
        </button>
      </Card>

      <p className="muted" style={{ fontSize: 11, textAlign: 'center', marginTop: 20, lineHeight: 1.5 }}>
        Gambling can be addictive. 18+ only.
        <br />
        If it stops being fun, take a break.
      </p>
    </div>
  );
}
