/**
 * The Build-mode panel: a plain-language health check on the linkage, role
 * assignment for the selected pivot, the pivot/link lists, and photo tracing.
 * Replaces the metrics + pivot-editor panels while building.
 *
 * Copy rule: no "DOF", no "constrained". A linkage is floppy, locked solid,
 * jammed, or working — and every diagnosis names the tool that fixes it.
 * Ordering rule: status, then the selected pivot, then the lists. Photo tracing
 * is a once-per-design setup step, so it sits last and starts closed.
 */

import { useRef } from 'react';
import type { Design } from '../kinematics/model';
import type { SweepResult } from '../kinematics/sweep';
import { computeMobility } from '../kinematics/topology';
import { useStore, type Tool } from '../state/store';
import Collapsible from './Collapsible';

interface Props {
  design: Design;
  sweep: SweepResult;
}

/** The active tool's instruction, shown as text — `title` tooltips never appear on touch. */
const TOOL_HINT: Record<Tool, string> = {
  select: 'Select — drag a pivot to move it.',
  add: 'Add — tap empty space to drop in a new pivot.',
  link: 'Link — tap two pivots to join them with a bar.',
  delete: 'Delete — tap a pivot or a bar to remove it.',
};

export default function TopologyPanel({ design, sweep }: Props) {
  const selectedId = useStore((s) => s.selectedId);
  const notice = useStore((s) => s.notice);
  const trace = useStore((s) => s.trace);
  const calibrating = useStore((s) => s.calibrating);
  const calibrationFirst = useStore((s) => s.calibrationFirst);
  const tool = useStore((s) => s.tool);
  const linkAnchor = useStore((s) => s.linkAnchor);
  const {
    selectPoint, removePivot, togglePointFixed, assignAxle, assignBb, assignShockEnd,
    loadTraceImage, setTraceOpacity, clearTrace, startCalibration, cancelCalibration,
  } = useStore.getState();

  const fileRef = useRef<HTMLInputElement>(null);

  const selected = design.points.find((p) => p.id === selectedId) ?? null;
  const status = healthStatus(design, sweep);
  const toolHint = tool === 'link' && linkAnchor
    ? 'Link — now tap the second pivot.'
    : TOOL_HINT[tool];

  function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => loadTraceImage(String(reader.result), img.naturalWidth, img.naturalHeight);
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  return (
    <div className="topology-panel">
      <div className={`dof-badge dof-${status.kind}`}>
        <span className="led" />
        <div>
          <div className="dof-title">{status.title}</div>
          <div className="dof-sub">{status.sub}</div>
        </div>
      </div>

      {notice && <p className="notice">{notice}</p>}

      <p className="tool-hint" aria-live="polite">{toolHint}</p>

      <section className="topo-section">
        <h3>Selected pivot</h3>
        {!selected ? (
          <p className="muted-note">Tap a pivot on the drawing to give it a job, bolt it to the frame, or delete it.</p>
        ) : (
          <div className="role-controls">
            <div className="role-name">
              {selected.name}
              <span className="muted-note"> — {selected.fixed ? 'bolted to the frame' : 'moves with the suspension'}</span>
            </div>
            <div className="role-grid">
              <button className="btn" onClick={() => togglePointFixed(selected.id)}>
                {selected.fixed ? 'Let it move' : 'Bolt to the frame'}
              </button>
              <RoleButton
                label="Rear axle"
                current={design.axleId === selected.id}
                onClick={() => assignAxle(selected.id)}
              />
              <RoleButton
                label="Bottom bracket"
                current={design.bbId === selected.id}
                onClick={() => assignBb(selected.id)}
              />
              <RoleButton
                label="Shock — frame end"
                current={design.shock.frame === selected.id}
                onClick={() => assignShockEnd('frame', selected.id)}
              />
              <RoleButton
                label="Shock — moving end"
                current={design.shock.link === selected.id}
                onClick={() => assignShockEnd('link', selected.id)}
              />
              <button className="btn btn-danger" onClick={() => removePivot(selected.id)}>Delete this pivot</button>
            </div>
          </div>
        )}
      </section>

      <section className="topo-section">
        <h3>Pivots <span className="count">{design.points.length}</span></h3>
        <ul className="topo-list">
          {design.points.map((p) => (
            <li key={p.id} className={p.id === selectedId ? 'sel' : ''}>
              <button className="list-name" onClick={() => selectPoint(p.id)}>
                <span className={`dot ${p.fixed ? 'fixed' : 'free'}`} />{p.name}
              </button>
              <span className="list-roles">
                {roleTags(design, p.id).map((r) => <span key={r} className="role-tag">{r}</span>)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="topo-section">
        <h3>Bars between pivots <span className="count">{design.links.length}</span></h3>
        <ul className="topo-list">
          {design.links.map((l) => (
            <li key={l.id}>
              <span className="list-name">{nameOf(design, l.a)} ↔ {nameOf(design, l.b)}</span>
              <button
                className="list-del"
                onClick={() => useStore.getState().removeLinkById(l.id)}
                aria-label={`Remove the bar between ${nameOf(design, l.a)} and ${nameOf(design, l.b)}`}
              >✕</button>
            </li>
          ))}
        </ul>
      </section>

      <Collapsible className="topo-section trace-details" summary="Trace from a photo">
        <p className="muted-note">Photos have perspective error — the result is an estimate. Use a side-on drive-side shot with the rear wheel on the left.</p>
        {!trace ? (
          <button className="btn" onClick={() => fileRef.current?.click()}>Load bike photo…</button>
        ) : (
          <div className="trace-controls">
            {calibrating ? (
              <div className="calib-active calib-step">
                <strong>Set the photo's scale ({calibrationFirst ? '2 of 2' : '1 of 2'})</strong>
                <span>{calibrationFirst
                  ? 'Now click where the front tyre touches the ground.'
                  : 'Click the centre of the front axle on the photo.'}</span>
                <button className="btn" onClick={cancelCalibration}>Cancel</button>
              </div>
            ) : (
              <button className="btn" onClick={startCalibration}>Set the scale again (front wheel)</button>
            )}
            <label className="field">
              <span>Photo opacity</span>
              <input type="range" min={0.1} max={1} step={0.05} value={trace.opacity} onChange={(e) => setTraceOpacity(parseFloat(e.target.value))} />
            </label>
            <button className="btn" onClick={clearTrace}>Remove photo</button>
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPhoto} />
      </Collapsible>
    </div>
  );
}

/**
 * A "give this pivot a job" button. The pivot's *current* job used to render as
 * a plain disabled button — indistinguishable from an unavailable one — so the
 * current role gets its own state: ticked, accented, and announced as pressed.
 */
function RoleButton({ label, current, onClick }: { label: string; current: boolean; onClick: () => void }) {
  return (
    <button
      className={`btn role-btn ${current ? 'is-current' : ''}`}
      onClick={onClick}
      disabled={current}
      aria-pressed={current}
    >
      <span className="role-tick" aria-hidden="true">{current ? '✓' : ''}</span>
      {label}
      {current && <span className="sr-only"> — current role</span>}
    </button>
  );
}

function nameOf(d: Design, id: string): string {
  return d.points.find((p) => p.id === id)?.name ?? id;
}

function roleTags(d: Design, id: string): string[] {
  const roles: string[] = [];
  if (id === d.axleId) roles.push('rear axle');
  if (id === d.bbId) roles.push('bottom bracket');
  if (id === d.shock.frame) roles.push('shock, frame end');
  if (id === d.shock.link) roles.push('shock, moving end');
  return roles;
}

/**
 * The linkage health check. `computeMobility` is a cheap integer: above zero the
 * shape is floppy, below zero it is bolted solid, and zero means one clean
 * movement — which the sweep then confirms actually runs through the travel.
 */
function healthStatus(design: Design, sweep: SweepResult): { kind: 'ok' | 'warn' | 'bad'; title: string; sub: string } {
  const m = computeMobility(design);
  if (m > 0) {
    const bars = m === 1 ? 'one more bar' : `${m} more bars`;
    return {
      kind: 'warn',
      title: 'Too floppy to move properly',
      sub: `Nothing holds this shape yet. Use the Link tool to add ${bars} between pivots.`,
    };
  }
  if (m < 0) {
    const bars = m === -1 ? 'one bar' : `${-m} bars`;
    return {
      kind: 'bad',
      title: 'Locked solid — it can’t move',
      sub: `There ${m === -1 ? 'is' : 'are'} ${bars} too many. Use the Delete tool on a bar, or let a frame-bolted pivot move.`,
    };
  }
  // mobility 0
  if (sweep.structurallyValid && sweep.validTo >= 1) {
    if (sweep.fullyConverged) {
      return { kind: 'ok', title: 'Working — moves the way a bike does', sub: 'Switch to Tune to see what it rides like.' };
    }
    const pct = Math.round((sweep.validTo / Math.max(1, sweep.frames.length - 1)) * 100);
    return {
      kind: 'warn',
      title: 'Jams part-way through the travel',
      sub: `Only the first ${pct}% works. Drag the pivots that bind further apart.`,
    };
  }
  return {
    kind: 'warn',
    title: 'Jams straight away',
    sub: 'The bars can’t reach where they need to go. Nudge the pivots apart.',
  };
}
