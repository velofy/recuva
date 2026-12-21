// The first screen: which disk to look at, and how.
import { box, button, get, h, icon, post, say, size, span, tool, typeset } from './core.js';
import { pick } from './files.js';
import { results } from './results.js';
import { show, state } from './shell.js';

// Volumes that a Mac makes for itself. Nobody keeps files in them.
const OWN = /^(Preboot|Recovery|Update|VM|xART|Hardware|iSCPreboot)$/;

/** Groups what the engine lists by physical disk. Each source has what a scan needs. */
function group(all) {
  const inside = d => all.filter(x => x.parent === d.path);
  return all.filter(d => d.kind === 'disk').map(disk => {
    const parts = inside(disk).map(part => {
      // On a Mac, a partition can hold a container, which holds the volumes that have names.
      const box = all.find(x => x.kind === 'container' && x.parent === part.path);
      const held = box ? inside(box) : [part];
      // A snapshot of a volume isn't another one. The system's Data volume is a part of the one before it.
      const named = held.filter(v => !/s\d+s\d+$/.test(v.path) && !OWN.test(v.name) && v.mount !== '/System/Volumes/Data');
      const first = named[0];
      const mount = held.find(v => v.mount === '/') || named.find(v => v.mount && !v.mount.startsWith('/System/'));
      const bare = !box && !part.fs && !part.mount;
      return {
        path: (box || part).path,
        name: first && !bare ? named.map(v => v.name).join(', ') : `Partition ${part.path.match(/\d+$/)?.[0] || ''}`,
        fs: box ? 'APFS' : part.fs,
        mount: mount?.mount || '',
        size: part.size,
        disk,
        small: box ? !first : bare && part.size < 8e9 && inside(disk).length > 1,
      };
    });
    return { disk, parts, whole: { path: disk.path, name: 'Whole disk', fs: disk.fs, mount: disk.mount, size: disk.size, disk, whole: true } };
  }).sort((a, b) => mounted(a.disk) - mounted(b.disk) || b.disk.removable - a.disk.removable);
}

const title = d => d.model || d.name;
const mounted = d => d.model === 'Disk Image';
const what = d => (mounted(d) ? 'Open disk image' : `${d.removable ? 'External' : 'Internal'} ${d.ssd ? 'SSD' : 'disk'}`);

/** How long reading all of it may take. It is a guess from the kind of drive. */
function guess(s) {
  if (s.image) return s.size / 2e9;
  return s.size / (s.disk.removable ? 1.2e8 : s.disk.ssd ? 2e9 : 1.5e8);
}

export async function sources() {
  let chosen = null;
  let deep = true;
  let everywhere = false;
  const opened = new Set();
  const images = [];
  const list = h('div', { class: 'list' });
  const setup = h('aside', { id: 'setup', 'aria-label': 'Scan' });
  show(h('div', { id: 'sources' }, list, setup));

  const back = h('div', { class: 'notice', hidden: true });
  const rights = !state.elevated && h('div', { class: 'notice' }, icon('lock'), h('div', null,
    h('b', null, 'Recuva can’t read disks yet. '), state.hint, ' Until then you can open a disk image.'));

  const head = h('div', { class: 'top' },
    h('div', { class: 'grow' },
      h('h1', null, 'Where were your files?'),
      h('p', { class: 'muted' }, 'Recuva only reads this disk. It never writes to it.')),
    tool('refresh', 'Look for disks again', { onclick: load }),
    button('Open disk image…', { onclick: image }, 'image-file'));

  function choose(s) {
    chosen = s;
    draw();
  }

  async function image() {
    const file = await pick();
    if (!file) return;
    const s = { ...file, image: true, disk: { model: 'Disk image', ssd: false, trim: false } };
    if (!images.some(i => i.path === s.path)) images.push(s);
    choose(s);
  }

  function source(s) {
    return h('label', { class: `source${chosen?.path === s.path ? ' chosen' : ''}` },
      box('radio', { name: 'source', checked: chosen?.path === s.path, onchange: () => choose(s) }),
      h('span', { class: 'grow cut' }, s.name),
      s.mount && h('span', { class: 'mount cut' }, s.mount),
      h('span', { class: 'fs cut' }, s.fs),
      h('span', { class: 'size num' }, size(s.size)));
  }

  function disk({ disk: d, parts, whole }) {
    const small = parts.filter(p => p.small);
    const open = opened.has(d.path);
    return h('section', { class: 'disk', 'aria-label': title(d) },
      h('header', null,
        icon(d.removable ? 'external' : d.ssd ? 'chip' : 'disk'),
        h('div', { class: 'grow' },
          h('h2', { class: 'cut' }, title(d)),
          h('div', { class: 'kind' }, what(d), d.trim && h('span', { class: 'badge', title: 'The drive erases the space of deleted files' }, 'TRIM on'))),
        h('span', { class: 'num' }, size(d.size))),
      parts.length > 0 && h('div', { class: 'strip', 'aria-hidden': 'true' }, parts.map(p => {
        const e = h('div', { class: chosen && (chosen.path === p.path || chosen.path === d.path) ? 'chosen' : '', title: p.name, onclick: () => choose(p) });
        e.style.flexGrow = p.size / d.size;
        return e;
      })),
      source(whole),
      parts.filter(p => !p.small || open).map(source),
      small.length > 0 && !open && button(small.length === 1 ? 'Show 1 system partition' : `Show ${small.length} system partitions`,
        { class: 'fold', onclick() { opened.add(d.path); draw(); } }, 'right'));
  }

  const opens = () => images.length > 0 && h('section', { class: 'disk', 'aria-label': 'Disk images' },
    h('header', null, icon('image-file'), h('div', { class: 'grow' }, h('h2', null, 'Disk images'))),
    images.map(source));

  function mode(isDeep, name, line, more) {
    return h('div', { class: 'mode' },
      box('radio', { name: 'mode', id: `mode-${isDeep}`, checked: deep === isDeep, onchange() { deep = isDeep; drawSetup(); } }),
      h('div', null, h('label', { for: `mode-${isDeep}` }, h('b', null, name), h('p', null, line)), more));
  }

  function drawSetup() {
    const s = chosen;
    if (!s) {
      setup.replaceChildren(h('div', { class: 'empty grow' }, icon('disk'), h('h2', null, 'Nothing chosen'), h('p', null, 'Choose the disk or partition that had your files, or open an image of one.')));
      return;
    }
    const focus = document.activeElement?.id;
    const problem = h('div', { hidden: true, class: 'notice alarm', role: 'alert' });
    const start = button('Start scan', {
      class: 'primary',
      async onclick() {
        start.disabled = true;
        problem.hidden = true;
        try {
          const name = s.whole ? title(s.disk) : s.name;
          await post('scan', { source: s.path, name, deep, everywhere: deep && everywhere });
          results();
        } catch (e) {
          problem.replaceChildren(icon('warn'), h('div', null, e.message));
          problem.hidden = false;
          start.disabled = false;
        }
      },
    });
    setup.replaceChildren(
      h('div', { class: 'body' },
        h('div', null,
          h('h2', null, s.whole ? title(s.disk) : s.name),
          h('dl', { class: 'facts' },
            h('dt', null, 'Size'), h('dd', null, size(s.size)),
            s.fs && [h('dt', null, 'File system'), h('dd', null, s.fs)],
            !s.image && [h('dt', null, 'On'), h('dd', null, s.whole ? what(s.disk) : title(s.disk))],
            h('dt', null, 'Path'), h('dd', { class: 'mono' }, s.path))),
        s.disk.trim && h('div', { class: 'notice' }, icon('info'), h('div', null,
          h('b', null, 'Expect few results. '), 'This SSD uses TRIM: it erases the space of deleted files soon after you delete them.')),
        h('fieldset', { class: 'modes' },
          h('legend', null, h('h3', null, 'How to look')),
          mode(false, 'Quick scan', 'Reads the file system’s records. Finds files that were deleted a short time ago, in seconds.'),
          mode(true, 'Deep scan', `Reads every sector too. Finds files after a format or damage. Takes at least ${span(guess(s))}.`,
            deep && h('label', { class: 'also' }, box('checkbox', { checked: everywhere, onchange() { everywhere = this.checked; } }), h('span', null, 'Also look inside files that aren’t deleted'))))),
      h('div', { class: 'go' }, problem, start));
    if (focus) document.getElementById(focus)?.focus();
  }

  let groups = null;
  function draw() {
    const focus = document.activeElement?.closest('.source') && chosen?.path;
    const top = list.scrollTop;
    list.replaceChildren(head, back, rights || '', opens() || '', ...(groups
      ? groups.length ? groups.map(disk) : [h('div', { class: 'empty' }, icon('disk'), h('h2', null, 'No disks found'), h('p', null, 'Connect the disk and look again, or open an image of it.'))]
      : [h('div', { class: 'empty' }, h('p', null, 'Looking for disks…'))]));
    list.scrollTop = top;
    if (focus) list.querySelector('.source.chosen input')?.focus();
    drawSetup();
  }

  async function load() {
    draw();
    groups = group(await get('devices'));
    say(`${groups.length} disks`);
    draw();
  }
  const last = await get('status');
  if (last.scan) {
    back.replaceChildren(icon('search'), h('div', { class: 'grow' }, h('b', null, last.name), last.finished ? ' was scanned. Its results are still here.' : ' is still being scanned.'), button('Show results', { onclick: results }));
    back.hidden = false;
  }
  await load();
}
