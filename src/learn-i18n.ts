// The article's text: Portuguese lives in learn.html, the other languages in locales/learn, one phrase per data-t
// (data-ta: an aria-label). Inline formulas travel as {0}, {1}… and are put back untouched.
import { idioma, tr, type Idioma } from './i18n';

export const LEARN: Record<Exclude<Idioma, 'pt'>, () => Promise<{ default: Record<string, string> }>> = {
  en: () => import('./locales/learn/en'),
  es: () => import('./locales/learn/es'),
  fr: () => import('./locales/learn/fr'),
  de: () => import('./locales/learn/de'),
  it: () => import('./locales/learn/it'),
};

export async function translatePage() {
  if (idioma !== 'pt') {
    try {
      const { default: text } = await LEARN[idioma]();
      document.title = tr('Guia do Laboratório de Trebuchets', 'Trebuchet Lab Guide');
      document.querySelectorAll<HTMLElement>('[data-ta]').forEach((el) => el.setAttribute('aria-label', text[el.dataset.ta!]));
      document.querySelectorAll<HTMLElement>('[data-t]').forEach((el) => {
        const math = [...el.querySelectorAll('.itex')].map((x) => x.outerHTML);
        el.innerHTML = text[el.dataset.t!].replace(/\{(\d+)\}/g, (_, i) => math[i]);
      });
    } catch {
      /* the text did not load (offline): the Portuguese original stays */
    }
  }
  document.documentElement.classList.remove('swap');
}
