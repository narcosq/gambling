/* ============================================================
   AURUM — formatting helpers (ported from the prototype's fmt).
   ============================================================ */

export const fmt = {
  /** USDT-style fixed-decimal grouped number. */
  usdt(n: number | string, dp = 2): string {
    const v = Number(n);
    return v.toLocaleString('en-US', {
      minimumFractionDigits: dp,
      maximumFractionDigits: dp,
    });
  },
  /** Multiplier with trailing ×, e.g. "2.41×". */
  mult(n: number | string): string {
    return Number(n).toFixed(2) + '×';
  },
  /** Truncate a long address: head…tail. */
  short(addr: string, a = 6, b = 6): string {
    return addr.slice(0, a) + '…' + addr.slice(-b);
  },
  /** Relative "time ago" from a number of minutes. */
  ago(min: number): string {
    if (min < 1) return 'now';
    if (min < 60) return `${min}m`;
    if (min < 1440) return `${Math.floor(min / 60)}h`;
    return `${Math.floor(min / 1440)}d`;
  },
};
