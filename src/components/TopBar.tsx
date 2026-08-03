/**
 * Header: title, live readout, session status, the example picker and the
 * save / load / share actions. Sharing serialises the whole design into the URL
 * hash so a rider can send a link with no backend involved.
 *
 * Everything destructive here goes through the store's undoable `setDesign`, so
 * "New" and picking an example cost one ⌘Z to walk back rather than an hour of
 * work — which is why there's no confirm dialog in the way of either.
 */

import { useEffect, useRef, useState } from 'react';
import type { Design } from '../kinematics/model';
import { PRESETS, newDesign } from '../kinematics/presets';
import { designToHash, designToJson } from '../persistence/serialize';
import { parseAnyDesign } from '../persistence/bikinematics';
import { useStore } from '../state/store';

interface Props {
  design: Design;
  onLoad: (d: Design) => void;
  travelMm: number | null;
  status: 'ok' | 'warn' | 'bad';
  statusLabel: string;
}

type Toast = { text: string; kind: 'ok' | 'error' };

/** Successes get out of the way; errors never auto-dismiss (see `flash`). */
const TOAST_MS = 2600;

/** Plain-language explanation of the solver LED — no jargon, no "solver". */
const STATUS_HINT: Record<Props['status'], string> = {
  ok: 'The linkage moves cleanly through its whole travel.',
  warn: 'The linkage jams part-way down, so the numbers stop short of full travel. Try moving a pivot.',
  bad: 'These pivots can’t move as a linkage at all. Check the links and the shock mounts.',
};

/** One line naming what's on screen and where it came from. */
function originText(kind: string, label: string): string {
  switch (kind) {
    case 'restored': return `Picked up where you left off — ${label}`;
    case 'share': return `From a share link — ${label}`;
    case 'preset': return `Example — ${label}`;
    case 'file': return `From a file — ${label}`;
    case 'new': return `Fresh design — ${label}`;
    default: return `Example — ${label}`;
  }
}

export default function TopBar({ design, onLoad, travelMm, status, statusLabel }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<number | null>(null);

  const origin = useStore((s) => s.origin);
  const dirty = useStore((s) => s.dirty);
  const { noteOrigin, markSaved } = useStore.getState();

  const clearTimer = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };
  // One timer, always cleared: rapid flashes can't race and unmounting can't
  // leave a setState pointed at a dead component.
  useEffect(() => clearTimer, []);

  function flash(text: string, kind: 'ok' | 'error' = 'ok') {
    clearTimer();
    setToast({ text, kind });
    // An error that vanishes before it's been read is worse than no error.
    if (kind === 'ok') {
      timer.current = window.setTimeout(() => { timer.current = null; setToast(null); }, TOAST_MS);
    }
  }

  function dismissToast() {
    clearTimer();
    setToast(null);
  }

  function loadPreset(id: string) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    onLoad(p.build());
    noteOrigin({ kind: 'preset', label: p.label, presetId: p.id });
  }

  function startNew() {
    onLoad(newDesign());
    noteOrigin({ kind: 'new', label: 'My design' });
  }

  async function share() {
    const hash = designToHash(design);
    history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
    try {
      await navigator.clipboard.writeText(location.href);
      flash('Share link copied');
    } catch {
      flash('Link is in the address bar');
    }
  }

  function download() {
    const blob = new Blob([designToJson(design)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${design.name.replace(/\s+/g, '-').toLowerCase() || 'design'}.kinematix.json`;
    a.click();
    URL.revokeObjectURL(url);
    markSaved();
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const loaded = parseAnyDesign(String(reader.result));
        onLoad(loaded);
        noteOrigin({ kind: 'file', label: loaded.name });
        flash(loaded.note?.startsWith('Imported') ? 'Imported trace' : 'Design loaded');
      } catch (err) {
        // The parser's message names internal fields ("no bottom_bracket
        // point") — useful in the console, meaningless to a rider.
        console.error('[Kinematix] could not read design file:', err);
        flash('That file isn’t a bike Kinematix can open. It needs a Kinematix design or a BiKinematics export.', 'error');
      }
    };
    reader.onerror = () => {
      console.error('[Kinematix] file read failed:', reader.error);
      flash('That file couldn’t be read. Try picking it again.', 'error');
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <header className="topbar">
      <div className="brand">
        <svg className="logo-mark" viewBox="0 0 32 32" aria-hidden role="img">
          {/* a four-bar: two ground pivots, two links, a coupler */}
          <line x1="6" y1="24" x2="20" y2="9" stroke="var(--oil)" strokeWidth="2" strokeLinecap="round" />
          <line x1="26" y1="22" x2="20" y2="9" stroke="var(--link)" strokeWidth="2" strokeLinecap="round" />
          <line x1="6" y1="24" x2="26" y2="22" stroke="var(--frame)" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1 3" />
          <circle cx="6" cy="24" r="2.6" fill="var(--pivot-fixed)" />
          <circle cx="26" cy="22" r="2.6" fill="var(--pivot-fixed)" />
          <circle cx="20" cy="9" r="2.8" fill="var(--pivot-free)" />
        </svg>
        <div>
          <h1>Kinematix</h1>
          <p className="tagline">Drag a pivot. Watch the suspension think.</p>
        </div>
      </div>

      {/* Honest, quiet answer to "what am I looking at, and is it saved?" */}
      <p className="session-chip" role="status">
        <span className={`session-dot ${dirty ? 'edited' : ''}`} aria-hidden />
        <span className="session-text">{originText(origin.kind, origin.label)}</span>
        {dirty && origin.presetId ? (
          // A one-click way back to the clean example. Undoable, so no confirm.
          <button
            className="session-reset"
            onClick={() => loadPreset(origin.presetId!)}
            title="Reload this example from scratch (⌘Z brings your edits back)"
          >
            edited · reload clean
          </button>
        ) : (
          <span className="session-state">
            {dirty
              ? 'edited'
              : origin.kind === 'share'
                // A share link doesn't touch the rider's own saved session
                // until they actually change something.
                ? 'not saved here yet'
                : 'saved in this browser'}
          </span>
        )}
      </p>

      <div className="status-cluster">
        <div className="readout">
          <span className="readout-label">Travel</span>
          <span className="readout-val">{travelMm === null ? '—' : `${travelMm.toFixed(1)} mm`}</span>
        </div>
        <span className="status-led" title={STATUS_HINT[status]} aria-label={`${statusLabel}. ${STATUS_HINT[status]}`}>
          <span className={`led ${status}`} aria-hidden />
          {statusLabel}
        </span>
      </div>

      <div className="actions">
        <button onClick={startNew} className="btn btn-compact" title="Start a fresh single-pivot design (⌘Z brings this one back)" aria-label="Start a new design">
          <span className="btn-ico" aria-hidden>✚</span>
          <span className="btn-txt">New</span>
        </button>
        <label className="field inline preset-field">
          <span className="sr-only">Loaded bike</span>
          <select
            aria-label="Load an example bike"
            value={origin.presetId ?? ''}
            onChange={(e) => { if (e.target.value) loadPreset(e.target.value); }}
          >
            {/* When the design isn't one of the examples, name what IS loaded
                rather than lying with a placeholder. */}
            <option value="">{origin.presetId ? 'Load an example bike…' : `${origin.label} — load an example…`}</option>
            {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <button onClick={share} className="btn btn-primary btn-compact" title="Copy a link that carries this whole design" aria-label="Copy a share link">
          <span className="btn-ico" aria-hidden>↗</span>
          <span className="btn-txt">Share link</span>
        </button>
        <button onClick={download} className="btn btn-compact" title="Download this design as a file" aria-label="Save design to a file">
          <span className="btn-ico" aria-hidden>↓</span>
          <span className="btn-txt">Save</span>
        </button>
        <button onClick={() => fileRef.current?.click()} className="btn btn-compact" title="Open a Kinematix or BiKinematics file" aria-label="Load a design from a file">
          <span className="btn-ico" aria-hidden>↑</span>
          <span className="btn-txt">Load</span>
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onFile} />
      </div>

      {toast && (
        <div
          className={`toast ${toast.kind === 'error' ? 'toast-error' : ''}`}
          role={toast.kind === 'error' ? 'alert' : 'status'}
        >
          <span>{toast.text}</span>
          <button className="toast-dismiss" onClick={dismissToast} aria-label="Dismiss message">✕</button>
        </div>
      )}
    </header>
  );
}
