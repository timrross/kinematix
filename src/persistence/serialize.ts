/**
 * Save / load / share. A design is plain JSON, so:
 *  - download/upload is just a Blob of that JSON;
 *  - sharing is the same JSON, base64-encoded into the URL hash (no backend);
 *  - localStorage auto-restores the last session.
 *
 * The encoding is intentionally simple and dependency-free. We URI-encode the
 * JSON and base64 it for the hash so links survive copy/paste.
 */

import {
  defaultMetrics, markKnown, type Design, type MetricInputs, type Point,
} from '../kinematics/model';

export const STORAGE_KEY = 'kinematix:lastDesign';
/** The design the current one is being compared against. */
const COMPARE_KEY = 'kinematix:compareTo';
/** The last design that had to be set aside, so a reset never destroys work. */
const BACKUP_KEY = 'kinematix:setAside';
const HASH_PREFIX = '#d=';

/** Round-trip-safe pretty JSON for file download. */
export function designToJson(design: Design): string {
  return JSON.stringify(design, null, 2);
}

export function jsonToDesign(json: string): Design {
  const obj = JSON.parse(json);
  return validateDesign(obj);
}

/**
 * Structural AND referential validation, so a hand-edited file or a stale share
 * link fails loudly here rather than throwing deep in the solver (which would
 * white-screen the app). Every id referenced by a link, the shock, the axle and
 * the bottom bracket must resolve to a real point.
 *
 * Damage that has an obvious repair (a missing name, a missing or nonsensical
 * wheelbase) is repaired instead: refusing a rider's design over it helps no one.
 * The result is a clean copy, so nothing unchecked reaches the UI.
 */
export function validateDesign(obj: unknown): Design {
  if (!obj || typeof obj !== 'object') throw new Error('Not a design');
  const d = obj as Partial<Design>;
  if (d.version !== 1) throw new Error('Unsupported design version');
  if (!Array.isArray(d.points) || d.points.length < 2) throw new Error('Design has no points');
  if (!Array.isArray(d.links)) throw new Error('Design has no links');
  if (!d.shock || !d.axleId || !d.bbId || !d.metrics) throw new Error('Design is incomplete');

  // Every point needs a usable id and finite coordinates.
  const ids = new Set<string>();
  for (const p of d.points) {
    if (!p || typeof p.id !== 'string' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      throw new Error('A point is malformed');
    }
    if (ids.has(p.id)) throw new Error(`Duplicate point id: ${p.id}`);
    ids.add(p.id);
  }

  const requireId = (id: string, what: string) => {
    if (!ids.has(id)) throw new Error(`${what} references a missing point: ${id}`);
  };
  for (const l of d.links) {
    if (!l || typeof l.a !== 'string' || typeof l.b !== 'string') throw new Error('A link is malformed');
    requireId(l.a, 'A link');
    requireId(l.b, 'A link');
  }
  if (typeof d.shock.frame !== 'string' || typeof d.shock.link !== 'string') throw new Error('Shock is malformed');
  requireId(d.shock.frame, 'The shock');
  requireId(d.shock.link, 'The shock');
  requireId(d.axleId, 'The axle');
  requireId(d.bbId, 'The bottom bracket');
  if (!Number.isFinite(d.shock.eyeToEye) || !Number.isFinite(d.shock.stroke) || d.shock.stroke <= 0) {
    throw new Error('Shock length/stroke is invalid');
  }

  const links = d.links.map((l, i) => ({ id: typeof l.id === 'string' && l.id ? l.id : `l-${i + 1}`, a: l.a, b: l.b }));
  // Link ids are only handles; repeats would make "delete this bar" ambiguous.
  const seen = new Set<string>();
  for (const l of links) {
    while (seen.has(l.id)) l.id += '_';
    seen.add(l.id);
  }

  return {
    version: 1,
    name: text(d.name) ?? 'Untitled bike',
    ...(text(d.note) ? { note: text(d.note) } : {}),
    points: d.points.map((p): Point => ({ id: p.id, name: text(p.name) ?? p.id, x: p.x, y: p.y, fixed: !!p.fixed })),
    links,
    shock: { frame: d.shock.frame, link: d.shock.link, eyeToEye: d.shock.eyeToEye, stroke: d.shock.stroke },
    axleId: d.axleId,
    bbId: d.bbId,
    metrics: cleanMetrics(d.metrics),
  };
}

function text(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.slice(0, 600) : undefined;
}

function cleanMetrics(raw: Partial<MetricInputs>): MetricInputs {
  let out = defaultMetrics();
  const known = Array.isArray(raw.known) ? raw.known : [];
  const good: string[] = [];
  for (const k of Object.keys(out) as (keyof ReturnType<typeof defaultMetrics>)[]) {
    const v = raw[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out = { ...out, [k]: v };
      // A figure we had to replace can't still count as the rider's own.
      if (known.includes(k as never)) good.push(k);
    }
  }
  const sag = raw.sagPercent;
  if (typeof sag === 'number' && sag >= 5 && sag <= 60) out.sagPercent = sag;
  return markKnown(out, good);
}

// --- URL hash sharing -------------------------------------------------------

/** Base64 (URL-safe) encode a UTF-8 string. */
function b64encode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64decode(s: string): string {
  const padded = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function designToHash(design: Design): string {
  return HASH_PREFIX + b64encode(JSON.stringify(design));
}

/** Parse a design out of a location hash, or null if none / invalid. */
export function designFromHash(hash: string): Design | null {
  if (!hash || !hash.startsWith(HASH_PREFIX)) return null;
  try {
    return validateDesign(JSON.parse(b64decode(hash.slice(HASH_PREFIX.length))));
  } catch {
    return null;
  }
}

// --- localStorage -----------------------------------------------------------

function write(key: string, design: Design): void {
  try {
    localStorage.setItem(key, JSON.stringify(design));
  } catch {
    /* storage may be unavailable (private mode); ignore */
  }
}

function read(key: string): Design | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? validateDesign(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export const saveLast = (design: Design) => write(STORAGE_KEY, design);
export const loadLast = () => read(STORAGE_KEY);
export const saveCompare = (design: Design) => write(COMPARE_KEY, design);
export const loadCompare = () => read(COMPARE_KEY);

/** The saved session exactly as stored, readable or not, for a rescue download. */
export function rawLast(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Move the saved session out of the way without destroying it. */
export function setLastAside(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) localStorage.setItem(BACKUP_KEY, raw);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(COMPARE_KEY);
  } catch {
    /* ignore */
  }
}

/** Hand the rider a file. */
export function downloadText(filename: string, body: string): void {
  const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
