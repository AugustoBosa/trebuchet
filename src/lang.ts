// Seletor de idioma com bandeiras em SVG (sem dependência), usado nas duas páginas. Trocar grava e recarrega.
import { bcp47, IDIOMAS, idioma, idiomaNaoSuportado, tr, trocarIdioma, type Idioma } from './i18n';

const stripes = (dir: 'v' | 'h', colors: string[]) => colors.map((c, i) => dir === 'v'
  ? `<rect x="${(i * 30) / colors.length}" width="${30 / colors.length}" height="20" fill="${c}"/>`
  : `<rect y="${(i * 20) / colors.length}" width="30" height="${20 / colors.length}" fill="${c}"/>`).join('');
const FLAGS: Record<Idioma, string> = {
  pt: '<rect width="30" height="20" fill="#009c3b"/><path d="M15 2.5 27 10 15 17.5 3 10z" fill="#ffdf00"/><circle cx="15" cy="10" r="4.6" fill="#002776"/>',
  en: `${stripes('h', Array.from({ length: 13 }, (_, i) => (i % 2 ? '#fff' : '#b22234')))}<rect width="13" height="10.8" fill="#3c3b6e"/>`,
  es: '<rect width="30" height="20" fill="#aa151b"/><rect y="5" width="30" height="10" fill="#f1bf00"/>',
  fr: stripes('v', ['#002395', '#fff', '#ed2939']),
  de: stripes('h', ['#000', '#dd0000', '#ffce00']),
  it: stripes('v', ['#009246', '#fff', '#ce2b37']),
};
const flag = (c: Idioma) => `<svg viewBox="0 0 30 20" aria-hidden="true">${FLAGS[c]}</svg>`;

export function mountLang(host: HTMLElement) {
  document.documentElement.lang = bcp47;
  const box = document.createElement('details');
  box.className = 'lang';
  const name = IDIOMAS.find((i) => i.codigo === idioma)!.nome;
  box.innerHTML = `<summary aria-label="${idioma.toUpperCase()}: ${tr('Idioma', 'Language')}, ${name}">${flag(idioma)}<span>${idioma.toUpperCase()}</span></summary>
    <ul>${IDIOMAS.map((i) => `<li><button type="button" lang="${i.bcp47}" data-lang="${i.codigo}"${i.codigo === idioma ? ' aria-current="true"' : ''}>${flag(i.codigo)}${i.nome}</button></li>`).join('')}</ul>`;
  host.replaceWith(box);
  box.addEventListener('click', (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>('[data-lang]')?.dataset.lang as Idioma | undefined;
    if (c === idioma) box.open = false;
    else if (c) trocarIdioma(c);
  });
  box.addEventListener('keydown', (e) => e.key === 'Escape' && ((box.open = false), box.querySelector('summary')!.focus()));
  addEventListener('pointerdown', (e) => !box.contains(e.target as Node) && (box.open = false));
  if (idiomaNaoSuportado) box.classList.add('pulse'), setTimeout(() => box.classList.remove('pulse'), 8000); // browser in another language: point at the picker
}
