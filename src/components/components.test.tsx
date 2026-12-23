// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import NumberField from './NumberField';
import { niceAxis } from './Plot';
import { placeLoupe } from './canvas/Loupe';
import { verdict } from './TraceGuidePanel';
import App from '../App';
import { useStore } from '../state/store';
import { getPoint } from '../kinematics/model';
import { horstLink } from '../kinematics/presets';

afterEach(cleanup);

describe('NumberField', () => {
  const setup = (value = 1200) => {
    const onCommit = vi.fn();
    render(<NumberField label="n" value={value} min={-50} max={1600} onCommit={onCommit} />);
    return { onCommit, input: screen.getByLabelText('n') as HTMLInputElement };
  };
  it('accepts a minus sign and lets the field be emptied on the way to a new number', () => {
    const { onCommit, input } = setup();
    fireEvent.focus(input);
    for (const v of ['', '-', '-2', '-20']) fireEvent.change(input, { target: { value: v } });
    expect(input.value).toBe('-20');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).toHaveBeenLastCalledWith(-20);
  });
  it('Escape puts the old value back', () => {
    const { onCommit, input } = setup();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '13' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('1200');
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe('small geometry', () => {
  it('axes end on round numbers', () => {
    const a = niceAxis([1.83, 2.31], 4);
    expect(a.dom[0]).toBeLessThanOrEqual(1.83);
    expect(a.dom[1]).toBeGreaterThanOrEqual(2.31);
    expect(a.ticks.length).toBeGreaterThan(2);
  });
  it('the magnifier stays on screen and clear of the finger', () => {
    for (const [w, h] of [[390, 450], [900, 640]]) {
      for (let x = 5; x < w; x += 35) for (let y = 5; y < h; y += 35) {
        const c = placeLoupe({ x, y }, w, h, 60, true);
        expect(c.x - 60).toBeGreaterThanOrEqual(0);
        expect(c.x + 60).toBeLessThanOrEqual(w);
        expect(c.y - 60).toBeGreaterThanOrEqual(0);
        expect(Math.hypot(c.x - x, c.y - y)).toBeGreaterThan(60);
      }
    }
  });
  it('judges a trace by how far off it is', () => {
    expect(verdict(170, 173).kind).toBe('ok');
    expect(verdict(170, 160).kind).toBe('warn');
    expect(verdict(170, 200).kind).toBe('bad');
  });
});

describe('the drawing', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('CSS', { escape: (x: string) => x });
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    act(() => useStore.getState().setDesign(horstLink(), { origin: { kind: 'default', label: 'x' } }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const hit = (c: HTMLElement, name: string) => c.querySelector(`.pivot-hit[aria-label^="${name}"]`)!;
  const centre = (el: Element) => {
    const m = /translate\(([-\d.]+)[ ,]([-\d.]+)\)/.exec(el.closest('[transform]')?.getAttribute('transform') ?? '');
    return m ? { x: +m[1], y: +m[2] } : { x: +el.getAttribute('cx')!, y: +el.getAttribute('cy')! };
  };

  it('a drag moves the pivot by the distance dragged, however many events it takes, and never refits', () => {
    const moved = [2, 25].map((steps) => {
      act(() => useStore.getState().setDesign(horstLink(), { origin: { kind: 'default', label: 'x' } }));
      const { container } = render(<App />);
      const svg = container.querySelector('svg.linkage')!;
      const p = centre(hit(container, 'Rocker pivot'));
      const bb = centre(hit(container, 'Bottom bracket'));
      const e = (x: number, y: number) => ({ clientX: x, clientY: y, pointerId: 1, button: 0, isPrimary: true, pointerType: 'mouse' });
      fireEvent.pointerDown(svg, e(p.x + 6, p.y + 3));
      for (let i = 1; i <= steps; i++) fireEvent.pointerMove(svg, e(p.x + 6 - (20 * i) / steps, p.y + 3));
      fireEvent.pointerUp(svg, e(p.x - 14, p.y + 3));
      const q = centre(hit(container, 'Rocker pivot'));
      expect(q.x - p.x).toBeCloseTo(-20, 0);
      expect(q.y - p.y).toBeCloseTo(0, 0);
      expect(centre(hit(container, 'Bottom bracket'))).toEqual(bb);
      cleanup();
      return getPoint(useStore.getState().design, 'rockerPivot').x;
    });
    expect(moved[0]).toBeCloseTo(moved[1], 1);
    expect(moved[0]).not.toBe(getPoint(horstLink(), 'rockerPivot').x);
  });
});
