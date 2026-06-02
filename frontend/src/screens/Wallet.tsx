/* ============================================================
   AURUM — Wallet screen, Deposit & Withdraw sheets.
   ============================================================ */
import { useState } from 'react';
import { TonConnectButton } from '@tonconnect/ui-react';
import { Icon, type IconName } from '@/lib/icons';
import { fmt } from '@/lib/format';
import { TX, type MockTx } from '@/lib/games';
import { Btn, Card, Pill, Seg, FairBadge, ScreenHeader, EmptyState } from '@/components/primitives';
import { AmountField } from '@/components/AmountField';
import { Sheet } from '@/components/Sheet';
import { useGameCtx } from '@/hooks/useGameCtx';

const DEPOSIT_ADDR = 'TQn9Y2khEsLJW1ChVWFMSMeRDow5Kcbq9F';
const DEPOSIT_MEMO = 'AURUM-90241';

interface TxMeta {
  ic: IconName;
  color: string;
  label: string;
  cls: 'in' | 'out';
  sign: string;
}
function txMeta(t: MockTx): TxMeta {
  if (t.type === 'deposit') return { ic: 'arrowDown', color: 'var(--win)', label: 'Deposit', cls: 'in', sign: '+' };
  if (t.type === 'withdraw') return { ic: 'arrowUp', color: 'var(--text-pri)', label: 'Withdrawal', cls: 'out', sign: '' };
  if (t.type === 'win') return { ic: 'trophy', color: 'var(--gold-text)', label: `Win · ${t.game}`, cls: 'in', sign: '+' };
  return { ic: 'dice', color: 'var(--text-sec)', label: `Bet · ${t.game}`, cls: 'out', sign: '' };
}

function TxRow({ t }: { t: MockTx }) {
  const ctx = useGameCtx();
  const m = txMeta(t);
  const statusPill =
    t.status === 'pending' ? (
      <Pill tone="muted">
        <span className="spinner" style={{ width: 9, height: 9, borderWidth: 1.5 }} />
        {t.conf}
      </Pill>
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
          <span>{fmt.ago(t.min)} ago</span>
        </div>
      </div>
      <span className={`tx-amt ${m.cls}`}>
        {m.sign}
        {ctx.fmtBalNum(Math.abs(t.amt))}
      </span>
    </div>
  );
}

export function Wallet() {
  const ctx = useGameCtx();
  const [filter, setFilter] = useState<'all' | 'in' | 'out'>('all');
  const shown = TX.filter(
    (t) => filter === 'all' || (filter === 'in' && t.amt > 0) || (filter === 'out' && t.amt < 0),
  );
  return (
    <div className="tg-page fade-in">
      <ScreenHeader
        title="Wallet"
        sub="USDT · TRC-20 network"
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
        {shown.length ? (
          <div className="list">
            {shown.map((t, i) => (
              <TxRow key={i} t={t} />
            ))}
          </div>
        ) : (
          <EmptyState icon="clock" title="No transactions yet" body="Your deposits, bets and wins will show up here." />
        )}
      </Card>
    </div>
  );
}

/* ---------------- DEPOSIT SHEET ---------------- */
export function DepositSheet({ onClose }: { onClose: () => void }) {
  const ctx = useGameCtx();
  const [copied, setCopied] = useState<'addr' | 'memo' | null>(null);
  const copy = (txt: string, which: 'addr' | 'memo') => {
    void navigator.clipboard?.writeText(txt).catch(() => undefined);
    ctx.toast('Copied to clipboard', 'info');
    setCopied(which);
    setTimeout(() => setCopied(null), 1500);
  };

  const cells: boolean[] = [];
  for (let i = 0; i < 169; i++) {
    const r = Math.floor(i / 13);
    const c = i % 13;
    const corner = (r < 3 && c < 3) || (r < 3 && c > 9) || (r > 9 && c < 3);
    cells.push(corner || (r * 7 + c * 5 + (r ^ c) * 3) % 3 === 0);
  }

  return (
    <Sheet open onClose={onClose} title="Deposit USDT">
      <div className="banner banner-info" style={{ marginBottom: 16 }}>
        <Icon name="info" size={18} />
        Send only <b style={{ margin: '0 3px' }}>USDT (TRC-20)</b> to this address.
      </div>
      <div
        style={{
          width: 168,
          height: 168,
          margin: '0 auto 18px',
          padding: 12,
          background: '#fff',
          borderRadius: 'var(--r-md)',
          display: 'grid',
          gridTemplateColumns: 'repeat(13,1fr)',
          gap: 1,
        }}
      >
        {cells.map((on, i) => (
          <div key={i} style={{ background: on ? '#0a0d12' : '#fff', borderRadius: 1 }} />
        ))}
      </div>

      <div className="stack" style={{ gap: 12 }}>
        <div>
          <div className="balance-label" style={{ marginBottom: 6 }}>
            Wallet address
          </div>
          <button
            className="field center"
            onClick={() => copy(DEPOSIT_ADDR, 'addr')}
            style={{ justifyContent: 'space-between', gap: 10, width: '100%' }}
          >
            <span className="mono" style={{ fontSize: 13, wordBreak: 'break-all', textAlign: 'left' }}>
              {DEPOSIT_ADDR}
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
            Memo / tag{' '}
            <span className="muted" style={{ textTransform: 'none', letterSpacing: 0 }}>
              · required
            </span>
          </div>
          <button
            className="field center"
            onClick={() => copy(DEPOSIT_MEMO, 'memo')}
            style={{ justifyContent: 'space-between', gap: 10, width: '100%' }}
          >
            <span className="mono" style={{ fontSize: 15 }}>
              {DEPOSIT_MEMO}
            </span>
            <Icon
              name={copied === 'memo' ? 'check' : 'copy'}
              size={18}
              style={{ color: copied === 'memo' ? 'var(--win)' : 'var(--gold-text)', flex: '0 0 auto' }}
            />
          </button>
        </div>
      </div>

      <div className="center" style={{ gap: 10, marginTop: 16, justifyContent: 'center' }}>
        <Pill tone="muted">
          <Icon name="clock" size={12} />
          ~1 min · 32 confirmations
        </Pill>
        <FairBadge
          small
          onClick={() => {
            onClose();
            ctx.nav('fairness');
          }}
        />
      </div>

      <div className="center" style={{ justifyContent: 'center', marginTop: 14 }}>
        <TonConnectButton />
      </div>

      <Btn
        variant="gold"
        block
        style={{ marginTop: 18 }}
        onClick={() => {
          ctx.toast('Demo: +500 USDT credited', 'win');
          ctx.setBalance((b) => b + 500);
          onClose();
        }}
      >
        <Icon name="check" size={18} stroke={2.2} />
        Simulate confirmed deposit
      </Btn>
    </Sheet>
  );
}

/* ---------------- WITHDRAW SHEET ---------------- */
export function WithdrawSheet({ onClose }: { onClose: () => void }) {
  const ctx = useGameCtx();
  const [amt, setAmt] = useState('');
  const [addr, setAddr] = useState('');
  const n = parseFloat(amt) || 0;
  const fee = 1;
  const insufficient = n > ctx.balance;
  const tooSmall = n > 0 && n < 10;
  const valid = n >= 10 && !insufficient && addr.length > 20;
  const recv = Math.max(0, n - fee);

  return (
    <Sheet open onClose={onClose} title="Withdraw USDT">
      <div className="stack" style={{ gap: 14 }}>
        <div>
          <AmountField
            label="Amount"
            value={amt}
            onChange={setAmt}
            unit={ctx.currency.code}
            chips={['10', '50', 'Max']}
            onChip={(c) => setAmt(c === 'Max' ? String(ctx.balance) : c)}
          />
          <div className="row-between" style={{ marginTop: 8, fontSize: 12 }}>
            <span className="muted">
              Available: <span className="mono">{ctx.fmtBalNum(ctx.balance)}</span>
            </span>
            <span className="muted">
              Min 10 · Fee {fee} {ctx.currency.code}
            </span>
          </div>
        </div>
        <div className="field">
          <div className="flabel">Destination address (TRC-20)</div>
          <div className="finput">
            <input
              value={addr}
              onChange={(e) => setAddr(e.target.value)}
              placeholder="T…"
              style={{ fontSize: 14 }}
              aria-label="destination address"
            />
          </div>
        </div>

        {insufficient && (
          <div className="banner banner-loss">
            <Icon name="warn" size={18} />
            Insufficient funds — reduce the amount.
          </div>
        )}
        {tooSmall && !insufficient && (
          <div className="banner banner-warn">
            <Icon name="warn" size={18} />
            Minimum withdrawal is 10 {ctx.currency.code}.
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
        style={{ marginTop: 18, opacity: valid ? 1 : 0.5, pointerEvents: valid ? 'auto' : 'none' }}
        onClick={() => {
          ctx.setBalance((b) => b - n);
          ctx.toast('Withdrawal submitted · 4/32 confirmations', 'info');
          onClose();
        }}
      >
        <Icon name="arrowUp" size={18} stroke={2.2} />
        Withdraw {n > 0 ? ctx.fmtBalNum(n) : ''}
      </Btn>
    </Sheet>
  );
}
