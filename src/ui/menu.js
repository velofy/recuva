// A button with a small panel under it, which closes by itself when the person looks elsewhere.
import { arrows, h } from './core.js';

/** Gives the button. `make` builds what the panel shows, each time that it opens. */
export function menu(button, make) {
  const panel = h('div', { class: 'menu', popover: 'auto', onkeydown: e => arrows(e, 'input, button') });
  const wrap = h('div', { class: 'menu-of' }, button, panel);
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  let closed = 0;
  button.addEventListener('click', () => {
    // The press that closed the panel is this click too.
    if (Date.now() - closed < 200) return;
    panel.replaceChildren(make());
    panel.showPopover();
    const b = button.getBoundingClientRect();
    const w = panel.offsetWidth;
    panel.style.top = `${Math.min(b.bottom + 4, innerHeight - panel.offsetHeight - 8)}px`;
    panel.style.left = `${Math.max(8, Math.min(b.left, innerWidth - w - 8))}px`;
    (panel.querySelector('input:checked') || panel.querySelector('input, button'))?.focus();
  });
  panel.addEventListener('toggle', e => {
    button.setAttribute('aria-expanded', String(e.newState === 'open'));
    if (e.newState === 'closed') {
      closed = Date.now();
      if (panel.contains(document.activeElement) || document.activeElement === document.body) button.focus();
    }
  });
  return wrap;
}
