// One list of what the app can do. Buttons marked data-cmd run an entry from it, and Ctrl+K searches it.
import { tr } from './i18n';

export interface Command {
  id: string;
  label: string;
  group: string;
  key?: string; // shown next to the label
  hint?: string; // the button's tooltip, when it needs more than the label
  when?: () => boolean; // offered only when it applies
  run: () => void;
}

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// every word typed must appear; labels that start with the query come first
export function search(list: Command[], q: string): Command[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  const hits = list.filter((c) => words.every((w) => plain(`${c.label} ${c.group}`).includes(w)));
  const rank = (c: Command) => (plain(c.label).startsWith(words.join(' ')) ? 0 : words.every((w) => plain(c.label).includes(w)) ? 1 : 2);
  return words.length ? hits.sort((a, b) => rank(a) - rank(b)) : hits;
}

// dynamic: entries that depend on the design on screen (its parts and values), listed when the palette opens
export function mountCommands(fixed: Command[], dynamic: () => Command[]) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const byId = new Map(fixed.map((c) => [c.id, c]));
  document.querySelectorAll<HTMLElement>('[data-cmd]').forEach((b) => {
    const c = byId.get(b.dataset.cmd!)!;
    b.title = (c.hint ?? c.label) + (c.key ? ` (${c.key})` : '');
    if (!b.textContent!.trim()) b.setAttribute('aria-label', b.title);
  });
  document.addEventListener('click', (e) => {
    const id = (e.target as Element).closest<HTMLElement>('[data-cmd]')?.dataset.cmd;
    if (id) byId.get(id)?.run();
  });

  const dlg = $<HTMLDialogElement>('palette'), q = $<HTMLInputElement>('palette-q'), ul = $('palette-list');
  let shown: Command[] = [], all: Command[] = [], at = 0;
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  function list() {
    shown = search(all, q.value).slice(0, 60);
    ul.innerHTML = shown.map((c, i) => `<li role="option" id="cmd-${i}" data-i="${i}" aria-selected="${i === at}"><span>${esc(c.label)}</span><small>${esc(c.group)}</small>${c.key ? `<kbd>${c.key}</kbd>` : ''}</li>`).join('')
      || `<li class="none">${tr('Nada com esse nome. Tente o nome de uma peça ou medida.', 'Nothing by that name. Try the name of a part or dimension.')}</li>`;
    q.setAttribute('aria-activedescendant', shown.length ? `cmd-${at}` : '');
    ul.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }
  const pick = (i: number) => {
    const c = shown[i];
    if (!c) return;
    dlg.close();
    c.run();
  };
  q.addEventListener('input', () => ((at = 0), list()));
  q.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (d) e.preventDefault(), shown.length && ((at = (at + d + shown.length) % shown.length), list());
    if (e.key === 'Enter') e.preventDefault(), pick(at);
  });
  ul.addEventListener('click', (e) => pick(Number((e.target as HTMLElement).closest<HTMLElement>('[data-i]')?.dataset.i ?? -1)));
  dlg.addEventListener('click', (e) => e.target === dlg && dlg.close()); // backdrop
  return {
    open() {
      if (dlg.open) return;
      all = [...fixed, ...dynamic()].filter((c) => c.id !== 'palette' && (c.when?.() ?? true));
      q.value = '';
      at = 0;
      dlg.showModal();
      list();
    },
  };
}
