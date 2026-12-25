// The shot's clock: play, pause, scrub, step, speed, and marks for what happened when.
import { tr } from '../i18n';
import { br } from '../labels';
import { icon } from './icons';

export interface Mark { t: number; label: string; bad?: boolean }
const STEP = 0.01; // s, one press of the step buttons

export function createTimeline(o: { draw: (t: number) => void; onPlay?: () => void }) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const slider = $<HTMLInputElement>('time'), speed = $<HTMLSelectElement>('speed'), marks = $('marks'), play = $<HTMLButtonElement>('play');
  let end = 0, t = 0, raf = 0;

  const face = (on: boolean) => {
    if (play.dataset.on === String(on)) return;
    play.dataset.on = String(on);
    play.innerHTML = icon(on ? 'pause' : 'play');
    play.setAttribute('aria-label', on ? tr('Pausar (Espaço)', 'Pause (Space)') : tr('Reproduzir (Espaço)', 'Play (Space)'));
  };
  function seek(next: number) {
    t = Math.max(0, Math.min(end, next));
    slider.value = String(t);
    $('clock').textContent = `${br(t, 2)} s`;
    slider.setAttribute('aria-valuetext', `${br(t, 2)} s`);
    o.draw(t);
  }
  const pause = () => (cancelAnimationFrame(raf), (raf = 0), face(false));
  function start(from = t >= end ? 0 : t) {
    if (!end) return;
    pause();
    o.onPlay?.();
    seek(from);
    face(true);
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.max(0, now - last) / 1000; // rAF time can precede start
      last = now;
      seek(t + dt * Number(speed.value));
      if (t < end) raf = requestAnimationFrame(tick);
      else pause();
    };
    raf = requestAnimationFrame(tick);
  }
  slider.addEventListener('input', () => (pause(), o.onPlay?.(), seek(Number(slider.value))));
  marks.addEventListener('click', (e) => {
    const at = (e.target as HTMLElement).dataset.t;
    if (at) pause(), o.onPlay?.(), seek(Number(at));
  });
  face(false);

  return {
    // a new shot: its length and marks; the clock goes back to 0, stopped
    set(length: number, list: Mark[]) {
      pause();
      end = length;
      t = 0;
      slider.max = String(length || 1);
      slider.value = '0';
      slider.disabled = play.disabled = !length;
      $('clock').textContent = `${br(0, 2)} s`;
      marks.innerHTML = list.map((m) => {
        const x = (100 * m.t) / (length || 1);
        return `<button type="button" data-t="${m.t}" class="${m.bad ? 'bad' : ''}${x > 92 ? ' end' : ''}" style="left:${x}%" title="${br(m.t, 2)} s">${m.label}</button>`;
      }).join('');
    },
    start, pause, seek,
    toggle: () => (raf ? pause() : start()),
    step: (n: number) => (pause(), o.onPlay?.(), seek(t + n * STEP)),
    get t() { return t; },
    get playing() { return raf !== 0; },
  };
}
