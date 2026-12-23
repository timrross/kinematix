/**
 * The Build-mode panel: whether the linkage works, the selected pivot's job, and
 * the pivot/bar lists. While a photo is being traced, the guide takes its place.
 *
 * Copy rule: no "DOF", no "constrained". A linkage is floppy, locked solid,
 * jammed, or working, and every diagnosis names the tool that fixes it.
 */

import type { Design } from '../kinematics/model';
import type { Metrics } from '../kinematics/metrics';
import type { Health } from '../kinematics/health';
import { useStore } from '../state/store';
import TextField from './TextField';
import TraceGuidePanel, { PhotoSettings } from './TraceGuidePanel';

export default function TopologyPanel({ health, metrics }: { health: Health; metrics: Metrics | null }) {
  const design = useStore((s) => s.design);
  const selectedId = useStore((s) => s.selectedId);
  const trace = useStore((s) => s.trace);
  const guide = useStore((s) => s.guide);
  const {
    selectPoint, removePivot, togglePointFixed, assignAxle, assignBb, assignShockEnd,
    clearTrace, startCalibration, resumeGuide, renamePoint, removeLinkById,
  } = useStore.getState();
  const selected = design.points.find((p) => p.id === selectedId) ?? null;

  if (guide && trace) return <TraceGuidePanel guide={guide} metrics={metrics} health={health} />;

  return (
    <div className="topology-panel">
      <div className={`dof-badge dof-${health.kind}`}>
        <span className="led" />
        <div>
          <div className="dof-title">{health.title}</div>
          <div className="dof-sub">{health.advice}</div>
        </div>
      </div>

      {trace && (
        <section className="topo-section trace-section">
          <h3>Photo</h3>
          <PhotoSettings />
          <div className="btn-row">
            <button className="btn" onClick={resumeGuide}>{trace.axles ? 'Check against the real bike' : 'Continue tracing'}</button>
            {trace.axles && <button className="btn" onClick={startCalibration}>Set the scale again</button>}
            <button className="btn btn-quiet" onClick={clearTrace}>Remove photo</button>
          </div>
        </section>
      )}

      <section className="topo-section">
        <h3>Selected pivot</h3>
        {!selected ? (
          <p className="muted-note">Pick a pivot on the drawing to give it a job, bolt it to the frame, or delete it.</p>
        ) : (
          <div className="role-controls">
            <div className="role-name">
              <TextField key={selected.id} className="name-input" label="Pivot name" maxLength={40} value={selected.name} onCommit={(v) => renamePoint(selected.id, v)} />
              <span className="muted-note">{selected.fixed ? 'Bolted to the frame' : 'Moves with the suspension'}</span>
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
                label="Shock, frame end"
                current={design.shock.frame === selected.id}
                onClick={() => assignShockEnd('frame', selected.id)}
              />
              <RoleButton
                label="Shock, moving end"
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
                onClick={() => removeLinkById(l.id)}
                aria-label={`Remove the bar between ${nameOf(design, l.a)} and ${nameOf(design, l.b)}`}
              >✕</button>
            </li>
          ))}
        </ul>
      </section>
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
