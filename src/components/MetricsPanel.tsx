/**
 * The featured curve with its plain-English explainer. All prose comes from
 * EXPLAINERS so the vocabulary stays in one place.
 */

import { EXPLAINERS, type Metrics } from '../kinematics/metrics';
import { guessedInputs, type Design } from '../kinematics/model';
import { useStore } from '../state/store';
import type { Health } from '../kinematics/health';
import Plot from './Plot';
import { METRICS, metaFor } from './metricMeta';

const GUESS: Record<string, string> = {
  chainringTeeth: 'chainring', cogTeeth: 'sprocket', cogHeight: 'rider weight height', wheelbase: 'wheelbase',
};

interface Props {
  metrics: Metrics | null;
  before: Metrics | null;
  health: Health;
  design: Design;
  highlightIndex: number;
  changed: boolean;
}

export default function MetricsPanel({ metrics, before, health, design, highlightIndex, changed }: Props) {
  const activeMetric = useStore((s) => s.activeMetric);
  const dragging = useStore((s) => s.dragging);
  const compareOn = useStore((s) => s.compareOn);
  const { setActiveMetric, setCompareOn, compareFromHere } = useStore.getState();
  const meta = metaFor(activeMetric);
  const guessed = guessedInputs(design.metrics, activeMetric);
  const data = metrics ? meta.build(metrics) : [];
  const live = data[Math.min(highlightIndex, data.length - 1)]?.y ?? null;

  return (
    <div className="metrics-panel">
      {/* On a phone the drawing only has room for the headline. */}
      {metrics && health.kind !== 'ok' && <p className="notice stacked-only"><b>{health.title}.</b> {health.advice}</p>}
      <div className="metric-tabs" role="group" aria-label="Curve to show">
        {METRICS.map((m) => (
          <button
            key={m.key}
            aria-pressed={m.key === activeMetric}
            className={`metric-tab ${m.key === activeMetric ? 'active' : ''}`}
            style={{ ['--tab-color' as string]: m.color }}
            onClick={() => setActiveMetric(m.key)}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="featured">
        <div className="featured-head">
          <h2>{meta.label} <small>{meta.unit}</small></h2>
          {live !== null && <span className="plot-readout" style={{ color: meta.color }}>{meta.format(live)}</span>}
        </div>
        {metrics ? (
          <Plot
            key={activeMetric}
            data={data}
            before={before ? meta.build(before) : null}
            xLabel={meta.xLabel}
            yLabel={meta.yLabel}
            highlightIndex={Math.min(highlightIndex, data.length - 1)}
            sagIndex={metrics.sagIndex}
            referenceY={meta.referenceY}
            referenceLabel={meta.referenceLabel}
            equalAspect={meta.equalAspect}
            flipX={meta.flipX}
            minSpan={meta.minSpan}
            format={meta.format}
            color={meta.color}
            frozen={dragging}
          />
        ) : (
          <p className="empty"><strong>{health.title}.</strong> {health.advice}</p>
        )}
        {changed && (
          <div className="compare-row">
            <label className="check">
              <input type="checkbox" checked={compareOn} onChange={(e) => setCompareOn(e.target.checked)} />
              <span className="before-key" aria-hidden /> Show before
            </label>
            <button className="btn btn-quiet" onClick={compareFromHere} title="Make the bike as it is now the one to compare against">
              Compare from here
            </button>
          </div>
        )}
        {guessed.length > 0 && (
          <p className="guess-note" title={EXPLAINERS.estimate}>
            <span className="estimate-badge">estimate</span> Uses a stock {guessed.map((k) => GUESS[k]).join(', ')}. Set yours below.
          </p>
        )}
        <p className="explainer">{meta.explainer}</p>
      </div>

      {design.note && <p className="provenance">{design.note}</p>}
    </div>
  );
}
