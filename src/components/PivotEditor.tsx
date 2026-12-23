/** The slower-changing settings: shock stroke, grid, and what a pivot is for. */

import { useStore } from '../state/store';
import { pivotBlurb } from './pivotInfo';
import NumberField from './NumberField';
import TextField from './TextField';

export function StrokeField() {
  const shock = useStore((s) => s.design.shock);
  const { setShockStroke } = useStore.getState();
  const max = Math.max(30, Math.round(shock.eyeToEye * 0.6), shock.stroke);
  return (
    <div className="stroke-field">
      <div className="stroke-head">
        <span id="stroke-label">Shock stroke</span>
        <span className="with-unit">
          <NumberField label="Shock stroke in millimetres" min={5} max={max} step={0.5} value={shock.stroke} onCommit={setShockStroke} />
          <span className="unit">mm</span>
        </span>
      </div>
      <input
        type="range" aria-labelledby="stroke-label" min={20} max={max} step={0.5}
        value={shock.stroke} onChange={(e) => setShockStroke(parseFloat(e.target.value))}
      />
      <p className="field-note">
        How far the shock squashes. It’s the second number on the shock, as in 230 × 62.5.
        This one measures {shock.eyeToEye.toFixed(0)} mm bolt to bolt.
      </p>
    </div>
  );
}

export default function PivotEditor() {
  const design = useStore((s) => s.design);
  const selectedId = useStore((s) => s.selectedId);
  const snap = useStore((s) => s.snap);
  const gridSize = useStore((s) => s.gridSize);
  const { setSnap, setGridSize, renamePoint } = useStore.getState();
  const selected = design.points.find((p) => p.id === selectedId) ?? null;

  return (
    <div className="editor">
      {selected && (
        <div className="editor-block">
          <TextField key={selected.id} className="name-input" label="Pivot name" maxLength={40} value={selected.name} onCommit={(v) => renamePoint(selected.id, v)} />
          <p className="pivot-blurb">{pivotBlurb(design, selected)}</p>
        </div>
      )}
      <StrokeField />
      <div className="editor-row options">
        <label className="check">
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
          Snap drags to a grid
        </label>
        <span className="with-unit">
          <NumberField label="Grid size in millimetres" min={0.5} max={50} step={0.5} value={gridSize} disabled={!snap} onCommit={setGridSize} />
          <span className="unit">mm</span>
        </span>
      </div>
      <p className="field-note keys-note">
        Hold Shift while dragging to move at a fifth of the speed. Arrow keys nudge 1 mm; with Shift 5, with Alt 0.1.
      </p>
    </div>
  );
}
