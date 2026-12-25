import { tr } from './i18n';
import { mountLang } from './lang';
import { translatePage } from './learn-i18n';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { css, drawChart, FONT, drawHeatmap, fitCanvas, heatCell, sizeCanvases, timeAt, type ChartSpec, type HeatSpec } from './charts';
import { bodyName, br, HINTS, LABELS, RANGES } from './labels';
import { fly } from './physics/ballistics';
import { G } from './physics/model';
import { simulate } from './physics/solver';
import { evaluate, FAST_DT, linspace } from './optimize';
import { stressMap } from './app/stress';
import { barMat } from './materials';
import { checksFor, presetSpecs, statusOf, type Spec } from './parts';
import { build, defaults, defaultsFor, KINDS, type Kind, type Params } from './presets';
import { drawMachine, view } from './render';
import { byPart } from './structure';
import { apply3d, lift } from './physics3d/lift';
import { simulate3 } from './physics3d/solver3';

mountLang(document.getElementById('lang')!);
await translatePage(); // before the equations are rendered: they travel through it as source

// equations: .tex = display, .itex = inline; source is the element's text
document.querySelectorAll<HTMLElement>('.tex, .itex').forEach((el) =>
  katex.render((el.textContent ?? '').replace('{queda}', `{${tr('queda', 'drop')}}`), el, { displayMode: el.classList.contains('tex'), throwOnError: false }),
);

const fmt = (v: number) => br(+v.toPrecision(4));
const AXLE = tr('eixo', 'axle');

function sliders(host: HTMLElement, fields: (keyof Params)[], p: Params, onChange: () => void) {
  host.innerHTML = fields
    .map((f) => {
      const [min, max, step] = RANGES[f];
      return `<label title="${HINTS[f]}"><span>${LABELS[f]}</span><output>${fmt(p[f])}</output>
        <input type="range" aria-label="${LABELS[f]}" data-f="${f}" min="${min}" max="${max}" step="${step}" value="${p[f]}"></label>`;
    })
    .join('');
  host.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    p[el.dataset.f as keyof Params] = Number(el.value);
    el.previousElementSibling!.textContent = fmt(Number(el.value));
  });
  host.addEventListener('change', onChange);
}

// Animated mini-simulator: <div class="mini" data-kind="fixed" data-fields="a,b" data-chart>
function mini(host: HTMLElement) {
  const kind = host.dataset.kind as Kind;
  const fields = (host.dataset.fields ?? '').split(',').filter(Boolean) as (keyof Params)[];
  const p: Params = { ...defaults, ...JSON.parse(host.dataset.params ?? '{}') };
  host.innerHTML = `<canvas class="m" role="img" aria-label="${tr('Simulação animada do disparo. Clique para repetir.', 'Animated simulation of the shot. Click to replay.')}" height="230" title="${tr('Clique para repetir', 'Click to replay')}"></canvas>
    ${host.hasAttribute('data-chart') ? `<canvas class="e" role="img" aria-label="${tr('Gráfico de energia do disparo', 'Energy chart of the shot')}" height="170"></canvas>` : ''}
    <div class="ctl"></div><p class="out"></p>`;
  const [machine, chart] = host.querySelectorAll('canvas');
  const out = host.querySelector('.out')!;
  let raf = 0;
  function run() {
    cancelAnimationFrame(raf);
    let m;
    try {
      m = build(kind, p);
    } catch (e) {
      out.textContent = (e as Error).message;
      return;
    }
    const r = simulate(m, { afterRelease: 1 });
    out.innerHTML = r.error
      ? r.error
      : tr('Alcance <b>{r} m</b> · eficiência <b>{e}%</b> · saída a <b>{v} m/s</b>', 'Range <b>{r} m</b> · efficiency <b>{e}%</b> · release at <b>{v} m/s</b>', { r: br(r.range, 0), e: br(100 * r.efficiency, 0), v: br(r.release!.speed, 0) });
    const R = p.longArm + p.slingLength + 1;
    const b = { x0: -R, x1: R, y0: -0.5, y1: p.pivotHeight + R };
    const end = r.release ? r.release.t + 0.4 : r.frames.at(-1)!.t;
    const fr = r.frames.filter((f) => f.t <= end);
    const ids = [m.projectile, ...(m.counterweight !== undefined ? [m.counterweight] : []), 0];
    const spec: ChartSpec = {
      title: tr('Energia cinética', 'Kinetic energy'), unit: 'kJ', t: fr.map((f) => f.t), marker: r.release?.t,
      series: ids.map((id, i) => ({ label: bodyName(m.bodies[id].name), color: css(`--series-${i + 1}`), values: fr.map((f) => f.kes[id] / 1000) })),
    };
    const tEnd = r.frames.at(-1)!.t;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(tEnd, Math.max(0, ((now - start) / 1000) * 0.3)); // slow motion
      drawMachine(machine, m, r, t, b);
      if (chart) drawChart(chart, spec, Math.min(t, end));
      if (t < tEnd) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  sliders(host.querySelector('.ctl')!, fields, p, run);
  machine.addEventListener('click', run);
  // start when scrolled into view, so the reader sees the shot from the beginning
  new IntersectionObserver((es, ob) => es[0].isIntersecting && (ob.disconnect(), run())).observe(host);
}

// Same parameters, different machines: <div class="compare" data-kinds="fixed,hinged" data-fields="...">
function compare(host: HTMLElement) {
  const kinds = (host.dataset.kinds ?? '').split(',') as Kind[];
  const fields = (host.dataset.fields ?? '').split(',') as (keyof Params)[];
  const p: Params = { ...defaults };
  host.innerHTML = '<div class="ctl"></div><div class="bars"></div>';
  const bars = host.querySelector('.bars')!;
  function update() {
    const rows = kinds.map((k) => {
      try {
        const m = build(k, p);
        const r = simulate(m, { afterRelease: 0, frameEvery: 1e9, dt: FAST_DT });
        return { k, range: r.range, eff: r.efficiency, axle: r.peakForce[m.axle] };
      } catch {
        return { k, range: 0, eff: 0, axle: 0 };
      }
    });
    const max = Math.max(...rows.map((r) => r.range), 1);
    bars.innerHTML = rows
      .map((r) => `<div class="bar"><span>${KINDS[r.k].label}</span>
        <div class="track"><div style="width:${(100 * r.range) / max}%"></div></div>
        <span>${br(r.range, 0)} m · η ${br(100 * r.eff, 0)}% · ${AXLE} ${br(r.axle / 1000, 0)} kN</span></div>`)
      .join('');
  }
  sliders(host.querySelector('.ctl')!, fields, p, update);
  update();
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const KIND_IDS = Object.keys(KINDS) as Kind[];
const lazy = (el: Element, f: () => void) => new IntersectionObserver((es, ob) => es[0].isIntersecting && (ob.disconnect(), f())).observe(el);
// static canvases are redrawn when the width or the color scheme changes
const redraws: (() => void)[] = [];
let redrawTimer = 0;
const redrawAll = () => (clearTimeout(redrawTimer), (redrawTimer = window.setTimeout(() => redraws.forEach((f) => f()), 150)));
addEventListener('resize', redrawAll);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redrawAll);

// --- per-model sections: what each design is, what it is good and bad at, plus a live simulator
const NOTES: Record<Kind, { era: string; pro: string[]; con: string[]; knobs: (keyof Params)[] }> = {
  fixed: { era: tr('Séc. XII · Mediterrâneo oriental', '12th c. · Eastern Mediterranean'), knobs: ['cwMass', 'longArm', 'slingLength', 'releaseDeg'],
    pro: [tr('Simples de construir e de ajustar', 'Simple to build and to tune'), tr('Sem peças móveis além do braço', 'No moving parts besides the arm')], con: [tr('O contrapeso balança e leva parte da energia (η de 55–60%)', 'The counterweight swings and takes part of the energy (η of 55–60%)')] },
  hinged: { era: tr('Séc. XII–XIII', '12th–13th c.'), knobs: ['cwMass', 'hingeLength', 'slingLength', 'releaseDeg'],
    pro: [tr('Queda quase vertical: mais energia chega ao braço', 'Almost vertical drop: more energy reaches the arm'), tr('Foi o padrão medieval', 'It was the medieval standard')], con: [tr('A parada do balanço gera picos de força no eixo', 'Stopping the swing creates force peaks on the axle'), tr('A haste não pode tocar o chão', 'The hanger must not touch the ground')] },
  floating: { era: tr('Moderno', 'Modern'), knobs: ['cwMass', 'longArm', 'slingLength', 'releaseDeg'],
    pro: [tr('Mais eficiente que o fixo e o articulado (η ≈ 80%)', 'More efficient than the fixed and hinged types (η ≈ 80%)'), tr('Contrapeso desce em linha reta', 'The counterweight falls in a straight line')], con: [tr('Pede guia vertical e trilho: construção mais trabalhosa', 'Needs a vertical guide and a track: harder to build')] },
  traction: { era: tr('China, séc. IV a.C. → Europa, séc. VI', 'China, 4th c. BC → Europe, 6th c.'), knobs: ['crewForce', 'pullStroke', 'slingLength', 'releaseDeg'],
    pro: [tr('Sem contrapeso: leve e fácil de transportar', 'No counterweight: light and easy to transport'), tr('Cadência de tiro maior', 'Higher rate of fire')], con: [tr('Energia limitada a força × curso da equipe', 'Energy limited to the crew\'s force × stroke'), tr('Depende de coordenação humana', 'Depends on human coordination')] },
  whipper: { era: tr('Moderno', 'Modern'), knobs: ['cwMass', 'hingeLength', 'cockDeg', 'slingLength'],
    pro: [tr('~280° de giro: mais energia pelo mesmo peso', '~280° of rotation: more energy for the same weight')], con: [tr('A funda afrouxa e reestica com trancos', 'The sling goes slack and snaps tight again'), tr('Difícil de ajustar', 'Hard to tune'), tr('Pede eixo mais alto que o braço longo', 'Needs an axle higher than the long arm')] },
  walking: { era: tr('Moderno · J. Stapleton', 'Modern · J. Stapleton'), knobs: ['cockDeg', 'legLength', 'slingLength', 'releaseDeg'],
    pro: [tr('Só braço e perna, sem estrutura', 'Just arm and leg, no frame'), tr('Máquina leve e portátil', 'Light, portable machine')], con: [tr('Ajuste muito sensível (perna, funda e soltura)', 'Very sensitive tuning (leg, sling and release)'), tr('Escala pequena: alcance absoluto menor', 'Small scale: shorter absolute range')] },
  murlin: { era: tr('Moderno · L. Vance', 'Modern · L. Vance'), knobs: ['pulleyHeight', 'camStart', 'camEnd', 'slingLength'],
    pro: [tr('Câmbio contínuo: com metade do braço, vai mais longe que o articulado', 'Continuous gearing: with half the arm, it beats the hinged type\'s range'), tr('Queda alta sem eixo alto', 'High drop without a high axle')], con: [tr('Mais complexo (polia e tambor)', 'More complex (pulley and drum)'), tr('Plantas não públicas: geometria reconstruída', 'Plans not public: reconstructed geometry')] },
  wheel: { era: tr('Moderno', 'Modern'), knobs: ['camStart', 'camEnd', 'slingLength', 'releaseDeg'],
    pro: [tr('Mesma ideia do MURLIN, sem polia', 'Same idea as the MURLIN, without the pulley'), tr('Compacto', 'Compact')], con: [tr('A queda fica limitada à altura do eixo', 'The drop is limited to the axle height')] },
  f2k: { era: tr('Moderno · The Hurl', 'Modern · The Hurl'), knobs: ['axleLift', 'rollerOffset', 'slingLength', 'releaseDeg'],
    pro: [tr('Queda extra do contrapeso', 'Extra counterweight drop'), tr('Alcance maior que o floating arm comum', 'Longer range than the ordinary floating arm')], con: [tr('O pouso das rodas no trilho custa eficiência (~12 pontos de η no padrão)', 'Landing the wheels on the track costs efficiency (~12 points of η by default)'), tr('Geometria do rolete reconstruída', 'Reconstructed roller geometry')] },
  fet: { era: tr('Moderno', 'Modern'), knobs: ['cwMass', 'longArm', 'slingLength', 'releaseDeg'],
    pro: [tr('Compacto', 'Compact'), tr('Sem a guia vertical do contrapeso', 'No vertical counterweight guide')], con: [tr('No real, mais sujeito a descarrilar', 'In reality, more prone to derailing')] },
  ka: { era: tr('Moderno', 'Modern'), knobs: ['cwMass', 'hingeLength', 'cockDeg', 'slingLength'],
    pro: [tr('Queda muito maior que a do articulado comum', 'Much larger drop than the ordinary hinged type'), tr('Pouco contrapeso joga longe', 'A small counterweight throws far')], con: [tr('Difícil de armar e de ajustar', 'Hard to cock and to tune')] },
  faka: { era: tr('Moderno', 'Modern'), knobs: ['cwMass', 'cockDeg', 'slingLength', 'releaseDeg'],
    pro: [tr('Queda do King Arthur com a eficiência do eixo flutuante', 'The King Arthur\'s drop with a floating axle\'s efficiency')], con: [tr('Nada absorve a energia que sobra: pode descarrilar se o ajuste errar', 'Nothing absorbs the leftover energy: it can derail if the tuning is off')] },
  spring: { era: tr('Experimental', 'Experimental'), knobs: ['springK', 'springRest', 'slingLength', 'releaseDeg'],
    pro: [tr('Leve e rápida: não acelera um contrapeso pesado', 'Light and fast: no heavy counterweight to accelerate')], con: [tr('Molas reais têm massa, cansam e quebram', 'Real springs have mass, fatigue and break')] },
  fiffer: { era: '2010 (Punkin Chunkin)', knobs: ['cwMass', 'slingLength', 'releaseDeg', 'projMass'],
    pro: [tr('Transmissão sempre aberta: sem ponto morto no curso', 'Transmission always open: no dead point in the stroke'), tr('Contrapeso gigante cai só 5 pés e ainda lança ~600 m', 'A giant counterweight falls only 5 ft and still throws ~600 m')], con: [tr('Geometria fixa e precisa: pino e elos têm de bater na tesoura', 'Fixed, precise geometry: pin and links must match the scissor'), tr('Pesado e difícil de transportar (contrapeso de 2 t)', 'Heavy and hard to transport (2 t counterweight)')] },
};
$('models').innerHTML = KIND_IDS.map((k) => {
  const n = NOTES[k];
  const li = (a: string[]) => a.map((t) => `<li>${t}</li>`).join('');
  return `<article class="model" id="m-${k}">
    <header><h2>${KINDS[k].label}</h2><span class="chip">${n.era}</span></header>
    <div class="txt"><p>${KINDS[k].info}</p>
      <div class="pc"><div class="pro"><h3>${tr('Pontos fortes', 'Strengths')}</h3><ul>${li(n.pro)}</ul></div><div class="con"><h3>${tr('Limitações', 'Limitations')}</h3><ul>${li(n.con)}</ul></div></div>
      <a class="open" href="./lab.html?kind=${k}">${tr('Abrir o simulador', 'Open the simulator')}</a></div>
    <div class="fig"><div class="mini" data-kind="${k}" data-fields="${n.knobs.join(',')}" data-params='${JSON.stringify(KINDS[k].preset ?? {})}' data-chart></div></div>
  </article>`;
}).join('');

// --- one chapter at a time: #id opens a chapter, #m-kind a model in its chapter, a theme or nothing the index
const secs = [...document.querySelectorAll<HTMLElement>('.sec[id]')], titleOf = (id: string) => document.querySelector(`#${id} > h1`)!.textContent!;
const ALL = `<a href="#">${tr('Todos os temas', 'All topics')}</a>`;
const chapters = [...document.querySelectorAll<HTMLAnchorElement>('.chapters li a')].map((a) => a.hash.slice(1));
for (const id of chapters) document.querySelector(`.chapters a[href="#${id}"] strong`)!.textContent = titleOf(id);
$('toc').innerHTML = ALL + [...document.querySelectorAll('.chapters section')].map((s) => `<b>${s.querySelector('h2')!.textContent}</b>` + [...s.querySelectorAll<HTMLAnchorElement>('li a')].map((a) =>
  `<a href="${a.hash}">${titleOf(a.hash.slice(1))}</a>` + (a.hash === '#modelos' ? `<div class="sub" hidden>${KIND_IDS.map((k) => `<a href="#m-${k}">${KINDS[k].label}</a>`).join('')}</div>` : '')).join('')).join('');
chapters.forEach((id, i) => $(id).insertAdjacentHTML('beforeend', `<p class="next full">${chapters[i + 1] ? `<a class="btn" href="#${chapters[i + 1]}">${tr('A seguir: {t}', 'Next: {t}', { t: titleOf(chapters[i + 1]) })}</a>` : ''}${ALL.replace('<a', '<a class="btn"')}</p>`));
const PAGE = document.title;
function route() {
  const id = location.hash.slice(1), goal = id ? document.getElementById(id) : null, sec = goal?.closest<HTMLElement>('.sec') ?? undefined;
  $('indice').hidden = !!sec;
  for (const s of secs) s.hidden = s !== sec;
  document.body.classList.toggle('reading', !!sec);
  document.title = sec ? `${titleOf(sec.id)} · ${PAGE}` : PAGE;
  $('toc').querySelectorAll('a').forEach((a) => (a.hash === (sec ? `#${id}` : '') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  $('toc').querySelector<HTMLElement>('.sub')!.hidden = sec?.id !== 'modelos';
  redraws.forEach((f) => f()); // the figures of a hidden chapter had no size to draw at
  if (goal && goal !== sec) goal.scrollIntoView();
  else scrollTo(0, 0);
}
addEventListener('hashchange', route);

// --- crosswind drift in 3D (section 10): no correction, release pin 25 cm off center, machine aimed 1°
{
  const cv = $<HTMLCanvasElement>('drift');
  lazy(cv, async () => {
    const winds = linspace(-8, 8, 9);
    const m = lift(build('hinged', defaultsFor('hinged')));
    // one shot at a time, yielding between them: 27 3D shots would otherwise freeze the page for seconds
    const drift = async (env: { pinOffset: number; aimDeg: number }) => {
      const out: number[] = [];
      for (const w of winds) {
        out.push(simulate3(apply3d(m, { windZ: w, ...env }), { afterRelease: 0, frameEvery: 1e9, dt: FAST_DT }).lateral);
        await new Promise((r) => setTimeout(r));
      }
      return out;
    };
    const spec: ChartSpec = { title: tr('Desvio lateral', 'Sideways drift'), unit: 'm', t: winds, xUnit: 'm/s', series: [
      { label: tr('sem correção', 'no correction'), color: '', values: await drift({ pinOffset: 0, aimDeg: 0 }) },
      { label: tr('pino a 25 cm', 'pin at 25 cm'), color: '', values: await drift({ pinOffset: 0.25, aimDeg: 0 }) },
      { label: tr('mira 1°', 'aim 1°'), color: '', values: await drift({ pinOffset: 0, aimDeg: 1 }) },
    ] };
    const draw = (x?: number) => {
      spec.series.forEach((s, i) => (s.color = css(`--series-${i + 1}`)));
      drawChart(cv, spec, x === undefined ? undefined : timeAt(cv, spec, x));
    };
    redraws.push(draw);
    draw();
    const slope = (spec.series[0].values.at(-1)! - spec.series[0].values[0]) / (winds.at(-1)! - winds[0]);
    $('drift-out').textContent = tr('Sem correção: {d} m de desvio por m/s de vento. Passe o mouse para ler os valores.', 'No correction: {d} m of drift per m/s of wind. Hover to read the values.', { d: br(slope, 2) });
    cv.addEventListener('mousemove', (e) => {
      draw(e.clientX);
      const t = timeAt(cv, spec, e.clientX);
      const i = Math.round(((t - winds[0]) / (winds.at(-1)! - winds[0])) * (winds.length - 1));
      $('drift-out').textContent = `${tr('Vento', 'Wind')} ${br(winds[i], 0)} m/s: ${spec.series.map((s) => `${s.label} ${br(s.values[i], 1)} m`).join(' · ')}`;
    });
    cv.addEventListener('mouseleave', () => draw());
  });
}

// --- the arm in four sizes: the same check the lab makes, at the worst moment of the shot
lazy($('arm'), () => {
  const cv = $<HTMLCanvasElement>('arm'), SIZES: [number, number][] = [[0.096, 0.096], [0.06, 0.16], [0.08, 0.16], [0.1, 0.2]], rho = barMat('euc-citriodora').rho;
  let pick = 0;
  const at = SIZES.map(([b, h]) => () => {
    const d = defaultsFor('hinged'), p = { ...d, armMass: rho * b * h * (d.longArm + d.shortArm) }, spec: Spec = { arm: { mat: 'euc-citriodora', shape: 'rect', b, h } };
    const m = build('hinged', p), r = simulate(m, { afterRelease: 0, loadEvery: 4 }), c = byPart(checksFor(m, r, spec)!.rupture).get('arm')!;
    const stress = new Map([...stressMap([{ m, r, t0: 0, spec }], 0, 'max', 'rupture')!].filter(([k]) => k === 'b:0'));
    return { m, r, fs: 1 / c.u, fail: c.u > 1 ? c.fail : undefined, stress, specs: presetSpecs(m, spec) };
  });
  const done: ReturnType<(typeof at)[number]>[] = [];
  const size = ([b, h]: [number, number]) => `${br(100 * b)} × ${br(100 * h)}`;
  const draw = () => {
    const o = (done[pick] ??= at[pick]());
    // every size at the moment the thinnest one snaps
    drawMachine(cv, o.m, o.r, (done[0] ??= at[0]()).fail!.t, { x0: -5.6, x1: 3.4, y0: -0.5, y1: 7.6 }, undefined, o.fail && { keys: new Set(), body: 0, x: o.fail.x }, o.specs, undefined, o.stress);
    $('arm-seg').innerHTML = SIZES.map((s, i) => `<button type="button" data-i="${i}" aria-pressed="${i === pick}">${size(s)}</button>`).join('');
    $('arm-out').className = statusOf(o.fs);
    $('arm-out').textContent = `${o.fs < 1 ? tr('Fator de segurança {n}: quebra.', 'Safety factor {n}: it breaks.', { n: br(o.fs, 2) }) : tr('Fator de segurança {n}: não quebra.', 'Safety factor {n}: it does not break.', { n: br(o.fs, 2) })} ${tr('Alcance de {r} m.', 'Range of {r} m.', { r: br(o.r.range, 0) })}`;
  };
  $('arm-seg').addEventListener('click', (e) => {
    const i = (e.target as HTMLElement).dataset.i;
    if (i) (pick = Number(i)), draw(), $('arm-seg').querySelector<HTMLElement>('[aria-pressed=true]')!.focus();
  });
  redraws.push(draw);
  draw();
});

// --- timeline (section 1)
const EVENTS = [
  [tr('séc. IV–III a.C.', '4th–3rd c. BC'), tr('Textos chineses descrevem a máquina de tração', 'Chinese texts describe the traction machine')],
  [tr('séc. VI', '6th c.'), tr('Chega ao Mediterrâneo (cercos bizantinos e ávaros)', 'It reaches the Mediterranean (Byzantine and Avar sieges)')],
  [tr('séc. XII', '12th c.'), tr('O contrapeso substitui a equipe', 'The counterweight replaces the crew')],
  ['~1187', tr('Tratado escrito para Saladino', 'Treatise written for Saladin')],
  ['1268–1273', tr('Xiangyang: trebuchets de contrapeso', 'Xiangyang: counterweight trebuchets')],
  ['1304', tr('Warwolf diante do Castelo de Stirling', 'Warwolf before Stirling Castle')],
  [tr('séc. XV', '15th c.'), tr('A pólvora aposenta a máquina', 'Gunpowder retires the machine')],
];
$('tl-svg').innerHTML = '<line class="th" x1="60" y1="24" x2="60" y2="336"/>' + EVENTS.map(([d, t], i) => {
  const y = 34 + i * 48;
  return `<circle class="${i === 2 ? 'ac' : 'dot'}" cx="60" cy="${y}" r="7"/><text x="84" y="${y - 2}" style="font-weight:600">${d}</text><text x="84" y="${y + 16}" class="m">${t}</text>`;
}).join('');

// --- diminishing returns of counterweight mass (section 2): v / v_queda = ρ·sqrt((μ−ρ)/(μ+ρ²))
{
  const cv = $<HTMLCanvasElement>('returns');
  const mu = linspace(5, 300, 150);
  const spec: ChartSpec = { title: tr('v / v_queda', 'v / v_drop'), unit: tr('adimensional', 'dimensionless'), t: mu, xUnit: 'M/m',
    series: [2, 4, 6].map((rho) => ({ label: `ρ = ${rho}`, color: '', values: mu.map((m) => (m > rho ? rho * Math.sqrt((m - rho) / (m + rho * rho)) : 0)) })) };
  const draw = (x?: number) => {
    spec.series.forEach((s, i) => (s.color = css(`--series-${i + 1}`)));
    drawChart(cv, spec, x === undefined ? undefined : timeAt(cv, spec, x));
  };
  redraws.push(draw);
  draw();
  cv.addEventListener('mousemove', (e) => {
    draw(e.clientX);
    const t = timeAt(cv, spec, e.clientX);
    const i = Math.round(((t - mu[0]) / (mu.at(-1)! - mu[0])) * (mu.length - 1));
    $('returns-out').textContent = `M/m = ${t.toFixed(0)}: ${spec.series.map((s) => `${s.label} → ${br(s.values[i], 2)}`).join(' · ')}`;
  });
  cv.addEventListener('mouseleave', () => draw());
}

// --- five frames of one real shot (section 3)
{
  const host = $('story');
  const p = defaults;
  const m = build('fixed', p);
  const r = simulate(m, { afterRelease: 0.6 });
  if (r.release) {
    const T = r.release.t;
    const R = p.longArm + p.slingLength + 1;
    const near = { x0: -R, x1: R, y0: -0.5, y1: p.pivotHeight + R };
    const far = { x0: -R, x1: 45, y0: -0.5, y1: 22 };
    const frames: [number, string, typeof near][] = [[0, tr('1. Armado', '1. Cocked'), near], [0.5 * T, tr('2. Arrasto na calha', '2. Drag along the trough'), near], [0.85 * T, tr('3. Giro da funda', '3. Sling swing'), near], [T, tr('4. Liberação', '4. Release'), near], [T + 0.5, tr('5. Voo', '5. Flight'), far]];
    host.innerHTML = frames.map(([, name]) => `<figure><canvas height="170" role="img" aria-label="${name}"></canvas><figcaption><b>${name}</b></figcaption></figure>`).join('');
    const cvs = host.querySelectorAll('canvas');
    const draw = () => frames.forEach(([t, , b], i) => drawMachine(cvs[i], m, r, t, b));
    redraws.push(draw);
    lazy(host, draw);
  }
}

// --- flight with and without air (section 5)
{
  const cv = $<HTMLCanvasElement>('air');
  const st: Record<string, number> = { v: 45, a: 45 };
  const ctl = [['v', tr('Velocidade de saída (m/s)', 'Exit speed (m/s)'), 10, 100], ['a', tr('Ângulo de saída (°)', 'Exit angle (°)'), 10, 70]] as const;
  $('air-ctl').innerHTML = ctl.map(([k, l, min, max]) => `<label><span>${l}</span><output>${st[k]}</output><input type="range" aria-label="${l}" data-k="${k}" min="${min}" max="${max}" step="1" value="${st[k]}"></label>`).join('');
  const rad = 0.1, mass = 10;
  const kDrag = (0.5 * 1.225 * 0.47 * Math.PI * rad * rad) / mass;
  const draw = () => {
    const th = (st.a * Math.PI) / 180;
    const v: [number, number] = [st.v * Math.cos(th), st.v * Math.sin(th)];
    const air = fly([0, 0], v, kDrag);
    const tVac = (2 * v[1]) / G;
    const vac = linspace(0, tVac, 80).map((t): [number, number] => [v[0] * t, v[1] * t - 0.5 * G * t * t]);
    const range = v[0] * tVac;
    const top = (v[1] * v[1]) / (2 * G);
    const { g, w, h } = fitCanvas(cv);
    const P = view(w, h, { x0: -range * 0.04, x1: range * 1.06, y0: -top * 0.12, y1: top * 1.25 }).P;
    g.clearRect(0, 0, w, h);
    g.strokeStyle = css('--muted');
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(...P([-range * 0.04, 0])); g.lineTo(...P([range * 1.06, 0])); g.stroke();
    g.setLineDash([6, 5]);
    g.beginPath(); vac.forEach((q, i) => (i ? g.lineTo(...P(q)) : g.moveTo(...P(q)))); g.stroke();
    g.setLineDash([]);
    g.strokeStyle = css('--accent');
    g.lineWidth = 2.5;
    g.beginPath(); air.path.forEach((q, i) => (i % 5 === 0 || i === air.path.length - 1) && (i ? g.lineTo(...P(q)) : g.moveTo(...P(q)))); g.stroke();
    g.fillStyle = css('--ink');
    g.font = '12px ' + FONT;
    g.textAlign = 'center';
    g.fillText(`${br(range, 0)} m`, P([range, 0])[0], P([0, 0])[1] + 16);
    g.fillText(`${br(air.range, 0)} m`, P([air.range, 0])[0], P([0, 0])[1] - 8);
    $('air-out').innerHTML = tr('Sem ar <b>{v} m</b> · com ar <b>{a} m</b> (o ar tira <b>{p}%</b>)', 'No air <b>{v} m</b> · with air <b>{a} m</b> (air takes <b>{p}%</b>)', { v: br(range, 0), a: br(air.range, 0), p: br(100 * (1 - air.range / range), 0) });
  };
  $('air-ctl').addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    st[el.dataset.k!] = Number(el.value);
    el.previousElementSibling!.textContent = el.value;
    draw();
  });
  redraws.push(draw);
  draw();
}

// --- sling × release-angle map (section 8): 81 real simulations, run when scrolled into view
{
  const cv = $<HTMLCanvasElement>('heat');
  lazy(cv, async () => {
    const xs = linspace(3, 6.5, 9); // stops before the 7.5 m collapse, which would swamp the color scale
    const ys = linspace(28, 52, 9);
    const z: number[][] = [];
    for (const y of ys) {
      z.push(xs.map((x) => evaluate('fixed', { ...defaults, slingLength: x, releaseDeg: y }, 'range')));
      await new Promise((r) => setTimeout(r)); // keep the page responsive between rows
    }
    const spec: HeatSpec = { title: tr('Alcance', 'Range'), unit: 'm', xs, ys, z, xLabel: tr('Funda (m)', 'Sling (m)'), yLabel: tr('Ângulo de liberação (°)', 'Release angle (°)'), current: [defaults.slingLength, defaults.releaseDeg] };
    let hover: [number, number] | undefined;
    const draw = () => drawHeatmap(cv, spec, hover);
    redraws.push(draw);
    draw();
    const best = z.flat().reduce((a, b) => Math.max(a, b));
    const bj = z.findIndex((row) => row.includes(best));
    $('heat-out').innerHTML = tr('Melhor célula: <b>{r} m</b> com funda de {f} m e ângulo de {g}°. Passe o mouse para ler outras células.', 'Best cell: <b>{r} m</b> with a {f} m sling and a {g}° angle. Hover to read other cells.', { r: br(best, 0), f: br(xs[z[bj].indexOf(best)], 1), g: br(ys[bj], 0) });
    cv.addEventListener('mousemove', (e) => ((hover = heatCell(cv, spec, e.clientX, e.clientY)), draw()));
    cv.addEventListener('mouseleave', () => ((hover = undefined), draw()));
  });
}

// --- ranking of every model at its lab default (section 9)
lazy($('rank'), () => setTimeout(() => {
  const rows = KIND_IDS.flatMap((k) => {
    try {
      const m = build(k, defaultsFor(k));
      const r = simulate(m, { afterRelease: 0, frameEvery: 1e9, dt: FAST_DT });
      return r.error ? [] : [{ k, range: r.range, eff: r.efficiency, axle: r.peakForce[m.axle] }];
    } catch {
      return [];
    }
  }).sort((a, b) => b.range - a.range);
  const max = rows[0]?.range ?? 1;
  $('rank').innerHTML = rows.map((r) => `<div class="bar"><span><a href="#m-${r.k}">${KINDS[r.k].label}</a></span>
    <div class="track"><div style="width:${(100 * r.range) / max}%"></div></div>
    <span>${br(r.range, 0)} m · η ${br(100 * r.eff, 0)}% · ${AXLE} ${br(r.axle / 1000, 1)} kN</span></div>`).join('');
}));

// before the pages open: a figure sizes itself to a visible box
document.querySelectorAll<HTMLElement>('.mini').forEach(mini);
document.querySelectorAll<HTMLElement>('.compare').forEach(compare);
sizeCanvases(); // after .mini built its canvases
route();
