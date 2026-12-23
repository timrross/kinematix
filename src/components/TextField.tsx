/** An inline-editable name. Commits on Enter or leaving; Escape reverts. */

import { useState } from 'react';

export default function TextField({ value, onCommit, label, className = '', maxLength = 80 }: {
  value: string; onCommit: (v: string) => void; label: string; className?: string; maxLength?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="text"
      className={className}
      aria-label={label}
      title={label}
      maxLength={maxLength}
      autoComplete="off"
      spellCheck={false}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft?.trim()) onCommit(draft); setDraft(null); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); }
      }}
    />
  );
}
