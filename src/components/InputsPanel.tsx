/**
 * The pedalling/braking inputs. Every label names a part of the bike a rider can
 * point at, and every field says where to measure from. A figure the rider
 * hasn't supplied is marked as a guess until they do.
 */

import type { KnownInput, MetricInputs } from '../kinematics/model';
import { guessedInputs } from '../kinematics/model';
import { useStore } from '../state/store';
import Collapsible from './Collapsible';
import NumberField from './NumberField';

export const WHEELS = [
  { id: '29', label: '29" both ends', front: 367, rear: 367 },
  { id: 'mx', label: 'Mullet: 29" front, 27.5" rear', front: 367, rear: 350 },
  { id: '275', label: '27.5" both ends', front: 350, rear: 350 },
] as const;

export function WheelSelect() {
  const m = useStore((s) => s.design.metrics);
  const { setMetricInputs } = useStore.getState();
  const current = WHEELS.find((w) => w.front === m.frontTyreRadius && w.rear === m.rearTyreRadius);
  return (
    <label className="field">
      <span>Wheel size</span>
      <select
        value={current?.id ?? ''}
        onChange={(e) => {
          const w = WHEELS.find((x) => x.id === e.target.value);
          if (w) setMetricInputs({ frontTyreRadius: w.front, rearTyreRadius: w.rear });
        }}
      >
        {!current && <option value="">Custom ({m.frontTyreRadius} / {m.rearTyreRadius} mm radius)</option>}
        {WHEELS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
      </select>
    </label>
  );
}

const FIELDS: { key: KnownInput; label: string; note: string; min: number; max: number; step: number }[] = [
  { key: 'chainringTeeth', label: 'Chainring teeth', note: 'The ring at your cranks.', min: 20, max: 60, step: 1 },
  { key: 'cogTeeth', label: 'Rear sprocket teeth', note: 'The gear you’re pedalling in. Kickback is worst in the big ones.', min: 9, max: 60, step: 1 },
  { key: 'cogHeight', label: 'Centre of mass height (mm)', note: 'Rider and bike together, up from the ground. About hip height, stood on the pedals.', min: 500, max: 1600, step: 5 },
  { key: 'wheelbase', label: 'Wheelbase (mm)', note: 'Front axle to rear axle, from the geometry chart.', min: 800, max: 1600, step: 1 },
];

export function InputField({ name }: { name: KnownInput }) {
  const m = useStore((s) => s.design.metrics);
  const { setMetricInputs } = useStore.getState();
  const f = FIELDS.find((x) => x.key === name)!;
  const guess = !m.known?.includes(name);
  return (
    <label className="field">
      <span>{f.label}{guess && <em className="guess-tag">guess</em>}</span>
      <NumberField
        label={f.label} min={f.min} max={f.max} step={f.step} decimals={name.endsWith('Teeth') ? 0 : 1}
        value={m[name]} onCommit={(v) => setMetricInputs({ [name]: v } as Partial<MetricInputs>)}
      />
      <small className="field-note">{f.note}</small>
      {guess && (
        <button type="button" className="link-btn" onClick={(e) => { e.preventDefault(); setMetricInputs({ [name]: m[name] }); }}>
          That’s right for my bike
        </button>
      )}
    </label>
  );
}

export default function InputsPanel() {
  const m = useStore((s) => s.design.metrics);
  const guesses = guessedInputs(m, 'antiSquat').length;
  return (
    <Collapsible
      className="inputs"
      summary={<>Gearing, weight &amp; wheels{guesses > 0 && <span className="estimate-badge">{guesses} {guesses === 1 ? 'guess' : 'guesses'}</span>}</>}
    >
      <div className="inputs-grid">
        {FIELDS.map((f) => <InputField key={f.key} name={f.key} />)}
        <WheelSelect />
      </div>
      <p className="inputs-note">
        Anti-squat depends on the first four. Anti-rise needs the last two of those, and kickback the first two.
      </p>
    </Collapsible>
  );
}
