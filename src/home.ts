// Front page: one real shot on a loop, the 14 machines at the same scale, one change compared, the guide's themes.
// Everything drawn here is worked out by the lab's own engine on the visitor's machine.
import { drawFilm, film } from './film';
import { tr } from './i18n';
import { br } from './labels';
import { mountLang } from './lang';
import { presetSpecs } from './parts';
import { simulate } from './physics/solver';
import type { Vec } from './physics/model';
import { lift } from './physics3d/lift';
import { build, defaultsFor, defaultSpec, KINDS, type Kind } from './presets';
import { drawMachine } from './render';
import { solids } from './sheet';

const GUIDE: [string, string, string][] = [
  ['comecar', tr('Começar', 'Getting started'), tr('O primeiro tiro em poucos minutos.', 'Your first shot in a few minutes.')],
  ['construir', tr('Construir', 'Building it'), tr('Medidas, madeira e segurança para fazer de verdade.', 'Dimensions, timber and safety for the real thing.')],
  ['longe', tr('Lançar mais longe', 'Throwing farther'), tr('O que mudar primeiro, e por quê.', 'What to change first, and why.')],
  ['fisica', tr('Entender a física', 'Understanding the physics'), tr('Da alavanca às equações.', 'From the lever to the equations.')],
];
const STEPS: [string, string][] = [
  [tr('Escolha uma máquina', 'Pick a machine'), tr('As 14 já vêm com peças que aguentam o próprio tiro.', 'All 14 come with parts that survive their own shot.')],
  [tr('Dispare', 'Fire'), tr('Veja o tiro inteiro, em 2D ou 3D, e quanto da energia chega à pedra.', 'Watch the whole shot, in 2D or 3D, and how much of the energy reaches the stone.')],
  [tr('Mude e atire de novo', 'Change it and fire again'), tr('Mais peso, funda mais longa, braço mais fino: descubra o que vai mais longe e o que quebra.', 'More weight, a longer sling, a thinner arm: find out what goes farther and what breaks.')],
  [tr('Construa, se quiser', 'Build it, if you like'), tr('A prancha com cotas, a lista de materiais e o desenho de corte saem do mesmo projeto.', 'The dimensioned sheet, the parts list and the cut drawings come from the same project.')],
];
const name = tr('Laboratório de Trebuchets', 'Trebuchet Lab');
document.title = name;
document.body.className = 'home';
document.body.insertAdjacentHTML('beforeend', `
<header class="site"><a class="logo" href="./">${name}</a><nav aria-label="${tr('Páginas', 'Pages')}"><a href="./" aria-current="page">${tr('Início', 'Home')}</a><a href="./lab.html">${tr('Simulador', 'Simulator')}</a><a href="./learn.html">${tr('Guia', 'Guide')}</a></nav><span id="lang"></span></header>
<main>
  <section class="hero"><canvas class="fill" id="shot" role="img" aria-label="${tr('Trebuchet de contrapeso articulado disparando, com as posições do braço ao longo do tiro', 'Hinged counterweight trebuchet firing, with the positions of the arm along the shot')}"></canvas>
    <div><h1>${tr('Dispare e veja até onde a pedra voa.', 'Fire it and see how far the stone flies.')}</h1>
      <p>${tr('Brinque com 14 máquinas: mude o peso, o braço e a funda, atire de novo e descubra o que lança mais longe e o que quebra. Quer construir uma de verdade? O projeto com as medidas também sai daqui.', 'Play with 14 machines: change the weight, the arm and the sling, fire again and find out what throws farther and what breaks. Want to build one for real? The plans come out too.')}</p>
      <div class="acts"><a class="btn go big" href="./lab.html">${tr('Abrir o simulador', 'Open the simulator')}</a><a class="btn big" href="./learn.html">${tr('Como funciona', 'How it works')}</a></div></div>
  </section>
  <section class="band"><h2>${tr('14 máquinas, na mesma escala', '14 machines, at the same scale')}</h2>
    <p>${tr('Comece por uma pronta e mude o que quiser. A distância é a do projeto padrão de cada uma, com resistência do ar.', 'Start from a ready one and change whatever you like. The distance is that of each default design, with air resistance.')}</p>
    <div id="zoo"></div></section>
  <section class="band"><h2>${tr('Mude uma coisa e atire de novo', 'Change one thing and fire again')}</h2>
    <div class="build"><figure><div id="three" role="img" aria-label="${tr('Voo da mesma máquina com contrapesos de 500, 1000 e 1500 kg: quanto mais pesado, mais longe', 'Flight of the same machine with counterweights of 500, 1000 and 1500 kg: the heavier, the farther')}"></div><figcaption>${tr('A mesma máquina com três contrapesos.', 'The same machine with three counterweights.')}</figcaption></figure>
      <ol class="steps">${STEPS.map(([t, d]) => `<li><h3>${t}</h3><p>${d}</p></li>`).join('')}</ol></div></section>
  <section class="band"><h2>${tr('Aprenda pelo que você precisa', 'Learn what you need')}</h2>
    <ul class="themes">${GUIDE.map(([id, t, d]) => `<li><a href="./learn.html#${id}"><b>${t}</b><span>${d}</span></a></li>`).join('')}</ul></section>
</main>
<footer class="foot"><span>${name}</span><a href="./learn.html">${tr('Guia', 'Guide')}</a><a href="./learn.html#referencias">${tr('Validação', 'Validation')}</a><a href="https://github.com/AugustoBosa/trebuchet">${tr('Código no GitHub', 'Code on GitHub')}</a></footer>`);
mountLang(document.getElementById('lang')!);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// --- the shot, on a loop; with reduced motion, one still picture of it
const KIND: Kind = 'hinged', p = defaultsFor(KIND), m = build(KIND, p), r = simulate(m, { afterRelease: 1.2, loadEvery: 4 }), specs = presetSpecs(m, defaultSpec(KIND));
{
  const cv = $<HTMLCanvasElement>('shot'), f = film([{ m, r, t0: 0 }], r), T = r.release!.t, last = T + 2.4;
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), dark = matchMedia('(prefers-color-scheme: dark)');
  let t = calm.matches ? T : 0, was = 0, seen = true;
  const paint = () => {
    const b = f.box, wide = innerWidth > 800; // on a wide screen the machine keeps to the left, clear of the text
    if (cv.clientWidth) drawMachine(cv, m, r, t, { x0: b.x0 - 0.5, x1: wide ? b.x0 + 2.1 * (b.x1 - b.x0) : b.x1, y0: b.y0, y1: b.y1 }, undefined, undefined, specs, undefined, undefined, (g, v, w) => drawFilm(g, v, w, f, t, calm.matches));
  };
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - was) / 1000);
    was = now;
    if (calm.matches || !seen) return;
    t = t > last ? 0 : t + dt * (t < T ? 0.4 : 1);
    paint();
    requestAnimationFrame(tick);
  };
  const start = () => (paint(), requestAnimationFrame((n) => ((was = n), tick(n))));
  new IntersectionObserver(([e]) => { const on = e.isIntersecting && !seen; seen = e.isIntersecting; if (on) start(); }).observe(cv);
  addEventListener('resize', paint);
  dark.addEventListener('change', paint);
  start();
}

// --- the machines side by side: outlines of the same solids the sheet and the 3D view use
const hull = (pts: Vec[]) => {
  const a = [...pts].sort((x, y) => x[0] - y[0] || x[1] - y[1]), turn = (o: Vec, x: Vec, y: Vec) => (x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0]);
  const half = (l: Vec[]) => { const h: Vec[] = []; for (const q of l) { while (h.length > 1 && turn(h.at(-2)!, h.at(-1)!, q) <= 0) h.pop(); h.push(q); } return h.slice(0, -1); };
  return [...half(a), ...half(a.reverse())];
};
const kinds = Object.keys(KINDS) as Kind[];
const views = kinds.map((k) => {
  const mk = build(k, defaultsFor(k)), sp = presetSpecs(mk, defaultSpec(k)), xs: number[] = [], ys: number[] = [];
  const at = (q: number[]) => (xs.push(q[0]), ys.push(q[1]), `${q[0].toFixed(3)},${(-q[1]).toFixed(3)}`);
  const body = solids(mk, lift(mk), sp).map((s) => {
    if (s.round) return at([s.mid[0] - s.round, s.mid[1] + s.round]), at([s.mid[0] + s.round, s.mid[1]]), `<circle cx="${s.mid[0]}" cy="${-s.mid[1]}" r="${s.round}" fill="#aeaba1"/>`;
    if (s.rope) return `<polyline points="${s.pts.map(at).join(' ')}" fill="none"/>`;
    return `<polygon points="${hull(s.pts.map((q): Vec => [q[0], q[1]])).map(at).join(' ')}" fill="${s.ref === `b:${mk.counterweight}` ? '#aeaba1' : s.ref.startsWith('j') ? '#9aa5b0' : '#d8b27c'}"/>`;
  }).join('');
  return { k, mk, body, x0: Math.min(...xs) - 0.7, x1: Math.max(...xs) + 0.7, top: Math.max(...ys) };
});
const top = Math.max(...views.map((v) => v.top)) * 1.03;
$('zoo').innerHTML = views.map((v) => {
  const w = Math.max(v.x1 - v.x0, 5.6);
  return `<a href="./lab.html?kind=${v.k}&mode=model"><svg viewBox="${v.x0} ${-top} ${w} ${top}" style="aspect-ratio:${w}/${top}" aria-hidden="true">${v.body}</svg><span>${KINDS[v.k].label}<small data-r="${v.k}"></small></span></a>`;
}).join('');
// what is below the fold waits for the reader, one shot per tick
const near = (id: string, f: () => void) => new IntersectionObserver((es, o) => es.some((e) => e.isIntersecting) && (o.disconnect(), f()), { rootMargin: '400px' }).observe($(id));
near('zoo', () => {
  const left = [...views];
  const next = () => {
    const v = left.shift();
    if (!v) return;
    document.querySelector(`[data-r=${v.k}]`)!.textContent = `${br(simulate(v.mk, { afterRelease: 0, frameEvery: 1e9 }).range, 0)} m`;
    setTimeout(next);
  };
  next();
});
// the same machine with three counterweights: what one change does to the shot
near('three', () => {
  const shots = [500, 1000, 1500].map((cwMass) => ({ cwMass, r: simulate(build(KIND, { ...p, cwMass }), { frameEvery: 1e9 }) }));
  const W = Math.max(...shots.map((s) => s.r.range)), H = Math.max(...shots.flatMap((s) => s.r.flight.map((q) => q[1])));
  $('three').innerHTML = `<svg viewBox="-12 ${-H - 16} ${W + 40} ${H + 34}" aria-hidden="true"><path d="M-12 0H${W + 28}"/>${shots.map(({ cwMass, r }) => {
    const top = r.flight.reduce((a, q) => (q[1] > a[1] ? q : a));
    return `<polyline points="${r.flight.map((q) => `${q[0].toFixed(1)},${(-q[1]).toFixed(1)}`).join(' ')}"/><circle cx="${r.range}" cy="0" r="2.4"/><text x="${top[0]}" y="${-top[1]}" dy="1.4em">${br(cwMass, 0)} kg</text><text x="${r.range}" y="0" dy="1.4em">${br(r.range, 0)} m</text>`;
  }).join('')}</svg>`;
});
