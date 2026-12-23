/**
 * What to do next, directly above the drawing. In Build it keeps a
 * fixed height, so the drawing doesn't shift as instructions come and go.
 */

import { getPoint } from '../kinematics/model';
import type { Health } from '../kinematics/health';
import { useStore, type Tool } from '../state/store';
import { whereToLook } from './pivotInfo';

const TOOL_HINT: Record<Tool, string> = {
  select: 'Drag a pivot to move it. Drag empty space to move the view.',
  add: 'Click where the new pivot goes. It needs two bars to hold it.',
  link: 'Click two pivots to join them with a bar.',
  delete: 'Click a pivot or a bar to remove it.',
};

export default function StageHint({ health }: { health: Health }) {
  const {
    mode, tool, linkAnchor, notice, calibrating, calibrationFirst, guide, design,
  } = useStore();
  const { cancelCalibration, skipPivot } = useStore.getState();

  if (mode !== 'build') {
    if (health.kind === 'ok') return null;
    // Laid over the drawing, never above it: this can appear mid-drag, and
    // pushing the drawing down would move the pivot under the pointer.
    return <p className={`stage-hint over ${health.kind}`} role="status"><span><b>{health.title}.</b> <span className="advice">{health.advice}</span></span></p>;
  }

  let text: React.ReactNode = TOOL_HINT[tool];
  let action: React.ReactNode = null;
  if (calibrating) {
    text = calibrationFirst
      ? <><b>2 of 2.</b> Now the centre of the front axle.</>
      : <><b>1 of 2.</b> Click the centre of the rear axle on the photo.</>;
    action = !guide && <button className="link-btn" onClick={cancelCalibration}>Cancel</button>;
  } else if (guide?.stage === 'layout') {
    text = <><b>Choose the layout</b> that matches this bike.</>;
  } else if (guide?.stage === 'place' && guide.current) {
    const p = getPoint(design, guide.current);
    text = <><b>{p.name}.</b> {whereToLook(design, p)}</>;
    action = <button className="link-btn" onClick={skipPivot}>Skip</button>;
  } else if (guide?.stage === 'check') {
    text = <><b>Check it.</b> Select any pivot to fine-tune it under the magnifier.</>;
  } else if (tool === 'link' && linkAnchor) {
    text = 'Now the second pivot.';
  }

  return (
    <p className={`stage-hint ${notice ? 'warn' : 'info'}`} role="status">
      <span>{notice ?? text}</span>{action}
    </p>
  );
}
