import { tr } from './i18n';
import { RANGES } from './labels';
import { defaults, defaultsFor, defaultSpec, KINDS, type Kind, type Params } from './presets';
import { sanitizeSketch, type Sketch } from './sketch';
import { sanitizeSpec, type Spec } from './parts';
import { sanitizeEdits, type Edits } from './assembly';
import { addMats, borrowMats, ownMats, type BarMat } from './materials';
import { sanitizePrices, type Prices } from './bom';

export interface Design {
  version: 2; // 1 (before edits, own materials and prices) reads the same: they are just absent
  name: string;
  kind: Kind | 'free';
  params: Params;
  sketch?: Sketch; // only for kind 'free'
  spec?: Spec; // presets: material / section of each part (part card), by part id
  edits?: Edits; // presets: parts added and removed
  mats?: Record<string, BarMat>; // the user's own materials it uses, so a link or file is complete
  prices?: Prices; // of the parts list
  breakMode?: 'rupture' | 'design'; // parts break past this criterion (absent: they never break)
}

const KEY = 'trebuchet.designs';
const CURRENT = 'trebuchet.current';
const MATS = 'trebuchet.mats';

// localStorage can throw (private mode, blocked) — treat as empty
function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') as T;
  } catch {
    return fallback;
  }
}
// false: storage full or unavailable, the design lives only in this session
function write(key: string, v: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

addMats(read<unknown>(MATS, {})); // the user's own materials, before any design that uses them
export const saveMats = () => write(MATS, ownMats());

// Anything coming from a file or storage is untrusted: keep only known kind + numeric params.
// Its own materials join the table (the ones already here win).
export function sanitize(raw: unknown): Design {
  const d = raw as Partial<Design>;
  if (!d || typeof d !== 'object' || !d.kind || (d.kind !== 'free' && !Object.hasOwn(KINDS, d.kind))) throw new Error(tr('Arquivo não é um design de trebuchet válido', 'This file is not a valid trebuchet design'));
  const params = { ...defaults };
  for (const k of Object.keys(defaults) as (keyof Params)[]) {
    const v = (d.params as Record<string, unknown> | undefined)?.[k];
    if (typeof v === 'number' && Number.isFinite(v)) params[k] = Math.min(RANGES[k][1], Math.max(RANGES[k][0], v)); // e.g. density 0 → infinite CW
  }
  addMats(d.mats);
  const prices = sanitizePrices(d.prices);
  const extra = Object.keys(prices).length ? { prices } : {};
  const name = String(d.name ?? tr('Sem nome', 'Untitled')).slice(0, 80);
  const breakMode = d.breakMode === 'rupture' || d.breakMode === 'design' ? d.breakMode : undefined;
  if (d.kind === 'free') return { version: 2, name, kind: 'free', params, sketch: sanitizeSketch(d.sketch), ...extra, ...usedMats([d.sketch]), ...(breakMode ? { breakMode } : {}) };
  const spec: Spec = {};
  for (const [id, v] of Object.entries(d.spec && typeof d.spec === 'object' ? d.spec : {})) {
    const s = sanitizeSpec(v);
    if (s && /^([a-z]{2,8}|b:\d{1,3})$/.test(id)) spec[id] = s;
  }
  const edits = sanitizeEdits(d.edits);
  // a ready machine kept untouched from before they came with parts that hold: it gets them too (same mass, same shot)
  if (!Object.keys(spec).length && !edits.added.length && !edits.removed.length && JSON.stringify(params) === JSON.stringify(defaultsFor(d.kind))) Object.assign(spec, defaultSpec(d.kind));
  return { version: 2, name, kind: d.kind, params, ...(edits.added.length || edits.removed.length ? { edits } : {}), ...extra, ...usedMats([spec, edits]), ...(Object.keys(spec).length ? { spec } : {}), ...(breakMode ? { breakMode } : {}) };
}

// the user's own materials named anywhere in these pieces of a design
export function usedMats(o: unknown[]): { mats?: Record<string, BarMat> } {
  const text = JSON.stringify(o), mats = Object.fromEntries(Object.entries(ownMats()).filter(([id]) => text.includes(`"${id}"`)));
  return Object.keys(mats).length ? { mats } : {};
}

export const listDesigns = (): Design[] => read<unknown[]>(KEY, []).flatMap((d) => {
  try {
    return [borrowMats(undefined, () => sanitize(d))]; // listing a design doesn't bring its materials back; opening it does
  } catch {
    return [];
  }
});

export function saveDesign(d: Design): boolean {
  return write(KEY, [...listDesigns().filter((x) => x.name !== d.name), d]);
}

export function deleteDesign(name: string) {
  write(KEY, listDesigns().filter((x) => x.name !== name));
}

export const saveCurrent = (d: Design) => write(CURRENT, d);
export function loadCurrent(): Design | undefined {
  try {
    return sanitize(read(CURRENT, null));
  } catch {
    return undefined;
  }
}

export function download(filename: string, data: string | Blob, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000); // the browser reads it after the click
}

export async function importFile(file: File): Promise<Design> {
  return sanitize(JSON.parse(await file.text()));
}

// A design inside a link's fragment (it never reaches a server): base64url of its JSON, sanitized again on the way in.
export const encodeDesign = (d: Design) => btoa(Array.from(new TextEncoder().encode(JSON.stringify(d)), (b) => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
export const decodeDesign = (s: string): Design => borrowMats(undefined, () => sanitize(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))))));
