/* ============================================================
   AURUM — amount input with quick chips (½ / 2× / Max etc).
   ============================================================ */
import { Chip } from './primitives';

export interface AmountFieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit?: string;
  chips?: string[];
  onChip?: (chip: string) => void;
}

export function AmountField({
  label,
  value,
  onChange,
  unit = 'USDT',
  chips,
  onChip,
}: AmountFieldProps) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="field">
        <div className="flabel">{label}</div>
        <div className="finput">
          <input
            inputMode="decimal"
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ''))}
            aria-label={label}
          />
          <span className="unit">{unit}</span>
        </div>
      </div>
      {chips && onChip && (
        <div className="chip-row">
          {chips.map((c) => (
            <Chip key={c} onClick={() => onChip(c)}>
              {c}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}
