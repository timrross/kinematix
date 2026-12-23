/**
 * The canvas toolbar: mode, undo/redo, Build tools, and what's shown on the
 * drawing. Undo sits outside the Build block because every edit is undoable and
 * a touch user has no ⌘Z.
 */

import { EXPLAINERS } from '../kinematics/metrics';
import { useStore, type Framing, type Tool } from '../state/store';

const TOOLS: { id: Tool; label: string; hint: string }[] = [
  { id: 'select', label: 'Move', hint: 'Select or move a pivot' },
  { id: 'add', label: 'Add', hint: 'Add a pivot' },
  { id: 'link', label: 'Link', hint: 'Join two pivots with a bar' },
  { id: 'delete', label: 'Delete', hint: 'Remove a pivot or bar' },
];

/** Drawn rather than typed: the ↶ glyph is missing from the UI fonts. */
function UndoIcon({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      className="hist-ico" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
      strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden
      style={flip ? { transform: 'scaleX(-1)' } : undefined}
    >
      <polyline points="4 7 4 13 10 13" />
      <path d="M4 13a8 8 0 1 1 2.6 5.9" />
    </svg>
  );
}

export default function BuildToolbar() {
  const mode = useStore((s) => s.mode);
  const tool = useStore((s) => s.tool);
  const guide = useStore((s) => s.guide);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const hasPhoto = useStore((s) => !!s.trace);
  const showPhoto = useStore((s) => s.showPhoto);
  const magnifier = useStore((s) => s.magnifier);
  const showIC = useStore((s) => s.showInstantCentre);
  const framing = useStore((s) => s.framing);
  const {
    setMode, setTool, undo, redo, setShowPhoto, setMagnifier, setShowInstantCentre, zoomBy, frameOn,
  } = useStore.getState();

  const frames: { id: Framing; label: string }[] = [
    { id: 'rear', label: 'Rear end' }, { id: 'bike', label: 'Whole bike' },
    ...(hasPhoto ? [{ id: 'photo' as const, label: 'Whole photo' }] : []),
  ];

  return (
    <div className="stage-toolbar">
      <div className="mode-toggle" role="group" aria-label="Editor mode">
        <button aria-pressed={mode === 'tune'} className={`mode-btn ${mode === 'tune' ? 'active' : ''}`} title="Move the pivots you have and watch the numbers" onClick={() => setMode('tune')}>Tune</button>
        <button aria-pressed={mode === 'build'} className={`mode-btn build ${mode === 'build' ? 'active' : ''}`} title="Add, join and delete pivots, or trace a photo" onClick={() => setMode('build')}>Build</button>
      </div>

      <div className="undo-group" role="group" aria-label="History">
        <button className="hist-btn" disabled={!canUndo} onClick={undo} aria-label="Undo" title="Undo (⌘Z)"><UndoIcon /></button>
        <button className="hist-btn" disabled={!canRedo} onClick={redo} aria-label="Redo" title="Redo (⇧⌘Z)"><UndoIcon flip /></button>
      </div>

      {mode === 'build' && !guide && (
        <div className="tool-palette" role="group" aria-label="Build tools">
          {TOOLS.map((t) => (
            <button key={t.id} className={`tool-btn ${tool === t.id ? 'active' : ''}`} title={t.hint} aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>{t.label}</button>
          ))}
        </div>
      )}

      <div className="view-tools">
        {mode === 'tune' && (
          <label className="check" title={EXPLAINERS.instantCentre}>
            <input type="checkbox" checked={showIC} onChange={(e) => setShowInstantCentre(e.target.checked)} /> Instant centre
          </label>
        )}
        {hasPhoto && (
          <>
            <label className="check"><input type="checkbox" checked={showPhoto} onChange={(e) => setShowPhoto(e.target.checked)} /> Show photo</label>
            {mode === 'build' && <label className="check"><input type="checkbox" checked={magnifier} onChange={(e) => setMagnifier(e.target.checked)} /> Magnifier</label>}
          </>
        )}
        <div className="zoom-controls" role="group" aria-label="View">
          <button className="zoom-btn" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out">−</button>
          {frames.map((f) => (
            <button key={f.id} className={`zoom-btn fit ${framing === f.id ? 'active' : ''}`} onClick={() => frameOn(f.id)} title={`Fit the ${f.label.toLowerCase()} in view`}>{f.label}</button>
          ))}
          <button className="zoom-btn" onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</button>
        </div>
      </div>
    </div>
  );
}
