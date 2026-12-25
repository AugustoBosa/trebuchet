// The drawing sheet's dialog: paper, author, preview, SVG and printing (the browser's print window also saves PDF).
import { tr } from '../i18n';
import { PAPER, sheet, type Paper, type SheetInput } from '../sheet';
import { download } from '../storage';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const AUTHOR = 'trebuchet.author';

export function mountSheet(input: () => Omit<SheetInput, 'paper' | 'author'> | undefined) {
  const dlg = $<HTMLDialogElement>('sheet-dlg'), paper = $<HTMLSelectElement>('sheet-paper'), author = $<HTMLInputElement>('sheet-author'), img = $<HTMLImageElement>('sheet-img');
  let svg = '', name = '';
  try { author.value = localStorage.getItem(AUTHOR) ?? ''; } catch { /* storage unavailable */ }
  const draw = () => {
    const o = input();
    if (!o) return false;
    const s = sheet({ ...o, author: author.value.trim(), paper: paper.value as Paper });
    (svg = s.svg), (name = o.name);
    URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    img.alt = tr('Prancha {papel} na escala 1:{n}', '{papel} sheet at scale 1:{n}', { papel: paper.value, n: s.scale });
    return true;
  };
  paper.addEventListener('change', draw);
  author.addEventListener('change', () => {
    try { localStorage.setItem(AUTHOR, author.value.trim().slice(0, 60)); } catch { /* storage unavailable */ }
    draw();
  });
  author.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), author.blur())); // Enter would press the form's close button
  $('sheet-svg').addEventListener('click', () => download(`${name} - ${tr('prancha', 'sheet')} ${paper.value}.svg`, svg, 'image/svg+xml'));
  $('sheet-print').addEventListener('click', () => {
    const { w, h } = PAPER[paper.value as Paper], frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
    frame.title = tr('Impressão', 'Printing');
    frame.srcdoc = `<!doctype html><title></title><style>@page{size:${w}mm ${h}mm;margin:0}body{margin:0}svg{display:block;width:${w}mm;height:${h - 0.5}mm}</style>${svg}`; // half a millimeter less: a full page would spill a blank one
    frame.onload = () => {
      frame.contentDocument!.title = name;
      frame.contentWindow!.addEventListener('afterprint', () => frame.remove());
      frame.contentWindow!.print();
    };
    document.body.append(frame);
  });
  return () => draw() && dlg.showModal();
}
