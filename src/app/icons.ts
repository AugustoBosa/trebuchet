// The interface's icons, drawn once in the page and used by reference.
export const SYMBOLS: Record<string, string> = {
  info: '<circle cx="8" cy="8" r="6.5"/><path d="M8 7.2V11.5M8 4.6v.1"/>',
  x: '<path d="M4 4l8 8M12 4l-8 8"/>',
  undo: '<path d="M5.5 3.5L2.5 6.5l3 3"/><path d="M2.5 6.5h7a4 4 0 010 8H7"/>',
  redo: '<path d="M10.5 3.5l3 3-3 3"/><path d="M13.5 6.5h-7a4 4 0 000 8H9"/>',
  play: '<path d="M5 3l8 5-8 5z"/>',
  pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>',
  prev: '<path d="M11 3.5L6 8l5 4.5M4 3.5v9"/>',
  next: '<path d="M5 3.5L10 8l-5 4.5M12 3.5v9"/>',
  cube: '<path d="M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8z"/><path d="M2.5 4.8L8 8l5.5-3.2M8 8v6.2"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>',
  fit: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  file: '<path d="M4 1.8h5l3.2 3.2v9.2H4z"/><path d="M9 1.8V5h3.2"/>',
  eye: '<path d="M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  'eye-off': '<path d="M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8z"/><path d="M3 13.5L13 2.5"/>',
  left: '<rect x="1.8" y="2.5" width="12.4" height="11" rx="1.5"/><path d="M6 2.5v11"/>',
  right: '<rect x="1.8" y="2.5" width="12.4" height="11" rx="1.5"/><path d="M10 2.5v11"/>',
};
export const icon = (n: string) => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;
