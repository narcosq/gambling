/* ============================================================
   AURUM — bottom sheet + toast host.
   ============================================================ */
import type { ReactNode } from 'react';
import { Fragment } from 'react';
import { Icon } from '@/lib/icons';
import type { Toast } from '@/store/appStore';

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  if (!open) return null;
  return (
    <Fragment>
      <div className="sheet-scrim" onClick={onClose} />
      <div className="sheet noscroll" role="dialog" aria-modal="true">
        <div className="sheet-grip" />
        {title && (
          <div className="row-between" style={{ marginBottom: 14 }}>
            <h3 className="sheet-title">{title}</h3>
            <button className="tg-iconbtn" onClick={onClose} aria-label="close">
              <Icon name="close" size={20} />
            </button>
          </div>
        )}
        {children}
        {footer}
      </div>
    </Fragment>
  );
}

export function ToastHost({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toast-host">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="toast"
          style={
            t.tone === 'loss'
              ? { borderColor: 'oklch(0.68 0.18 22 / 0.5)' }
              : t.tone === 'win'
                ? { borderColor: 'oklch(0.78 0.13 158 / 0.5)' }
                : {}
          }
        >
          <Icon
            name={t.tone === 'loss' ? 'warn' : t.tone === 'win' ? 'check' : 'info'}
            size={18}
            style={{
              color:
                t.tone === 'loss'
                  ? 'var(--loss)'
                  : t.tone === 'win'
                    ? 'var(--win)'
                    : 'var(--gold-text)',
              flex: '0 0 auto',
            }}
          />
          <span style={{ flex: 1 }}>{t.msg}</span>
        </div>
      ))}
    </div>
  );
}
