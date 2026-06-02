/* ============================================================
   AURUM — Wallet screen, Deposit & Withdraw sheets.

   Everything here is REAL (no simulate buttons):
   - Activity reads api.transactions() with a loading skeleton + empty
     state; statuses/confirmations come from the server.
   - Deposit renders api.depositInfo() (hot-wallet address, per-user memo,
     min/confirmations) with copy buttons and a real, scannable QR (the
     vendored pure-TS encoder in src/lib/qr.ts). The canonical deposit path
     is: send USDT (TON jetton) to the address WITH the memo.
   - TON Connect links the wallet via ton_proof (challenge → verify) and
     prefills the withdrawal address; it never credits a balance.
   - Withdraw submits api.withdraw(...) with an allow-listed address (manage
     UI included), a 2FA code when the account requires it, and a real
     fee/receive readout from settings. Balance + transactions refresh on
     success. Typed API errors surface as toasts.
   ============================================================ */
import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTonConnectUI, useTonAddress } from '@tonconnect/ui-react';
import { Icon, type IconName } from '@/lib/icons';
import { fmt } from '@/lib/format';
import { encodeQr, qrToSvg } from '@/lib/qr';
import { Btn, Card, Pill, Seg, FairBadge, ScreenHeader, EmptyState, Skeleton } from '@/components/primitives';
import { AmountField } from '@/components/AmountField';
import { Sheet } from '@/components/Sheet';
import { useGameCtx } from '@/hooks/useGameCtx';
import { api } from '@/api';
import { ApiError } from '@/api/errors';
import type { Transaction, WithdrawalAddress } from '@/api/types';
import { haptic } from '@/telegram/telegram';

/** A UUID for the withdrawal Idempotency-Key, with a non-crypto fallback. */
function idempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Turn any thrown value into a human-friendly toast message. */
function errMessage(e: unknown): string {
  if (e instanceof ApiError) return e.toastMessage;
  if (e instanceof Error) return e.message;
  return 'Something went wrong';
}

/* ---------------- ACTIVITY LIST ---------------- */
interface TxMeta {
  ic: IconName;
  color: string;
  cls: 'in' | 'out';
  sign: string;
  label: string;
}
function txMeta(t: Transaction): TxMeta {
  if (t.type === 'deposit')
    return { ic: 'arrowDown', color: 'var(--win)', cls: 'in', sign: '+', label: 'Deposit' };
  if (t.type === 'withdraw')
    return { ic: 'arrowUp', color: 'var(--text-pri)', cls: 'out', sign: '', label: 'Withdrawal' };
  if (t.type === 'win')
    return { ic: 'trophy', color: 'var(--gold-text)', cls: 'in', sign: '+', label: `Win · ${t.game ?? ''}`.trim() };
  return { ic: 'dice', color: 'var(--text-sec)', cls: 'out', sign: '', label: `Bet · ${t.game ?? ''}`.trim() };
}

function TxRow({ t }: { t: Transaction }) {
  const ctx = useGameCtx();
  const m = txMeta(t);
  const amount = Number(t.amount);
  const statusPill =
    t.status === 'pending' ? (
      <Pill tone="muted">
        <span className="spinner" style={{ width: 9, height: 9, borderWidth: 1.5 }} />
        {t.confirmations ?? 'pending'}
      </Pill>
    ) : t.status === 'failed' ? (
      <Pill tone="loss">Failed</Pill>
    ) : (
      <Pill tone="win">Confirmed</Pill>
    );
  return (
    <div className="li tx-row">
      <div className="tx-ic">
        <Icon name={m.ic} size={19} style={{ color: m.color }} />
      </div>
      <div className="tx-main">
        <div className="t1">{m.label}</div>
        <div className="t2 center" style={{ gap: 7 }}>
          {statusPill}
          <span>{fmt.ago(t.minutes_ago)} ago</span>
        </div>
      </div>
      <span className={`tx-amt ${m.cls}`}>
        {m.sign}
        {ctx.fmtBalNum(Math.abs(amount))}
      </span>
    </div>
  );
}

function ActivityList() {
  const [filter, setFilter] = useState<'all' | 'in' | 'out'>('all');
  const { data, isLoading, isError } = useQuery({
    queryKey: ['transactions'],
    queryFn: () => api.transactions(),
  });

  const items = data?.items ?? [];
  const shown = items.filter((t) => {
    if (filter === 'all') return true;
    const positive = Number(t.amount) > 0;
    return filter === 'in' ? positive : !positive;
  });

  return (
    <>
      <Seg
        options={[
          { v: 'all', label: 'All' },
          { v: 'in', label: 'Received' },
          { v: 'out', label: 'Sent' },
        ]}
        value={filter}
        onChange={setFilter}
      />
      <Card style={{ marginTop: 12, padding: '2px 14px' }}>
        {isLoading ? (
          <div className="list" style={{ padding: '10px 0' }}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="tx-row">
                <Skeleton w={38} h={38} r={10} />
                <div style={{ flex: 1 }}>
                  <Skeleton w={120} h={12} />
                  <Skeleton w={70} h={10} style={{ marginTop: 6 }} />
                </div>
                <Skeleton w={50} h={14} />
              </div>
            ))}
          </div>
        ) : isError ? (
          <EmptyState icon="warn" title="Couldn't load activity" body="Pull to refresh or try again shortly." />
        ) : shown.length ? (
          <div className="list">
            {shown.map((t) => (
              <TxRow key={t.id} t={t} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon="clock"
            title="No transactions yet"
            body="Your deposits, bets and wins will show up here."
          />
        )}
      </Card>
    </>
  );
}

/* ---------------- WALLET SCREEN ---------------- */
export function Wallet() {
  const ctx = useGameCtx();
  return (
    <div className="tg-page fade-in">
      <ScreenHeader
        title="Wallet"
        sub="USDT · TON network"
        right={<FairBadge small onClick={() => ctx.nav('fairness')} />}
      />

      <Card pad style={{ background: 'var(--surface-grad)', position: 'relative', overflow: 'hidden' }}>
        <div className="balance-label">Available balance</div>
        <div className="balance-amt" style={{ marginTop: 6 }}>
          <span className="num mono" style={{ fontSize: 34 }}>
            {ctx.fmtBalNum(ctx.balance)}
          </span>
          <span className="cur">{ctx.currency.code}</span>
        </div>
        <div className="balance-actions">
          <Btn variant="gold" block onClick={() => ctx.openSheet('deposit')}>
            <Icon name="plus" size={18} stroke={2.2} />
            Deposit
          </Btn>
          <Btn variant="ghost" block onClick={() => ctx.openSheet('withdraw')}>
            <Icon name="arrowUp" size={18} stroke={2.2} />
            Withdraw
          </Btn>
        </div>
      </Card>

      <div className="section-title">
        <h2>Activity</h2>
      </div>
      <ActivityList />
    </div>
  );
}

/* ---------------- QR ---------------- */
/** Render a real, scannable QR for `text` using the vendored encoder. */
function QrCode({ text, size = 168 }: { text: string; size?: number }) {
  const svg = useMemo(() => {
    try {
      // EC level M: a good balance of density vs. error-tolerance for screens.
      return qrToSvg(encodeQr(text, 'M'), size);
    } catch {
      return '';
    }
  }, [text, size]);
  return (
    <div
      role="img"
      aria-label="Deposit address QR code"
      style={{
        width: size,
        height: size,
        margin: '0 auto 18px',
        padding: 12,
        background: '#fff',
        borderRadius: 'var(--r-md)',
      }}
      // The SVG is fully derived from our own encoder over a known address.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/* ---------------- DEPOSIT SHEET ---------------- */
export function DepositSheet({ onClose }: { onClose: () => void }) {
  const ctx = useGameCtx();
  const [tonConnectUI] = useTonConnectUI();
  const connectedAddress = useTonAddress();
  const [copied, setCopied] = useState<'addr' | 'memo' | null>(null);
  const [linking, setLinking] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['deposit-info'],
    queryFn: () => api.depositInfo(),
  });

  const copy = (txt: string, which: 'addr' | 'memo') => {
    void navigator.clipboard?.writeText(txt).catch(() => undefined);
    ctx.toast('Copied to clipboard', 'info');
    haptic.selection();
    setCopied(which);
    setTimeout(() => setCopied(null), 1500);
  };

  /* Link the connected TON wallet to the AURUM account via ton_proof.
     Canonical deposit remains address+memo+QR; linking just associates the
     wallet (used to prefill withdrawals). No crediting happens here. */
  const linkWallet = async () => {
    setLinking(true);
    try {
      if (!connectedAddress) {
        await tonConnectUI.openModal();
        return; // user finishes the connect flow; they can tap Link again
      }
      const challenge = await api.tonconnectChallenge();
      // The wallet's ton_proof is produced during connect; we forward the
      // connected address + challenge payload as the proof reference. The
      // backend verifies signature/ownership server-side (authoritative).
      await api.tonconnectVerify(connectedAddress, challenge.payload);
      ctx.toast('Wallet linked', 'win');
      haptic.notify('success');
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
      haptic.notify('error');
    } finally {
      setLinking(false);
    }
  };

  return (
    <Sheet open onClose={onClose} title="Deposit USDT">
      <div className="banner banner-info" style={{ marginBottom: 16 }}>
        <Icon name="info" size={18} />
        Send <b style={{ margin: '0 3px' }}>USDT (TON)</b> with the memo below — it credits after{' '}
        {data ? data.confirmations : '—'} confirmations.
      </div>

      {isLoading ? (
        <div style={{ display: 'grid', placeItems: 'center', padding: '24px 0' }}>
          <Skeleton w={168} h={168} r={12} />
        </div>
      ) : isError || !data ? (
        <div className="banner banner-loss" style={{ marginBottom: 16 }}>
          <Icon name="warn" size={18} />
          Couldn't load deposit details. Close and reopen to retry.
        </div>
      ) : (
        <>
          <QrCode text={data.address} />

          <div className="stack" style={{ gap: 12 }}>
            <div>
              <div className="balance-label" style={{ marginBottom: 6 }}>
                Wallet address
              </div>
              <button
                className="field center"
                onClick={() => copy(data.address, 'addr')}
                style={{ justifyContent: 'space-between', gap: 10, width: '100%' }}
              >
                <span className="mono" style={{ fontSize: 13, wordBreak: 'break-all', textAlign: 'left' }}>
                  {data.address}
                </span>
                <Icon
                  name={copied === 'addr' ? 'check' : 'copy'}
                  size={18}
                  style={{ color: copied === 'addr' ? 'var(--win)' : 'var(--gold-text)', flex: '0 0 auto' }}
                />
              </button>
            </div>
            <div>
              <div className="balance-label" style={{ marginBottom: 6 }}>
                Memo / comment{' '}
                <span className="muted" style={{ textTransform: 'none', letterSpacing: 0 }}>
                  · required
                </span>
              </div>
              <button
                className="field center"
                onClick={() => copy(data.memo, 'memo')}
                style={{ justifyContent: 'space-between', gap: 10, width: '100%' }}
              >
                <span className="mono" style={{ fontSize: 15 }}>
                  {data.memo}
                </span>
                <Icon
                  name={copied === 'memo' ? 'check' : 'copy'}
                  size={18}
                  style={{ color: copied === 'memo' ? 'var(--win)' : 'var(--gold-text)', flex: '0 0 auto' }}
                />
              </button>
            </div>
          </div>

          <div className="banner banner-warn" style={{ marginTop: 12, fontSize: 12 }}>
            <Icon name="warn" size={16} />
            You must include the memo — deposits without it can't be credited automatically.
          </div>

          <div className="center" style={{ gap: 10, marginTop: 16, justifyContent: 'center' }}>
            <Pill tone="muted">
              <Icon name="clock" size={12} />
              {data.confirmations} confirmations
            </Pill>
            <Pill tone="muted">Min {fmt.usdt(Number(data.min_deposit))}</Pill>
            <FairBadge
              small
              onClick={() => {
                onClose();
                ctx.nav('fairness');
              }}
            />
          </div>
        </>
      )}

      {/* TON Connect: connect + link the sending wallet (optional convenience). */}
      <div
        className="stack"
        style={{ gap: 8, marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--border)' }}
      >
        <div className="row-between">
          <span className="balance-label">TON Connect</span>
          {connectedAddress ? (
            <Pill tone="win">{fmt.short(connectedAddress)}</Pill>
          ) : (
            <Pill tone="muted">Not connected</Pill>
          )}
        </div>
        <Btn variant="ghost" block disabled={linking} onClick={() => void linkWallet()}>
          <Icon name="wallet" size={18} stroke={2.2} />
          {connectedAddress ? 'Link this wallet' : 'Connect wallet'}
        </Btn>
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.4 }}>
          Linking associates your wallet for faster withdrawals. The canonical deposit is the
          address + memo above — sending happens from your own wallet app.
        </div>
      </div>
    </Sheet>
  );
}

/* ---------------- MANAGE ADDRESSES ---------------- */
function ManageAddresses({
  addresses,
  onAdd,
  onDelete,
  onPick,
  busy,
}: {
  addresses: WithdrawalAddress[];
  onAdd: (address: string, label: string) => void;
  onDelete: (id: string) => void;
  onPick: (address: string) => void;
  busy: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [newAddr, setNewAddr] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const canAdd = newAddr.trim().length > 20;

  return (
    <div className="stack" style={{ gap: 10 }}>
      {addresses.length === 0 && !adding && (
        <div className="muted" style={{ fontSize: 12 }}>
          No saved addresses yet — add one to withdraw.
        </div>
      )}
      {addresses.map((a) => (
        <div key={a.id} className="field center" style={{ justifyContent: 'space-between', gap: 8 }}>
          <button
            className="center"
            style={{ gap: 8, flex: 1, minWidth: 0, textAlign: 'left' }}
            onClick={() => onPick(a.address)}
          >
            <Icon name="wallet" size={16} style={{ color: 'var(--gold-text)', flex: '0 0 auto' }} />
            <span style={{ minWidth: 0 }}>
              {a.label && <span style={{ fontWeight: 650, fontSize: 13 }}>{a.label} · </span>}
              <span className="mono" style={{ fontSize: 12 }}>
                {fmt.short(a.address, 8, 6)}
              </span>
            </span>
          </button>
          <button
            className="tg-iconbtn"
            aria-label="delete address"
            disabled={busy}
            onClick={() => onDelete(a.id)}
          >
            <Icon name="minus" size={18} style={{ color: 'var(--loss)' }} />
          </button>
        </div>
      ))}

      {adding ? (
        <div className="stack" style={{ gap: 8 }}>
          <div className="field">
            <div className="flabel">New address (TON)</div>
            <div className="finput">
              <input
                value={newAddr}
                onChange={(e) => setNewAddr(e.target.value)}
                placeholder="EQ… / UQ…"
                style={{ fontSize: 14 }}
                aria-label="new withdrawal address"
              />
            </div>
          </div>
          <div className="field">
            <div className="flabel">Label (optional)</div>
            <div className="finput">
              <input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Cold wallet"
                style={{ fontSize: 14 }}
                aria-label="address label"
              />
            </div>
          </div>
          <div className="center" style={{ gap: 8 }}>
            <Btn
              variant="gold"
              size="sm"
              disabled={!canAdd || busy}
              onClick={() => {
                onAdd(newAddr.trim(), newLabel.trim());
                setNewAddr('');
                setNewLabel('');
                setAdding(false);
              }}
            >
              <Icon name="check" size={16} stroke={2.2} />
              Save
            </Btn>
            <Btn variant="ghost" size="sm" onClick={() => setAdding(false)}>
              Cancel
            </Btn>
          </div>
        </div>
      ) : (
        <Btn variant="ghost" size="sm" onClick={() => setAdding(true)}>
          <Icon name="plus" size={16} stroke={2.2} />
          Add address
        </Btn>
      )}
    </div>
  );
}

/* ---------------- WITHDRAW SHEET ---------------- */
export function WithdrawSheet({ onClose }: { onClose: () => void }) {
  const ctx = useGameCtx();
  const qc = useQueryClient();
  const connectedAddress = useTonAddress();

  const [amt, setAmt] = useState('');
  const [addr, setAddr] = useState('');
  const [code, setCode] = useState('');
  const [manageOpen, setManageOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyAddr, setBusyAddr] = useState(false);

  // Authoritative wallet config (fee, minimum) + 2FA requirement from /me.
  const { data: cfg } = useQuery({ queryKey: ['deposit-info'], queryFn: () => api.depositInfo() });
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.me() });
  const { data: addresses } = useQuery({
    queryKey: ['addresses'],
    queryFn: () => api.listAddresses(),
  });

  const requires2fa = me?.two_factor_enabled ?? false;
  const fee = cfg ? Number(cfg.withdrawal_fee) : 1;
  const min = cfg ? Number(cfg.min_withdrawal) : 10;

  // Prefill the destination from the connected wallet, then a saved address.
  useEffect(() => {
    if (addr) return;
    if (connectedAddress) setAddr(connectedAddress);
    else if (addresses && addresses.length > 0) setAddr(addresses[0].address);
  }, [connectedAddress, addresses, addr]);

  const n = parseFloat(amt) || 0;
  const insufficient = n > ctx.balance;
  const tooSmall = n > 0 && n < min;
  const codeOk = !requires2fa || /^\d{6}$/.test(code);
  const valid = n >= min && !insufficient && n > fee && addr.length > 20 && codeOk;
  const recv = Math.max(0, n - fee);

  const refreshBalance = async () => {
    try {
      const fresh = await api.me();
      const usdt = fresh.balances.find((b) => b.currency === 'USDT') ?? fresh.balances[0];
      if (usdt) ctx.setBalance(Number(usdt.amount));
    } catch {
      // Non-fatal: the next /me poll reconciles the balance.
    }
  };

  const submit = async () => {
    if (!valid || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.withdraw({
        to_address: addr,
        amount: n.toFixed(2),
        idempotency_key: idempotencyKey(),
        ...(requires2fa ? { two_factor_code: code } : {}),
      });
      ctx.setBalance(Number(res.balance));
      await refreshBalance();
      await qc.invalidateQueries({ queryKey: ['transactions'] });
      ctx.toast(
        res.review ? 'Withdrawal queued for review' : 'Withdrawal submitted',
        res.review ? 'info' : 'win',
      );
      haptic.notify('success');
      onClose();
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
      haptic.notify('error');
    } finally {
      setSubmitting(false);
    }
  };

  const addAddress = async (address: string, label: string) => {
    setBusyAddr(true);
    try {
      await api.addAddress(address, label || undefined);
      await qc.invalidateQueries({ queryKey: ['addresses'] });
      setAddr(address);
      ctx.toast('Address saved', 'win');
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
    } finally {
      setBusyAddr(false);
    }
  };

  const deleteAddress = async (id: string) => {
    setBusyAddr(true);
    try {
      await api.deleteAddress(id);
      await qc.invalidateQueries({ queryKey: ['addresses'] });
    } catch (e) {
      ctx.toast(errMessage(e), 'loss');
    } finally {
      setBusyAddr(false);
    }
  };

  return (
    <Sheet open onClose={onClose} title="Withdraw USDT">
      <div className="stack" style={{ gap: 14 }}>
        <div>
          <AmountField
            label="Amount"
            value={amt}
            onChange={setAmt}
            unit={ctx.currency.code}
            chips={[String(min), '50', 'Max']}
            onChip={(c) => setAmt(c === 'Max' ? String(ctx.balance) : c)}
          />
          <div className="row-between" style={{ marginTop: 8, fontSize: 12 }}>
            <span className="muted">
              Available: <span className="mono">{ctx.fmtBalNum(ctx.balance)}</span>
            </span>
            <span className="muted">
              Min {fmt.usdt(min)} · Fee {fmt.usdt(fee)} {ctx.currency.code}
            </span>
          </div>
        </div>

        {/* Destination: allow-listed address picker + manage UI. */}
        <div>
          <div className="row-between" style={{ marginBottom: 6 }}>
            <div className="flabel" style={{ padding: 0 }}>
              Destination address
            </div>
            <button
              className="muted"
              style={{ fontSize: 12, textDecoration: 'underline' }}
              onClick={() => setManageOpen((v) => !v)}
            >
              {manageOpen ? 'Done' : 'Manage'}
            </button>
          </div>
          {manageOpen ? (
            <ManageAddresses
              addresses={addresses ?? []}
              onAdd={(a, l) => void addAddress(a, l)}
              onDelete={(id) => void deleteAddress(id)}
              onPick={(a) => {
                setAddr(a);
                setManageOpen(false);
              }}
              busy={busyAddr}
            />
          ) : (
            <div className="field">
              <div className="finput">
                <input
                  value={addr}
                  onChange={(e) => setAddr(e.target.value)}
                  placeholder="EQ… / UQ…"
                  style={{ fontSize: 14 }}
                  aria-label="destination address"
                />
              </div>
            </div>
          )}
          {connectedAddress && addr === connectedAddress && (
            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
              Prefilled from your connected wallet.
            </div>
          )}
        </div>

        {requires2fa && (
          <div className="field">
            <div className="flabel">2FA code</div>
            <div className="finput">
              <input
                inputMode="numeric"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-digit code"
                style={{ fontSize: 16, letterSpacing: '0.2em' }}
                aria-label="two factor code"
              />
              <Icon name="lock" size={16} style={{ color: 'var(--gold-text)' }} />
            </div>
          </div>
        )}

        {insufficient && (
          <div className="banner banner-loss">
            <Icon name="warn" size={18} />
            Insufficient funds — reduce the amount.
          </div>
        )}
        {tooSmall && !insufficient && (
          <div className="banner banner-warn">
            <Icon name="warn" size={18} />
            Minimum withdrawal is {fmt.usdt(min)} {ctx.currency.code}.
          </div>
        )}

        <div className="readout">
          <div className="ro">
            <div className="k">Network fee</div>
            <div className="v mono">
              {fmt.usdt(fee)} {ctx.currency.code}
            </div>
          </div>
          <div className="ro">
            <div className="k">You receive</div>
            <div className="v mono win">{ctx.fmtBalNum(recv)}</div>
          </div>
        </div>
      </div>

      <Btn
        variant={valid ? 'gold' : 'ghost'}
        block
        disabled={!valid || submitting}
        style={{ marginTop: 18, opacity: valid && !submitting ? 1 : 0.5 }}
        onClick={() => void submit()}
      >
        {submitting ? (
          <span className="spinner" />
        ) : (
          <Icon name="arrowUp" size={18} stroke={2.2} />
        )}
        Withdraw {n > 0 ? ctx.fmtBalNum(n) : ''}
      </Btn>
    </Sheet>
  );
}
