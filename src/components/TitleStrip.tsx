/**
 * The drawing's title block: what this bike is, whether it works, and whether
 * it has been changed. A strip under the drawing rather than text inside it, so
 * it stays readable at any size and never covers a photo.
 */

import { useStore } from '../state/store';
import type { Health } from '../kinematics/health';
import type { Metrics } from '../kinematics/metrics';
import TextField from './TextField';

const SOURCE_WORD: Record<string, string> = {
  restored: 'last session', share: 'share link', preset: 'example', file: 'file',
  trace: 'traced from photo', new: 'new', default: 'example',
};

export default function TitleStrip({ health, metrics }: { health: Health; metrics: Metrics | null }) {
  const name = useStore((s) => s.design.name);
  const design = useStore((s) => s.design);
  const origin = useStore((s) => s.origin);
  const dirty = useStore((s) => s.dirty);
  const { renameDesign } = useStore.getState();

  const bolted = new Set(design.points.filter((p) => p.fixed).map((p) => p.id));
  const hinges = new Set(design.links.flatMap((l) => [l.a, l.b]).filter((id) => bolted.has(id)));
  const unsaved = origin.kind === 'share' && !dirty;

  return (
    <div className="title-strip">
      <div className="ts-name">
        <TextField className="name-input" label="Bike name" value={name} onCommit={renameDesign} />
        <span className="ts-source">{SOURCE_WORD[origin.kind]}</span>
      </div>
      <div className="ts-cell"><span>Mechanism</span><b>{hinges.size <= 1 ? 'Single pivot' : 'Linkage'}</b></div>
      <div className="ts-cell"><span>Travel</span><b>{metrics ? `${metrics.totalTravel.toFixed(0)} mm` : '—'}</b></div>
      <div className="ts-cell" title={`${health.title}. ${health.advice}`}>
        <span>State</span><b><i className={`tb-led ${health.kind}`} aria-hidden />{health.label}</b>
      </div>
      <span
        className={`ts-stamp ${dirty ? 'edited' : ''}`}
        title={unsaved ? 'Opened from a link. It replaces your own last session only once you change something.' : 'Kept in this browser automatically. Use Save for a file you can move.'}
      >
        {unsaved ? 'not kept yet' : dirty ? 'edited' : 'as loaded'}
      </span>
    </div>
  );
}
