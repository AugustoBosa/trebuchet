import { describe, expect, it } from 'vitest';
import { ENV, SHOT } from '../src/app/inspector';
import { treeHtml } from '../src/app/tree';
import { search, type Command } from '../src/commands';
import { LABELS } from '../src/labels';
import { presetParts } from '../src/parts';
import { build, defaultsFor, KINDS, type Kind } from '../src/presets';

describe('one place for each value', () => {
  it.each(Object.keys(KINDS) as Kind[])('%s: every parameter is on exactly one part card or in General', (kind) => {
    const p = defaultsFor(kind);
    const parts = presetParts({ kind, p, spec: {}, m: build(kind, p) });
    for (const f of KINDS[kind].fields) {
      const cards = parts.filter((pt) => pt.rows.some((r) => r.label === LABELS[f])).length;
      expect([f, cards + ([...SHOT, ...ENV].includes(f) ? 1 : 0)]).toEqual([f, 1]);
    }
  });
  it.each(Object.keys(KINDS) as Kind[])('%s: the tree lists every part once', (kind) => {
    const p = defaultsFor(kind);
    const parts = presetParts({ kind, p, spec: {}, m: build(kind, p) });
    const html = treeHtml(parts, undefined, false);
    for (const pt of parts) expect(html.split(`data-part="${pt.id}"`).length).toBe(2);
  });
});

describe('command search', () => {
  const c = (label: string, group = ''): Command => ({ id: label, label, group, run: () => {} });
  const list = [c('Massa da funda', 'Funda'), c('Funda (m)', 'Funda'), c('Refazer'), c('Vista 3D', 'Vista')];
  it('ignores accents and case, and puts labels that start with the query first', () => {
    expect(search(list, 'FÚNDA').map((x) => x.label)).toEqual(['Funda (m)', 'Massa da funda']);
  });
  it('needs every word', () => expect(search(list, 'vista 2d')).toEqual([]));
  it('lists everything with no query', () => expect(search(list, ' ')).toHaveLength(4));
});
