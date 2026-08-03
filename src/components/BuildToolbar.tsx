/**
 * The mode switch (Tune ⇄ Build), undo/redo, and — in Build mode — the tool
 * palette. Lives in the stage toolbar so the canvas tools sit right above the
 * canvas.
 *
 * Undo/redo are deliberately OUTSIDE the Build-only block: Tune-mode drags push
 * onto the same history, and a touch user has no ⌘Z, so hiding the buttons in
 * Tune left the app's primary mode with no way back at all on a phone.
 */

import { useStore, type Tool } from '../state/store';

const TOOLS: { id: Tool; label: string; hint: string }[] = [
  { id: 'select', label: 'Select', hint: 'Select / move a pivot' },
  { id: 'add', label: 'Add', hint: 'Tap empty space to add a pivot' },
  { id: 'link', label: 'Link', hint: 'Tap two pivots to connect them' },
  { id: 'delete', label: 'Delete', hint: 'Tap a pivot or link to remove it' },
];

/** Curved undo arrow. Drawn rather than typed: the ↶ glyph is missing from the
 *  UI fonts, so it rendered as an empty box. */
function UndoIcon({ flip = false }: { flip?: boolean }) {
  return (
    <svg
      className="hist-ico"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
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
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const { setMode, setTool, undo, redo } = useStore.getState();

  return (
    <div className="buildbar">
      <div className="mode-toggle" role="tablist" aria-label="Editor mode">
        <button
          role="tab"
          aria-selected={mode === 'tune'}
          className={`mode-btn ${mode === 'tune' ? 'active' : ''}`}
          title="Tune: drag the pivots you already have and watch the numbers"
          onClick={() => setMode('tune')}
        >
          Tune
          <small>move pivots</small>
        </button>
        <button
          role="tab"
          aria-selected={mode === 'build'}
          className={`mode-btn build ${mode === 'build' ? 'active' : ''}`}
          title="Build: add, link and delete pivots. The numbers are hidden while you build."
          onClick={() => setMode('build')}
        >
          Build
          <small>add / remove pivots</small>
        </button>
      </div>

      {/* Always available — Tune-mode edits are undoable too. */}
      <div className="undo-group" role="group" aria-label="History">
        <button className="hist-btn" disabled={!canUndo} onClick={undo} aria-label="Undo" title="Undo (⌘Z)">
          <UndoIcon />
        </button>
        <button className="hist-btn" disabled={!canRedo} onClick={redo} aria-label="Redo" title="Redo (⇧⌘Z)">
          <UndoIcon flip />
        </button>
      </div>

      {mode === 'build' && (
        <>
          <div className="tool-palette" role="toolbar" aria-label="Build tools">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                className={`tool-btn ${tool === t.id ? 'active' : ''}`}
                title={t.hint}
                aria-pressed={tool === t.id}
                onClick={() => setTool(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          {/* Say what Build mode costs, since the whole readout disappears. */}
          <p className="mode-note">Numbers are hidden while you build.</p>
        </>
      )}
    </div>
  );
}
