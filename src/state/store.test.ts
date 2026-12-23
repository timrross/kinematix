// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { placementOrder, useStore } from './store';
import { getPoint } from '../kinematics/model';
import { horstLink, singlePivot } from '../kinematics/presets';
import { traceToWorld } from '../geometry/trace';
import { loadLast, saveLast, setLastAside, STORAGE_KEY } from '../persistence/serialize';

const s = () => useStore.getState();
const at = (id: string) => getPoint(s().design, id);

beforeEach(() => {
  localStorage.clear();
  s().clearTrace();
  s().setDesign(horstLink(), { origin: { kind: 'preset', label: 'Horst' } });
});

describe('sessions', () => {
  it('opening a share link leaves the saved session alone until something is edited', () => {
    saveLast(singlePivot());
    s().setDesign(horstLink(), { origin: { kind: 'share', label: 'x' }, share: true });
    expect(loadLast()!.name).toBe(singlePivot().name);
    s().updatePoint('rockerPivot', 240, 545);
    expect(getPoint(loadLast()!, 'rockerPivot').x).toBe(240);
  });
  it('undo after loading another bike restores its source as well as its shape', () => {
    s().setDesign(singlePivot(), { origin: { kind: 'new', label: 'n' } });
    s().undo();
    expect(s().origin.kind).toBe('preset');
    expect(s().design.name).toBe(horstLink().name);
    s().redo();
    expect(s().origin.kind).toBe('new');
  });
  it('a reset sets the saved design aside instead of deleting it', () => {
    saveLast(horstLink());
    setLastAside();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem('kinematix:setAside')).toContain(horstLink().name);
  });
});

describe('edits', () => {
  it('keeps half millimetres of shock stroke', () => {
    s().setShockStroke(62.5);
    expect(s().design.shock.stroke).toBe(62.5);
  });
  it('confirming a figure marks it known even when the value is unchanged', () => {
    s().setMetricInputs({ wheelbase: s().design.metrics.wheelbase });
    expect(s().design.metrics.known).toContain('wheelbase');
  });
});

describe('guided trace', () => {
  const rear = { x: 300, y: 600 };
  const front = { x: 1300, y: 630 };
  const click = (px: { x: number; y: number }) => s().addCalibrationClick(traceToWorld(s().trace!, px));

  function toPlacing() {
    s().loadTraceImage('data:,', 1600, 900);
    s().chooseLayout('horst-link');
    s().setMetricInputs({ wheelbase: 1250 });
    click(rear);
    click(front);
  }

  it('scales from both axles: the photo’s axles land on the model’s', () => {
    toPlacing();
    expect(s().guide!.stage).toBe('place');
    const w = traceToWorld(s().trace!, rear);
    const f = traceToWorld(s().trace!, front);
    const axle = at(s().design.axleId);
    expect(Math.hypot(w.x - axle.x, w.y - axle.y)).toBeLessThan(0.05);
    expect(Math.hypot(w.x - f.x, w.y - f.y)).toBeCloseTo(1250, 0);
  });

  it('asks for a flip when the front axle is to the left', () => {
    s().loadTraceImage('data:,', 1600, 900);
    s().chooseLayout('horst-link');
    click(front);
    click(rear);
    expect(s().guide!.stage).toBe('scale');
    expect(s().notice).toMatch(/Flip photo/);
  });

  it('walks through every pivot, puts each where it was clicked, then checks', () => {
    toPlacing();
    const order = placementOrder(s().design);
    order.forEach((id, i) => {
      expect(s().guide!.current).toBe(id);
      s().placePivot(10 * i, 400 + i);
      expect(at(id)).toMatchObject({ x: 10 * i, y: 400 + i });
    });
    expect(s().guide!.stage).toBe('check');
    s().undo();
    const lastOne = order[order.length - 1];
    expect(s().guide!.placed).not.toContain(lastOne);
    expect(s().guide!.current).toBe(lastOne);
    for (let i = 1; i < order.length; i++) s().undo();
    s().undo(); // the scaling clicks
    expect(s().guide!.stage).toBe('scale');
    expect(s().calibrating).toBe(true);
    expect(s().trace!.axles).toBeUndefined();
  });

  it('changing the wheelbase later rescales pivots already placed on the photo', () => {
    toPlacing();
    s().placePivot(0, 340);
    const before = Math.hypot(at('bb').x - at('axle').x, at('bb').y - at('axle').y);
    s().setMetricInputs({ wheelbase: 1250 * 1.02 });
    const after = Math.hypot(at('bb').x - at('axle').x, at('bb').y - at('axle').y);
    expect(after / before).toBeCloseTo(1.02, 2);
  });
});
