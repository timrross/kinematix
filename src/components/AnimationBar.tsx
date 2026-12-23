/** Play through the travel, park it anywhere, or jump to sag. */

import { useStore } from '../state/store';
import { DEFAULT_SAG_PERCENT } from '../kinematics/model';
import NumberField from './NumberField';

export default function AnimationBar({ travelMm, totalTravelMm, sagPos }: {
  travelMm: number | null; totalTravelMm: number | null;
  /** Where sag falls on the slider, 0..1. */
  sagPos: number | null;
}) {
  const playing = useStore((s) => s.playing);
  const animPos = useStore((s) => s.animPos);
  const sag = useStore((s) => s.design.metrics.sagPercent ?? DEFAULT_SAG_PERCENT);
  const { setPlaying, setAnimPos, setMetricInputs } = useStore.getState();
  const goTo = (t: number) => { setPlaying(false); setAnimPos(t); };

  return (
    <div className="anim-bar">
      <button className="play-btn" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Play travel animation'}>
        {playing ? '❚❚' : '▶'}
      </button>
      <div className="scrub-wrap">
        <input
          className="scrub" type="range" min={0} max={1} step={0.001} value={animPos}
          onChange={(e) => goTo(parseFloat(e.target.value))}
          aria-label="Suspension travel position"
          aria-valuetext={travelMm === null ? undefined : `${travelMm.toFixed(0)} millimetres`}
        />
        {/* The thumb's centre runs from 8px to (width - 8px). */}
        {sagPos !== null && <span className="sag-tick" style={{ left: `calc(8px + ${sagPos} * (100% - 16px))` }} aria-hidden />}
      </div>
      <div className="travel-readout">
        {travelMm !== null && totalTravelMm !== null ? <><strong>{travelMm.toFixed(0)}</strong> / {totalTravelMm.toFixed(0)} mm</> : '—'}
      </div>
      <div className="sag-set">
        <button className="btn" onClick={() => { if (sagPos !== null) goTo(sagPos); }} disabled={sagPos === null} title="Settle the bike to sag">Sag</button>
        <NumberField label="Sag as a percentage of travel" min={5} max={60} step={1} decimals={0} value={sag} onCommit={(v) => setMetricInputs({ sagPercent: v })} />
        <span className="unit">%</span>
      </div>
    </div>
  );
}
