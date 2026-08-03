/**
 * First-run coach mark. The whole product is one gesture — drag a pivot — and
 * nothing in the drawing advertises it, so we say it once, over the stage, and
 * never again. It retires itself the moment the user actually drags something:
 * a hint that outlives the lesson is just clutter.
 */

import { useEffect, useState } from 'react';

const SEEN_KEY = 'kinematix.hint.dragged.v1';

export function useFirstRunHint() {
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; }
  });
  function retire() {
    setDismissed(true);
    try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode — fine */ }
  }
  return { showHint: !dismissed, retire };
}

export default function FirstRunHint({ onDismiss }: { onDismiss: () => void }) {
  // Let it settle in after the first paint so it reads as an invitation rather
  // than part of the loading state.
  const [in_, setIn] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setIn(true), 400);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div className={`hint ${in_ ? 'hint-in' : ''}`} role="note">
      <span className="hint-dot" aria-hidden />
      <p className="hint-text">
        <strong>Drag any dot</strong> to reshape the suspension — the curves on the
        right redraw as you move.
      </p>
      <button className="hint-close" onClick={onDismiss} aria-label="Dismiss hint">
        Got it
      </button>
    </div>
  );
}
