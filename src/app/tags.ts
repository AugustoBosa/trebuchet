// Numbered balloons and the "it breaks here" note, laid over the 2D or 3D drawing like the callouts of a drawing sheet.
// The part list says the same in words, so for screen readers this layer does not exist.
import { esc } from './tree';

export type At = [number, number, number];
export interface Tag { id: string; n: number; title: string; at: At }
export interface FailNote { at: At; title: string; text: string }
interface Box { x: number; y: number; w: number; h: number }
const R = 13, REACH = 54;

export function createTags(host: HTMLElement, pick: (id: string) => void) {
  host.innerHTML = '<svg></svg><div></div>';
  const svg = host.querySelector('svg')!, layer = host.querySelector('div')!;
  let tags: Tag[] = [], fail: FailNote | undefined, sel: string | undefined;
  layer.addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-tag]')?.dataset.tag;
    if (id) pick(id);
  });
  return {
    set(list: Tag[], selected: string | undefined, note: FailNote | undefined) {
      (tags = list), (sel = selected), (fail = note);
      layer.innerHTML = tags.map((t) => `<button type="button" tabindex="-1" data-tag="${esc(t.id)}" title="${esc(t.title)}"${t.id === sel ? ' class="on"' : ''}>${t.n}</button>`).join('') + (fail ? `<p><b>${esc(fail.title)}</b>${esc(fail.text)}</p>` : '');
    },
    // P: world → px on the drawing; busy: boxes of the drawing already taken
    place(P: (p: At) => [number, number], busy: Box[]) {
      if (!host.clientWidth || tags.some((t) => !P(t.at).every(Number.isFinite))) return; // the camera is not set yet
      const W = host.clientWidth, H = host.clientHeight, small = H < 380 || W < 520;
      let lines = '';
      const taken = [...busy], note = layer.querySelector('p');
      const clear = (b: Box) => b.x > 6 && b.y > 6 && b.x + b.w < W - 6 && b.y + b.h < H - 6 && taken.every((o) => b.x + b.w < o.x || o.x + o.w < b.x || b.y + b.h < o.y || o.y + o.h < b.y);
      if (note && fail) {
        const [x, y] = P(fail.at), w = note.offsetWidth, h = note.offsetHeight, d = small ? 50 : 110;
        const spots: Box[] = ([[34, -d - h], [-34 - w, -d - h], [70, -h / 2], [-70 - w, -h / 2], [34, d], [-34 - w, d]] as const).map(([dx, dy]) => ({ x: x + dx, y: y + dy, w, h }));
        const b = spots.find(clear) ?? { x: Math.min(W - w - 8, Math.max(8, x + 34)), y: Math.min(H - h - 8, Math.max(8, y + 40)), w, h };
        note.style.transform = `translate(${b.x}px, ${b.y}px)`;
        taken.push(b);
        const ex = Math.min(b.x + w, Math.max(b.x, x)), ey = Math.min(b.y + h, Math.max(b.y, y)), l = Math.hypot(ex - x, ey - y) || 1;
        lines += `<g class="bad"><circle cx="${x}" cy="${y}" r="12"/><path d="M${x + (12 * (ex - x)) / l} ${y + (12 * (ey - y)) / l}L${ex} ${ey}"/></g>`;
      }
      const at = tags.map((t) => P(t.at)), cx = at.reduce((s, p) => s + p[0], 0) / at.length, cy = at.reduce((s, p) => s + p[1], 0) / at.length;
      const to = at.map(([x, y]): [number, number] => { const l = Math.hypot(x - cx, y - cy) || 1; return [x + (REACH * (x - cx)) / l, y + (REACH * (l < 2 ? -l : y - cy)) / l]; });
      // spread them until none sits on another, on a machine point or on a box
      for (let k = 0; k < 60; k++) {
        to.forEach((p, i) => {
          const away = (q: [number, number], min: number) => { const dx = p[0] - q[0], dy = p[1] - q[1], l = Math.hypot(dx, dy) || 1; if (l < min) (p[0] += ((min - l) * (dx || 1)) / l / 2), (p[1] += ((min - l) * dy) / l / 2); };
          to.forEach((q, j) => j !== i && away(q, 2 * R + 6));
          at.forEach((q) => away(q, R + 12));
          for (const b of taken) {
            const l = p[0] - (b.x - R - 4), r = b.x + b.w + R + 4 - p[0], u = p[1] - (b.y - R - 4), d = b.y + b.h + R + 4 - p[1], m = Math.min(l, r, u, d);
            if (m > 0) m === l ? (p[0] -= m) : m === r ? (p[0] += m) : m === u ? (p[1] -= m) : (p[1] += m);
          }
          p[0] = Math.min(W - R - 6, Math.max(R + 6, p[0]));
          p[1] = Math.min(H - R - 6, Math.max(R + 6, p[1]));
        });
      }
      layer.querySelectorAll<HTMLElement>('button').forEach((b, i) => {
        const [x, y] = to[i], [ax, ay] = at[i], l = Math.hypot(ax - x, ay - y) || 1, show = !small || tags[i].id === sel;
        b.hidden = !show;
        b.style.transform = `translate(${x - R}px, ${y - R}px)`;
        if (show) lines += `<g${tags[i].id === sel ? ' class="on"' : ''}><path d="M${x + (R * (ax - x)) / l} ${y + (R * (ay - y)) / l}L${ax} ${ay}"/><circle class="dot" cx="${ax}" cy="${ay}" r="2.5"/></g>`;
      });
      svg.innerHTML = lines;
    },
  };
}
