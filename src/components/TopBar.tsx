/**
 * Header: the app's identity and the document actions — new, load an example,
 * share, save, open. Sharing serialises the whole design into the URL hash so a
 * rider can send a link with no backend involved.
 *
 * The bezel carries the app; the drawing carries the specimen. Anything that
 * describes the bike on screen — how far it travels, whether it moves, which
 * design is loaded and whether it's been edited — belongs to the drawing's title
 * block (see TitleStrip), not up here. That split is why this row stays two
 * items wide at every width instead of wrapping into a second tier.
 *
 * Everything destructive here goes through the store's undoable `setDesign`, so
 * "New" and picking an example cost one ⌘Z to walk back rather than an hour of
 * work — which is why there's no confirm dialog in the way of either.
 */

import { useEffect, useRef } from 'react';
import { PRESETS, newDesign } from '../kinematics/presets';
import { designToHash, designToJson, downloadText } from '../persistence/serialize';
import { parseAnyDesign } from '../persistence/bikinematics';
import { useStore } from '../state/store';
import { usePhotoPicker } from './usePhotoPicker';

/** Successes get out of the way; errors stay until dismissed. */
const TOAST_MS = 2600;

export default function TopBar() {
  const fileRef = useRef<HTMLInputElement>(null);
  const design = useStore((s) => s.design);
  const toast = useStore((s) => s.toast);
  const photo = usePhotoPicker();
  const { setDesign, markSaved, showToast, clearToast } = useStore.getState();

  useEffect(() => {
    if (toast?.kind !== 'ok') return;
    const t = window.setTimeout(clearToast, TOAST_MS);
    return () => window.clearTimeout(t);
  }, [toast, clearToast]);

  function loadPreset(id: string) {
    const p = PRESETS.find((x) => x.id === id);
    if (p) setDesign(p.build(), { origin: { kind: 'preset', label: p.label } });
  }

  async function share() {
    const url = `${location.origin}${location.pathname}${location.search}${designToHash(design)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Share link copied');
    } catch {
      // Only then does the link go in the address bar. Left there, it would
      // reopen this version over any later edits on the next reload; App clears
      // it as soon as the design changes.
      history.replaceState(null, '', url);
      showToast('Copy the link from the address bar', 'error');
    }
  }

  function download() {
    downloadText(`${design.name.replace(/\W+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'design'}.kinematix.json`, designToJson(design));
    markSaved();
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const loaded = parseAnyDesign(await file.text());
      setDesign(loaded, { origin: { kind: 'file', label: loaded.name } });
      showToast(loaded.note?.startsWith('Imported') ? 'Imported trace' : 'Design loaded');
    } catch (err) {
      // The parser's message names internal fields: useful in the console,
      // meaningless to a rider.
      console.error('[Kinematix] could not read design file:', err);
      showToast('That file isn’t a bike Kinematix can open. It needs a Kinematix design or a BiKinematics export.', 'error');
    }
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

      <div className="actions">
        <button onClick={() => setDesign(newDesign(), { origin: { kind: 'new', label: 'My design' } })} className="btn btn-compact" title="Start a fresh single-pivot design (undo brings this one back)" aria-label="Start a new design">
          <span className="btn-ico" aria-hidden>✚</span>
          <span className="btn-txt">New</span>
        </button>
        <label className="field inline preset-field">
          <span className="sr-only">Load an example bike</span>
          {/* A menu of actions, not a mirror of what's loaded — the title block
              on the drawing says which bike this is. Holding it at "" means
              picking the example you already have reloads it clean, which the
              old state-mirroring select made impossible (same value, no
              change event, no way back to the unedited design). */}
          <select
            aria-label="Load an example bike"
            value=""
            onChange={(e) => { if (e.target.value) loadPreset(e.target.value); }}
          >
            <option value="">Load an example…</option>
            {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <button onClick={photo.pick} className="btn btn-compact" title="Trace a bike from a side-on photo. The photo stays in this browser." aria-label="Trace a bike from a photo">
          <svg className="btn-cam" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
            <path d="M3 8h4l2-3h6l2 3h4v11H3z" /><circle cx="12" cy="13" r="3.5" />
          </svg>
          <span className="btn-txt">Trace a photo</span>
        </button>
        {photo.input}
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
          <span className="btn-txt">Open</span>
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onFile} />
      </div>

      {toast && (
        <div
          className={`toast ${toast.kind === 'error' ? 'toast-error' : ''}`}
          role={toast.kind === 'error' ? 'alert' : 'status'}
        >
          <span>{toast.text}</span>
          <button className="toast-dismiss" onClick={clearToast} aria-label="Dismiss message">✕</button>
        </div>
      )}
    </header>
  );
}
