// @ts-expect-error node builtin, the project has no @types/node
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CATALOGOS, detectar } from '../src/i18n';
import { LEARN } from '../src/learn-i18n';
// @ts-expect-error plain script, no types
import { chaves } from '../scripts/tr-scan.mjs';

const root = new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const marks = (s: string) => (s.match(/\{\w+\}|<\/?\w+/g) ?? []).sort().join();

test('language: saved > browser > English', () => {
  expect(detectar('de', ['fr'])).toEqual({ idioma: 'de', naoSuportado: false });
  expect(detectar(null, ['ja', 'pt-PT'])).toEqual({ idioma: 'pt', naoSuportado: false });
  expect(detectar(null, ['ja'])).toEqual({ idioma: 'en', naoSuportado: true });
});

test.each(['es', 'fr', 'de', 'it'] as const)('%s catalog covers every tr() phrase, with the same markers and tags', (l) => {
  const all = [...(chaves(root + 'src') as Map<string, string>).keys()];
  expect(all.length).toBeGreaterThan(700);
  const cat = CATALOGOS[l]!;
  expect(all.filter((k) => !(k in cat))).toEqual([]);
  expect(Object.keys(cat).filter((k) => !all.includes(k)), 'unused').toEqual([]);
  for (const [k, v] of Object.entries(cat)) expect(marks(v), k).toBe(marks(k));
});

test.each(['en', 'es', 'fr', 'de', 'it'] as const)('%s article has every key of learn.html, with its formulas and tags', async (l) => {
  const html = readFileSync(root + 'learn.html', 'utf8');
  const pt = new Map<string, string>();
  for (const [, k, text] of html.matchAll(/data-ta="([^"]+)" aria-label="([^"]+)"/g)) pt.set(k, text);
  for (const [, , k, text] of html.matchAll(/<(\w+) data-t="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)) {
    // a <span> unit holds no formula, so the lazy match is safe
    let i = 0;
    pt.set(k, text.replace(/<span class="itex">[\s\S]*?<\/span>/g, () => `{${i++}}`));
  }
  const { default: cat } = await LEARN[l]();
  expect(Object.keys(cat).sort()).toEqual([...pt.keys()].sort());
  for (const [k, v] of Object.entries(cat)) expect(marks(v), k).toBe(marks(pt.get(k)!));
});
