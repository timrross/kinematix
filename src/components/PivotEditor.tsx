/**
 * Numeric pivot editor for riders who want precision over dragging: pick a
 * pivot, read what it actually does, type exact coordinates, keep everything on
 * round numbers, and set the shock stroke.
 *
 * Preset pivot names are frame-designer vocabulary ("Horst pivot", "Rocker
 * arm"), and that data lives elsewhere — so the editor explains the selected
 * pivot in one line of rider language instead.
 */

import { useId } from 'react';
import type { Design, Point } from '../kinematics/model';

interface Props {
  design: Design;
  selectedId: string | null;
  snap: boolean;
  gridSize: number;
  onMovePoint: (id: string, x: number, y: number) => void;
  onSelect: (id: string | null) => void;
  onSnap: (on: boolean) => void;
  onGridSize: (mm: number) => void;
  onShockStroke: (mm: number) => void;
}

/**
 * One line on what the selected pivot is and what moving it changes. Keyed off
 * the roles the design actually assigns (axle / bottom bracket / shock ends),
 * so it stays right for hand-built and traced designs, not just the presets.
 */
function pivotBlurb(d: Design, p: Point): string {
  if (p.id === d.axleId) return 'The rear axle. Its path through the travel is what the bike feels like over bumps.';
  if (p.id === d.bbId) return 'Where the cranks turn. The chain pulls from here, so this height drives anti-squat.';
  if (p.id === d.shock.frame) return "The shock's frame end. Move it to change the leverage curve — how progressive the bike feels.";
  if (p.id === d.shock.link) return "The shock's moving end. Tiny moves here swing the leverage curve a long way.";
  if (/main pivot/i.test(p.name)) return 'The swingarm hinge on the frame. Raising it adds anti-squat and pedal kickback.';
  if (/rocker/i.test(p.name)) return 'Part of the rocker. It sets how fast the shock compresses as the wheel rises.';
  if (p.fixed) return 'Bolted to the front triangle. Moving it re-aims the whole axle path.';
  return 'Rides on the linkage. Moving it reshapes the axle path and the leverage curve.';
}

export default function PivotEditor({
  design,
  selectedId,
  snap,
  gridSize,
  onMovePoint,
  onSelect,
  onSnap,
  onGridSize,
  onShockStroke,
}: Props) {
  const selected = design.points.find((p) => p.id === selectedId) ?? null;
  const snapId = useId();

  return (
    <div className="editor">
      <div className="editor-row">
        <label className="field">
          <span>Pivot</span>
          <select
            value={selectedId ?? ''}
            onChange={(e) => onSelect(e.target.value || null)}
          >
            <option value="">Pick a pivot to move…</option>
            {design.points.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}{p.fixed ? ' (frame)' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>

      {selected && (
        <>
          <p className="pivot-blurb">{pivotBlurb(design, selected)}</p>
          <div className="editor-row coords">
            <label className="field">
              <span>x (mm)</span>
              <input
                type="number"
                value={Math.round(selected.x * 10) / 10}
                step={snap ? gridSize : 1}
                onChange={(e) => onMovePoint(selected.id, parseFloat(e.target.value) || 0, selected.y)}
              />
            </label>
            <label className="field">
              <span>y (mm)</span>
              <input
                type="number"
                value={Math.round(selected.y * 10) / 10}
                step={snap ? gridSize : 1}
                onChange={(e) => onMovePoint(selected.id, selected.x, parseFloat(e.target.value) || 0)}
              />
            </label>
          </div>
          <p className="field-note origin-note">
            Zero is the bottom bracket at ground level: x counts back toward the rear wheel, y counts up.
          </p>
        </>
      )}

      <div className="editor-row options">
        <label className="check" htmlFor={snapId}>
          <input id={snapId} type="checkbox" checked={snap} onChange={(e) => onSnap(e.target.checked)} />
          Snap to grid
        </label>
        <label className="field inline">
          <span>step</span>
          <input
            type="number"
            min={1}
            value={gridSize}
            disabled={!snap}
            style={{ width: 56 }}
            onChange={(e) => onGridSize(parseFloat(e.target.value) || 1)}
          />
          <span className="unit">mm</span>
        </label>
        <p className="field-note options-note">
          Rounds every drag and typed value to the step, so pivots land on tidy numbers.
        </p>
      </div>

      <div className="editor-row stroke-row">
        <div className="field">
          <span className="stroke-head">
            Shock stroke <b className="stroke-val">{design.shock.stroke.toFixed(0)} mm</b>
          </span>
          <input
            type="range"
            aria-label="Shock stroke in millimetres"
            min={20}
            max={Math.round(design.shock.eyeToEye * 0.6)}
            step={1}
            value={design.shock.stroke}
            onChange={(e) => onShockStroke(parseFloat(e.target.value))}
          />
        </div>
        <p className="field-note">
          How far the shock squashes. It measures {design.shock.eyeToEye.toFixed(0)} mm bolt-to-bolt
          fully extended (a shock's "eye-to-eye" length).
        </p>
      </div>
    </div>
  );
}
