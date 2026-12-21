// What stays on every screen: the bar at the top.
import { button, dialog, h, icon, keep, onGone, paint, post, settings, tool } from './core.js';

/** What the engine says about itself and the system. */
export const state = {};

const where = h('nav', { class: 'where grow', 'aria-label': 'Place' });
const main = h('main', { id: 'main' });

const THEMES = { auto: 'Theme: as the system', light: 'Theme: light', dark: 'Theme: dark' };
const THEME_ICONS = { auto: 'auto', light: 'sun', dark: 'moon' };

function themeButton() {
  const b = tool(THEME_ICONS[settings.theme], THEMES[settings.theme], {
    onclick() {
      const all = Object.keys(THEMES);
      keep({ theme: all[(all.indexOf(settings.theme) + 1) % all.length] });
      paint();
      const next = themeButton();
      b.replaceWith(next);
      next.focus();
    },
  });
  return b;
}

/** Shows a screen. `path` names the places above it, each with what a click on it does. */
export function show(screen, path = []) {
  where.replaceChildren(...path.flatMap(([name, go]) => [
    icon('right'),
    go ? h('button', { type: 'button', class: 'plain', onclick: go }, name) : h('span', { class: 'cut' }, name),
  ]));
  main.replaceChildren(screen);
}

const over = words => document.getElementById('app').replaceChildren(h('div', { class: 'empty grow' }, icon('power'), h('h2', null, 'Recuva has stopped'), h('p', null, words)));
onGone(() => over('Its engine doesn’t answer any more. Nothing on the disk was changed. Start Recuva again to go on.'));

/** In a browser, closing the page leaves the engine running, maybe as an administrator. */
function quit() {
  const d = dialog('Quit Recuva', 'small',
    h('header', null, h('h2', null, 'Quit Recuva?')),
    h('p', { class: 'text' }, 'Results that were not recovered are lost. Finding them again needs another scan.'),
    h('footer', null, h('div', { class: 'grow' }), button('Cancel', { onclick: () => d.close() }), button('Quit', {
      class: 'primary',
      async onclick() {
        onGone(null);
        await post('quit').catch(() => {});
        d.close();
        over('You can close this page.');
      },
    })));
}

/** Adds the buttons that depend on how the engine was started. */
export function ready() {
  if (!state.child) document.getElementById('bar').append(tool('power', 'Quit Recuva', { onclick: quit }));
}

document.getElementById('app').append(
  h('header', { id: 'bar' },
    h('img', { class: 'mark light', src: '/logo.svg', alt: '' }),
    h('img', { class: 'mark dark', src: '/logo-dark.svg', alt: '' }),
    h('span', { class: 'name' }, 'Recuva'),
    where,
    themeButton()),
  main);
