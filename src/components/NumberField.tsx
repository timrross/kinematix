/**
 * A number you can actually type. While it has focus the field shows exactly
 * what was typed ("-", "12.", empty), and only a finished, in-range value
 * reaches the design: after a short pause, on Enter, or on leaving the field.
 * Escape puts back the value it started with.
 */

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

interface Props {
  value: number;
  onCommit: (v: number) => void;
  label: string;
  min?: number;
  max?: number;
  /** Arrow-key step. Shift is five times this, Alt a tenth of a unit. */
  step?: number;
  decimals?: number;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
}

const PAUSE_MS = 500;

export function parseNumber(s: string): number | null {
  const t = s.trim().replace(',', '.').replace('−', '-');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? parseFloat(t) : null;
}

export default function NumberField({
  value, onCommit, label, min = -Infinity, max = Infinity, step = 1, decimals = 1, disabled, placeholder, title,
}: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const start = useRef(value);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const round = (v: number) => Math.round(v * 10 ** decimals) / 10 ** decimals;
  const clamp = (v: number) => round(Math.min(max, Math.max(min, v)));
  const shown = Number.isFinite(value) ? String(round(value)) : '';

  function commit(v: number) {
    window.clearTimeout(timer.current);
    if (v !== round(value)) onCommit(v);
  }

  function type(s: string) {
    setDraft(s);
    window.clearTimeout(timer.current);
    const v = parseNumber(s);
    // "13" on the way to "1300" is out of range, so it waits rather than clamps.
    if (v !== null && v >= min && v <= max) timer.current = window.setTimeout(() => commit(round(v)), PAUSE_MS);
  }

  function settle() {
    const v = draft === null ? null : parseNumber(draft);
    window.clearTimeout(timer.current);
    if (v !== null) commit(clamp(v));
    setDraft(null);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') { settle(); e.currentTarget.select(); return; }
    if (e.key === 'Escape') {
      e.stopPropagation();
      window.clearTimeout(timer.current);
      setDraft(null);
      if (Number.isFinite(start.current)) commit(start.current);
      return;
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const by = (e.altKey ? 0.1 : e.shiftKey ? step * 5 : step) * (e.key === 'ArrowUp' ? 1 : -1);
    const from = (draft !== null ? parseNumber(draft) : null) ?? (Number.isFinite(value) ? value : 0);
    setDraft(null);
    commit(clamp(from + by));
  }

  return (
    <input
      type="text"
      // iPhone's decimal pad has no minus key, so signed fields need the full one.
      inputMode={min >= 0 ? 'decimal' : 'text'}
      autoComplete="off"
      className="number-input"
      aria-label={label}
      title={title}
      disabled={disabled}
      placeholder={placeholder}
      value={draft ?? shown}
      onFocus={(e) => { start.current = round(value); e.currentTarget.select(); }}
      onChange={(e) => type(e.target.value)}
      onBlur={settle}
      onKeyDown={onKeyDown}
    />
  );
}
