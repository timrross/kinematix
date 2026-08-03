/**
 * A disclosure section. Uses <details>/<summary> for the native semantics, but
 * drives `open` from React state so keyboard activation is deterministic —
 * styling a <summary> as flex breaks its built-in activation in some engines,
 * and the panels here need it to be flex.
 *
 * The affordance is deliberately doubled: a +/− marker *and* a Show/Hide word,
 * so the control does not depend on reading a single glyph.
 */

import { useId, useState, type ReactNode } from 'react';

interface Props {
  /** Extra class on the <details> element, for per-panel styling. */
  className?: string;
  /** The summary line's content. */
  summary: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

export default function Collapsible({ className = '', summary, defaultOpen = false, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();

  const toggle = () => setOpen((o) => !o);

  return (
    <details className={`collapsible ${className}`.trim()} open={open}>
      <summary
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={(e) => { e.preventDefault(); toggle(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
        }}
      >
        <span className="collapsible-mark" aria-hidden="true">{open ? '−' : '+'}</span>
        <span className="collapsible-title">{summary}</span>
        <span className="collapsible-action" aria-hidden="true">{open ? 'Hide' : 'Show'}</span>
      </summary>
      <div className="collapsible-body" id={bodyId}>{children}</div>
    </details>
  );
}
