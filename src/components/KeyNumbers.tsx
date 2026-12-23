/**
 * The five numbers that sum up the bike, always on screen in both modes. When
 * the design has moved on from the one it's compared with, each shows where it
 * started.
 */

import { EXPLAINERS, type Metrics } from '../kinematics/metrics';
import type { MetricKey } from '../state/store';

interface Row { key: MetricKey | null; label: string; hint: string; read: (m: Metrics) => string }

/** A falling leverage ratio is progressive. */
const last = <T,>(a: T[]) => a[a.length - 1];
/** The most the pedals are pulled back, wherever in the travel that happens. */
export const peakKickback = (m: Metrics) => Math.max(...m.kickback.map((k) => k.degrees));

const ROWS: Row[] = [
  { key: null, label: 'Travel', hint: 'How far the rear wheel rises from topped out to bottomed out.', read: (m) => `${m.totalTravel.toFixed(0)} mm` },
  { key: 'leverage', label: 'Leverage', hint: EXPLAINERS.leverage, read: (m) => `${m.leverage[0].lr.toFixed(1)}–${last(m.leverage).lr.toFixed(1)}` },
  { key: null, label: 'Progression', hint: EXPLAINERS.progressivity, read: (m) => `${m.progressivity.toFixed(0)}%` },
  { key: 'antiSquat', label: 'Anti-squat', hint: `At sag. ${EXPLAINERS.sag}`, read: (m) => (m.antiSquatAtSag === null ? '—' : `${m.antiSquatAtSag.toFixed(0)}%`) },
  { key: 'kickback', label: 'Kickback', hint: EXPLAINERS.kickback, read: (m) => `${peakKickback(m).toFixed(0)}°` },
];

export default function KeyNumbers({ metrics, before, onPick }: {
  metrics: Metrics | null; before: Metrics | null; onPick?: (k: MetricKey) => void;
}) {
  return (
    <dl className="key-numbers">
      {ROWS.map((r) => {
        const now = metrics ? r.read(metrics) : '—';
        const was = before && metrics ? r.read(before) : null;
        const body = (
          <>
            <dt>{r.label}</dt>
            <dd className={was && was !== now ? 'changed' : ''}>
              {now}
              {was && was !== now && <span className="was"><span className="sr-only">, was </span>{was}</span>}
            </dd>
          </>
        );
        return r.key && onPick
          ? <div key={r.label} className="kn pick" title={r.hint} onClick={() => onPick(r.key!)}>{body}</div>
          : <div key={r.label} className="kn" title={r.hint}>{body}</div>;
      })}
    </dl>
  );
}
