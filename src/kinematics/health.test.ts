import { describe, it, expect } from 'vitest';
import { designHealth } from './health';
import { getPoint, guessedInputs, markKnown, type Design } from './model';
import { horstLink, newDesign, PRESETS, vitusSommet } from './presets';
import { recomputeEyeToEye, removeLink } from './topology';
import { derive } from '../state/useDerived';

const check = (d: Design) => { const { sweep, metrics } = derive(d); return designHealth(d, sweep, metrics); };

describe('designHealth', () => {
  it('passes every example and the blank bike', () => {
    for (const p of PRESETS) expect(check(p.build()).kind, p.id).toBe('ok');
    expect(check(newDesign()).kind).toBe('ok');
  });
  it('calls out a linkage with a bar missing', () => {
    const d = horstLink();
    expect(check(removeLink(d, d.links[0].id)).kind).toBe('bad');
  });
  it('does not call a shock that is mounted backwards "working"', () => {
    // Shock bolt below the arm that drives it: compressing it lowers the wheel.
    const d = vitusSommet();
    const arm = getPoint(d, d.shock.link);
    const frame = getPoint(d, d.shock.frame);
    frame.x = arm.x - 20;
    frame.y = arm.y + (arm.y - 436);
    const h = check(recomputeEyeToEye(d));
    expect(h.kind).not.toBe('ok');
    expect(h.advice.length).toBeGreaterThan(10);
  });
});

describe('which figures are guesses', () => {
  it('only counts the ones the curve depends on, until the rider confirms them', () => {
    const m = newDesign().metrics;
    expect(guessedInputs(m, 'leverage')).toEqual([]);
    expect(guessedInputs(m, 'kickback').sort()).toEqual(['chainringTeeth', 'cogTeeth']);
    const known = markKnown(m, ['chainringTeeth']);
    expect(guessedInputs(known, 'kickback')).toEqual(['cogTeeth']);
  });
});
