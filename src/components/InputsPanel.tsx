/**
 * The pedalling/braking inputs: the gear you're in, wheel size, how high the
 * rider's weight sits and how long the bike is. Sensible defaults, with a gentle
 * reminder that anti-squat and anti-rise rely on those estimates until you touch
 * them.
 *
 * Copy rule for this panel: every label names a part of the bike a rider can
 * point at, and every field says where to measure from. "Rear sprocket teeth"
 * and "centre of mass height" used to read as "Cog teeth" / "CoG height" — two
 * unrelated quantities, two fields apart, spelled almost identically.
 */

import type { Design, MetricInputs } from '../kinematics/model';
import { EXPLAINERS } from '../kinematics/metrics';
import Collapsible from './Collapsible';

interface Props {
  design: Design;
  onChange: (patch: Partial<MetricInputs>) => void;
}

const WHEELS = [
  { id: '275', label: '27.5" both ends', r: 350 },
  { id: '29', label: '29" both ends', r: 367 },
  { id: 'mx', label: 'Mullet — 29" front, 27.5" rear', rFront: 367, rRear: 350 },
] as const;

export default function InputsPanel({ design, onChange }: Props) {
  const m = design.metrics;

  function setWheel(id: string) {
    const w = WHEELS.find((x) => x.id === id)!;
    if ('r' in w) onChange({ frontTyreRadius: w.r, rearTyreRadius: w.r });
    else onChange({ frontTyreRadius: w.rFront, rearTyreRadius: w.rRear });
  }

  const wheelId =
    m.frontTyreRadius === m.rearTyreRadius
      ? m.frontTyreRadius >= 360 ? '29' : '275'
      : 'mx';

  return (
    <Collapsible
      className="inputs"
      summary={
        <>
          Pedalling &amp; braking inputs
          {!m.touched && <span className="estimate-badge" title={EXPLAINERS.estimate}>estimates</span>}
        </>
      }
    >
      <div className="inputs-grid">
        <NumField
          label="Chainring teeth"
          note="The ring at your cranks."
          value={m.chainringTeeth} min={26} max={40}
          onChange={(v) => onChange({ chainringTeeth: v })}
        />
        <NumField
          label="Rear sprocket teeth"
          note="The gear you're pedalling in."
          value={m.cogTeeth} min={9} max={52}
          onChange={(v) => onChange({ cogTeeth: v })}
        />

        <label className="field">
          <span>Wheel size</span>
          <select value={wheelId} onChange={(e) => setWheel(e.target.value)}>
            {WHEELS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
          <small className="field-note">Sets both tyre radii.</small>
        </label>

        <NumField
          label="Centre of mass height (mm)"
          note="Rider + bike, measured up from the ground — about hip height stood on the pedals."
          value={m.cogHeight} min={800} max={1300} step={5}
          onChange={(v) => onChange({ cogHeight: v })}
        />
        <NumField
          label="Wheelbase (mm)"
          note="Front axle to rear axle."
          value={m.wheelbase} min={1050} max={1350} step={5}
          onChange={(v) => onChange({ wheelbase: v })}
        />
      </div>
      <p className="inputs-note">
        Anti-squat (how much pedalling props the bike up) and anti-rise (how much braking does)
        both depend on these four numbers. The defaults are a typical trail bike — swap in your own.
      </p>
    </Collapsible>
  );
}

function NumField({ label, note, value, min, max, step = 1, onChange }: {
  label: string; note?: string; value: number; min?: number; max?: number; step?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      />
      {note && <small className="field-note">{note}</small>}
    </label>
  );
}
