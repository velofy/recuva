// The results, which can be used while the scan runs: folders and filters on the left, the
// files in the middle, and the one that is looked at on the right.
import { box, button, count, day, files, get, GROUP, h, icon, keep, later, ORIGIN, post, say, settings, size, span, tool, took, typeset } from './core.js';
import { Inspector } from './inspector.js';
import { COLUMNS, List } from './list.js';
import { menu } from './menu.js';
import { recover } from './recover.js';
import { show } from './shell.js';
import { sources } from './sources.js';
import { forget } from './thumbs.js';

const STAGES = {
  waiting: 'Starting', volumes: 'Reading the partition table', records: 'Reading file records', sweep: 'Reading every sector',
  'lost-records': 'Following lost records', rebuild: 'Rebuilding files from their content', done: 'Scan complete', stopped: 'Scan stopped',
};
const HEALTHS = [['good', 'Good', 'Whole, as far as can be told'], ['partial', 'Partial', 'Some of it is missing'], ['poor', 'Poor', 'Its content is gone']];
const ORIGINS = [
  ['deleted', ORIGIN.deleted, 'The file system still describes it'], ['lost', ORIGIN.lost, 'From a folder or file system that is gone, such as after a format'],
  ['carved', ORIGIN.carved, 'Found by its content. Its name and folder are lost.'], ['live', ORIGIN.live, 'These files are still on the disk'],
];
const SIZES = [['Any size', 0, 0], ['Under 100 KB', 0, 1e5], ['100 KB to 1 MB', 1e5, 1e6], ['1 to 10 MB', 1e6, 1e7], ['10 to 100 MB', 1e7, 1e8], ['100 MB to 1 GB', 1e8, 1e9], ['Over 1 GB', 1e9, 0]];
const START = () => ({ group: '', folder: 0, health: new Set(['good', 'partial', 'unknown']), origin: new Set(['deleted', 'lost', 'carved']), ext: new Set(), q: '', min: 0, max: 0, after: '', before: '', system: false });

let running = null;

export async function results() {
  running?.();
  let over = false;
  running = () => { over = true; };
  forget();

  let f = START();
  let status = await get('status');
  let answer = null;
  let tree = { 0: [] };
  const open = new Set([0]);

  // The query

  function params() {
    const p = new URLSearchParams({ scan: status.scan, health: [...f.health].join(), origin: [...f.origin].join(), sort: settings.sort });
    if (settings.down) p.set('down', 1);
    if (f.system) p.set('system', 1);
    if (f.group) p.set('group', f.group);
    if (f.folder) p.set('folder', f.folder);
    if (f.ext.size) p.set('ext', [...f.ext].join());
    if (f.q) p.set('q', f.q);
    if (f.min) p.set('min', f.min);
    if (f.max) p.set('max', f.max);
    // A day is what the person sees, so it starts and ends at their midnight.
    if (f.after) p.set('after', Math.floor(new Date(`${f.after}T00:00:00`) / 1000));
    if (f.before) p.set('before', Math.floor(new Date(`${f.before}T23:59:59`) / 1000));
    // Nothing ticked means nothing to show. The engine would take an empty list as all.
    if (!f.health.size) p.set('health', 'none');
    if (!f.origin.size) p.set('origin', 'none');
    return p;
  }

  const again = () => { list.reload().catch(() => {}); branches(); draw(); };

  // The scan, along the top

  const title = h('h2', { class: 'cut' });
  const line = h('p', { class: 'muted cut' });
  const map = h('canvas', { class: 'map', role: 'img' });
  const controls = h('div', { class: 'controls' });
  const bar = h('div', { class: 'track', hidden: true }, h('div'));
  const scan = h('section', { id: 'scan', 'aria-label': 'Scan' }, h('div', { class: 'what' }, title, line), map, controls, bar);

  function drawScan() {
    const s = status;
    const part = s.total ? Math.min(1, s.done / s.total) : 0;
    title.textContent = s.paused ? 'Paused' : STAGES[s.stage] || s.stage;
    const found = Object.values(s.groups).reduce((a, b) => a + b, 0);
    line.textContent = s.finished
      ? `${files(found)} found in ${took(s.millis)}`
      : [s.total && s.stage !== 'rebuild' ? `${Math.floor(part * 100)}%` : '', !s.paused && s.speed ? `${size(s.speed)}/s` : '', !s.paused && s.left !== undefined ? `${span(s.left)} left` : '', `${files(found)} found`].filter(Boolean).join(' · ');
    bar.hidden = s.finished;
    bar.classList.toggle('unsure', !s.total && !s.paused);
    bar.firstChild.style.transform = s.total ? `scaleX(${part})` : '';
    const key = `${s.paused}${s.finished}${s.notes.length}`;
    if (controls.dataset.key !== key) {
      controls.dataset.key = key;
      controls.replaceChildren(...[
        s.notes.length > 0 && notes(s.notes),
        !s.finished && button(s.paused ? 'Resume' : 'Pause', { onclick: () => steer(s.paused ? 'resume' : 'pause') }, s.paused ? 'play' : 'pause'),
        !s.finished && button('Stop', { onclick: () => steer('stop') }, 'stop'),
      ].filter(Boolean));
    }
    drawMap();
  }

  const notes = all => menu(button(all.length === 1 ? '1 note' : `${all.length} notes`, { class: 'plain' }, 'info'), () => h('ul', { class: 'notes' }, all.map(n => h('li', null, typeset(n)))));

  async function steer(what) {
    status = await post(`scan/${what}`);
    drawScan();
  }

  /** The source from its first byte to its last: what has been read, and where files start. */
  function drawMap() {
    const w = map.clientWidth;
    const tall = map.clientHeight;
    if (!w) return;
    const d = devicePixelRatio;
    map.width = w * d;
    map.height = tall * d;
    const c = map.getContext('2d');
    c.scale(d, d);
    const look = getComputedStyle(map);
    const read = status.stage === 'sweep' ? status.done / status.total : ['lost-records', 'rebuild', 'done'].includes(status.stage) && status.deep ? 1 : 0;
    const n = Math.min(status.map.length, Math.floor(w / 3));
    const each = status.map.length / n;
    const most = Math.log1p(Math.max(1, ...status.map) * each);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = Math.floor(i * each); k < Math.floor((i + 1) * each); k++) sum += status.map[k];
      const x = i * w / n;
      const wide = Math.max(1, w / n - 1);
      c.fillStyle = look.getPropertyValue(i / n < read ? '--edge' : '--line');
      c.fillRect(x, tall - 4, wide, 4);
      if (sum) {
        const y = 3 + (tall - 9) * Math.log1p(sum) / most;
        c.fillStyle = look.getPropertyValue('--muted');
        c.fillRect(x, tall - 5 - y, wide, y);
      }
    }
    map.setAttribute('aria-label', `Map of the source. ${Math.round(read * 100)}% read.`);
  }
  map.addEventListener('mousemove', e => {
    const i = Math.min(255, Math.floor(e.offsetX / map.clientWidth * status.map.length));
    map.title = `At ${size(status.size * i / status.map.length)}: ${files(status.map[i])}`;
  });

  // The filters, on the left

  const group = (key, name, glyph) => {
    const b = h('button', { type: 'button', class: 'pick', onclick() { f.group = key; f.ext.clear(); again(); } }, icon(glyph), h('span', { class: 'grow' }, name), h('span', { class: 'num' }));
    b.draw = () => {
      const g = answer?.groups || {};
      const n = key ? g[key] || 0 : Object.values(g).reduce((a, b) => a + b, 0);
      b.lastChild.textContent = answer ? count(n) : '';
      b.classList.toggle('none', !n);
      b.setAttribute('aria-pressed', String(f.group === key));
    };
    return b;
  };
  const groups = [group('', 'All files', 'all'), ...Object.entries(GROUP).map(([k, v]) => group(k, v, k))];

  const tick = (set, counts, glyphs) => ([key, name, help]) => {
    const input = box('checkbox', { onchange() { this.checked ? f[set].add(key) : f[set].delete(key); if (key === 'good') this.checked ? f[set].add('unknown') : f[set].delete('unknown'); again(); } });
    const e = h('label', { class: `pick ${glyphs ? key : ''}`, title: help }, input, glyphs && icon(key), h('span', { class: 'grow' }, name), h('span', { class: 'num' }));
    e.draw = () => {
      const n = (answer?.[counts][key] || 0) + (key === 'good' ? answer?.[counts].unknown || 0 : 0);
      input.firstChild.checked = f[set].has(key);
      e.lastChild.textContent = answer ? count(n) : '';
      e.classList.toggle('none', !n);
    };
    return e;
  };
  const healths = HEALTHS.map(tick('health', 'healths', true));
  const systems = h('label', { class: 'pick', title: 'Files that macOS and Windows keep for themselves, such as ._photo.jpg and Thumbs.db' }, box('checkbox', { onchange() { f.system = this.checked; again(); } }), h('span', { class: 'grow' }, 'System files too'));
  systems.draw = () => { systems.querySelector('input').checked = f.system; };
  const origins = [...ORIGINS.map(tick('origin', 'origins', false)), systems];

  const folders = h('div', { class: 'tree', role: 'tree', 'aria-label': 'Folders', onkeydown: walk });

  function branch(node, depth) {
    const isOpen = open.has(node.id);
    const toggle = async () => { isOpen ? open.delete(node.id) : open.add(node.id); await branches(); };
    const e = h('div', {
      class: `pick${f.folder === node.id ? ' chosen' : ''}`, role: 'treeitem', tabindex: f.folder === node.id || (!f.folder && depth === 0) ? '0' : '-1', title: node.name,
      'aria-expanded': node.more ? String(isOpen) : null, 'aria-selected': String(f.folder === node.id), 'aria-level': String(depth + 1),
      onclick() { f.folder = f.folder === node.id ? 0 : node.id; again(); },
      ondblclick: toggle,
    }, h('span', { class: `twist${isOpen ? ' open' : ''}`, onclick(e) { e.stopPropagation(); toggle(); } }, node.more && icon('right')),
      icon({ volume: 'volume', rebuilt: 'rebuilt' }[node.place] || 'folder'),
      h('span', { class: 'grow cut' }, node.name), h('span', { class: 'num' }, count(node.count)));
    e.style.paddingLeft = `${4 + depth * 12}px`;
    e.toggle = toggle;
    e.dataset.id = node.id;
    return [e, isOpen && (tree[node.id] || []).map(n => branch(n, depth + 1))];
  }

  async function branches() {
    const p = params();
    p.set('open', [...open].join());
    const got = await get(`tree?${p}`).catch(() => null);
    if (!got || over) return;
    // A lone volume shows what is in it at once.
    if (got[0].length && !open.has(-1)) {
      open.add(-1);
      for (const n of got[0].slice(0, 3)) open.add(n.id);
      return branches();
    }
    tree = got;
    const had = folders.contains(document.activeElement) && document.activeElement.dataset.id;
    folders.replaceChildren(...got[0].flatMap(n => branch(n, 0)).flat(20).filter(Boolean));
    if (had) folders.querySelector(`[data-id="${had}"]`)?.focus();
  }

  function walk(e) {
    const all = [...folders.children];
    const i = all.indexOf(document.activeElement);
    const at = all[i];
    if (!at) return;
    const go = x => { if (x) { at.tabIndex = -1; x.tabIndex = 0; x.focus(); } };
    const expanded = at.getAttribute('aria-expanded');
    if (e.key === 'ArrowDown') go(all[i + 1]);
    else if (e.key === 'ArrowUp') go(all[i - 1]);
    else if (e.key === 'ArrowRight') expanded === 'false' ? at.toggle() : go(all[i + 1]);
    else if (e.key === 'ArrowLeft') expanded === 'true' ? at.toggle() : go(all.slice(0, i).reverse().find(x => +x.ariaLevel < +at.ariaLevel));
    else if (e.key === 'Enter' || e.key === ' ') at.click();
    else return;
    e.preventDefault();
  }

  /** Rows under a title that folds them away. */
  const section = (key, name, rows, first) => {
    const body = h('div', { id: `rows-${key}` }, rows);
    const title = h('button', { type: 'button', class: 'title', 'aria-controls': body.id, onclick: () => set(body.hidden) }, h('span', { class: 'grow' }, name), icon('right'));
    const set = on => { body.hidden = !on; title.setAttribute('aria-expanded', String(on)); keep({ [`open-${key}`]: on }); };
    set(settings[`open-${key}`] ?? first);
    return [title, body];
  };

  const side = h('aside', { id: 'side', 'aria-label': 'Filters' },
    h('div', { class: 'scroll' }, h('h3', null, 'Type'), groups, h('h3', null, 'Folders'), folders),
    h('div', { class: 'fixed' }, section('health', 'Health', healths, innerHeight >= 660), section('origin', 'Found as', origins, innerHeight >= 860)));

  // The list, in the middle

  const search = h('input', { type: 'search', placeholder: 'Search names and folders', 'aria-label': 'Search names and folders', oninput: later(() => { f.q = search.value.trim(); again(); }, 180) });

  const extensions = () => (answer?.exts.length
    ? h('div', { class: 'options' }, answer.exts.map(({ ext, count: n }) => h('label', null, box('checkbox', { checked: f.ext.has(ext), onchange() { this.checked ? f.ext.add(ext) : f.ext.delete(ext); again(); } }), h('span', { class: 'grow' }, ext || 'none'), h('span', { class: 'num muted' }, count(n)))))
    : h('p', { class: 'muted' }, 'No files yet.'));
  const sizes = () => h('div', { class: 'options' }, SIZES.map(([name, min, max]) => h('label', null, box('radio', { name: 'size', checked: f.min === min && f.max === max, onchange() { f.min = min; f.max = max; again(); } }), name)));
  const dates = () => {
    const ago = n => { const d = new Date(Date.now() - n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const field = (key, name) => h('label', { class: 'field' }, h('span', { class: 'grow' }, name), h('input', { type: 'date', value: f[key], onchange() { f[key] = this.value; again(); } }));
    const near = [['Any time', ''], ['Last 7 days', ago(7)], ['Last 30 days', ago(30)], ['Last 12 months', ago(365)]];
    return h('div', { class: 'options' },
      near.map(([name, d]) => h('label', null, box('radio', { name: 'date', checked: f.after === d && !f.before, onchange() { f.after = d; f.before = ''; again(); } }), name)),
      h('hr'), field('after', 'From'), field('before', 'To'));
  };
  // Three buttons where there is room, and one where there isn't.
  const filters = [
    h('div', { class: 'filters' }, menu(button('Extension', { class: 'plain' }, 'down'), extensions), menu(button('Size', { class: 'plain' }, 'down'), sizes), menu(button('Date', { class: 'plain' }, 'down'), dates)),
    h('div', { class: 'filters one' }, menu(button('Filters', { class: 'plain' }, 'down'), () => h('div', { class: 'three' }, h('h3', null, 'Size'), sizes(), h('h3', null, 'Date'), dates(), h('h3', null, 'Extension'), extensions()))),
  ];

  const order = menu(button('Name', { class: 'plain sort', title: 'Order' }, 'down'), () => h('div', { class: 'options' },
    COLUMNS.map(([key, name]) => h('label', null, box('radio', { name: 'sort', checked: settings.sort === key, onchange() { sort(key, settings.down); } }), name)),
    h('hr'), h('label', null, box('checkbox', { checked: settings.down, onchange() { sort(settings.sort, this.checked); } }), 'Largest, newest or last first')));

  function sort(key, down) {
    keep({ sort: key, down });
    again();
  }

  const slider = h('input', { type: 'range', min: 112, max: 400, step: 8, value: String(settings.thumb), 'aria-label': 'Size of the pictures', title: 'Size of the pictures', oninput() { keep({ thumb: +this.value }); list.resized(); } });
  const views = h('div', { class: 'switch', role: 'group', 'aria-label': 'View' },
    [['grid', 'all', 'Pictures'], ['list', 'rows', 'Rows']].map(([key, glyph, name]) => {
      const b = tool(glyph, name, { onclick() { keep({ view: key }); draw(); list.resized(); } });
      b.dataset.view = key;
      return b;
    }));

  const panes = tool('panel', 'Show the chosen file beside the list', { onclick() { keep({ pane: !settings.pane }); drawPane(); } });

  const header = h('div', { class: 'columns', role: 'group', 'aria-label': 'Order' }, h('span', { class: 'gap' }), COLUMNS.map(([key, name]) => {
    const b = h('button', { type: 'button', class: `plain c-${key}`, onclick: () => sort(key, settings.sort === key ? !settings.down : key === 'size' || key === 'modified') }, h('span', null, name), icon('up'));
    b.dataset.sort = key;
    return b;
  }));
  const chips = h('div', { class: 'chips' });
  const empty = h('div', { class: 'empty', hidden: true });

  const list = new List({
    params,
    onpage(a) { answer = a; draw(); },
    onmove(file) { inspector.show(file); },
    onopen(i) { import('./lightbox.js').then(m => m.lightbox(list, i)); },
    onpick(now) { Object.assign(status, now); drawPicks(); inspector.mark(); },
  });
  list.scan = status.scan;
  const inspector = new Inspector(list);

  function drawChips() {
    const all = [];
    const chip = (name, off) => all.push(h('button', { type: 'button', class: 'chip', title: 'Remove this filter', onclick() { off(); again(); } }, name, icon('close')));
    if (f.q) chip(`“${f.q}”`, () => { f.q = search.value = ''; });
    for (const x of f.ext) chip(`.${x}`, () => f.ext.delete(x));
    if (f.min || f.max) chip(SIZES.find(s => s[1] === f.min && s[2] === f.max)[0], () => { f.min = f.max = 0; });
    const d = x => day(new Date(`${x}T12:00:00`) / 1000);
    if (f.after || f.before) chip(f.after && f.before ? `${d(f.after)} to ${d(f.before)}` : f.after ? `From ${d(f.after)}` : `To ${d(f.before)}`, () => { f.after = f.before = ''; });
    if (f.folder) {
      const find = l => l.flatMap(n => (n.id === f.folder ? [n] : [])).concat(l.flatMap(n => (tree[n.id] ? find(tree[n.id]) : [])));
      chip(`In ${find(tree[0])[0]?.name || 'folder'}`, () => { f.folder = 0; });
    }
    if (all.length) all.push(button('Clear all', { class: 'plain', onclick: clear }));
    chips.replaceChildren(...all);
    chips.hidden = !all.length;
  }

  function clear() {
    f = START();
    search.value = '';
    again();
  }

  /** What the middle says when there is no file to show. */
  function drawEmpty() {
    const none = answer && !answer.total;
    empty.hidden = !none;
    if (!none) return;
    const hidden = Object.values(status.groups).reduce((a, b) => a + b, 0);
    const live = status.files - hidden;
    const showLive = () => { f.origin.add('live'); again(); };
    if (!hidden && live > 0 && !f.origin.has('live')) empty.replaceChildren(icon('folder'), h('h2', null, `${files(live)} on this disk aren’t deleted`), h('p', null, status.finished ? 'No deleted files were found. If the disk doesn’t open any more, these are the ones to copy.' : 'Deleted files appear here as they are found. If the disk doesn’t open any more, copy these.'), button('Show them', { onclick: showLive }));
    else if (!status.finished && !hidden) empty.replaceChildren(icon('search'), h('h2', null, 'Looking for files'), h('p', null, 'Files appear here as they are found. You can look at them and recover them while the scan runs.'));
    else if (hidden) empty.replaceChildren(icon('filter'), h('h2', null, 'No file fits these filters'), h('p', null, `${files(hidden)} were found in all.`), button('Clear the filters', { onclick: clear }));
    else empty.replaceChildren(icon('search'), h('h2', null, 'No files found'), h('p', null, status.deep ? 'The drive may have erased the space of its deleted files, or it was overwritten. A drive that makes noises or gives errors needs a recovery lab.' : 'A deep scan reads every sector, and can find what the file system has forgotten.'), !status.deep && button('Start a deep scan', { onclick: deeper }));
  }

  async function deeper() {
    await post('scan', { source: status.source, name: status.name, deep: true });
    results();
  }

  function draw() {
    if (over) return;
    for (const x of [...groups, ...healths, ...origins]) x.draw();
    for (const b of views.children) b.setAttribute('aria-pressed', String(settings.view === b.dataset.view));
    slider.hidden = order.hidden = settings.view !== 'grid';
    header.hidden = settings.view === 'grid';
    order.querySelector('span').textContent = COLUMNS.find(c => c[0] === settings.sort)[1];
    for (const b of header.querySelectorAll('button')) {
      const on = b.dataset.sort === settings.sort;
      b.classList.toggle('on', on);
      b.classList.toggle('down', on && settings.down);
      b.setAttribute('aria-label', `Sort by ${b.textContent}${on ? (settings.down ? ', now descending' : ', now ascending') : ''}`);
    }
    drawChips();
    drawEmpty();
    drawPicks();
  }

  // The selection, along the bottom

  const all = box('checkbox', { onchange() { this.checked ? list.pickAll(true) : list.pickAll(false); } });
  const allName = h('span');
  const picked = h('span', { class: 'cut' });
  const drop = button('Clear', { class: 'plain', onclick: () => list.clear() });
  const go = button('Recover…', { class: 'primary', onclick: () => recover(status) });
  const foot = h('footer', { id: 'act' }, h('label', { class: 'also' }, all, allName), h('div', { class: 'grow' }), picked, drop, go);

  function drawPicks() {
    const n = status.picked;
    const total = answer?.total || 0;
    const loaded = [...list.pages.values()].flat().filter(Boolean);
    const input = all.firstChild;
    input.checked = total > 0 && n >= total && loaded.every(x => x.picked);
    input.indeterminate = n > 0 && !input.checked;
    input.disabled = !total;
    allName.textContent = total ? `Select ${total > 1 ? 'all ' : ''}${files(total)}, ${size(answer.bytes)}` : 'Nothing to select';
    picked.textContent = n ? `${files(n)} selected, ${size(status.pickedBytes)}` : '';
    drop.hidden = !n;
    go.disabled = !n;
    go.lastChild.textContent = n ? `Recover ${files(n)}…` : 'Recover…';
  }

  // Putting it together

  const drawer = tool('filter', 'Types, folders and filters', { onclick() { root.classList.toggle('drawer'); } });
  drawer.classList.add('narrow');
  panes.classList.add('wide');
  const middle = h('section', { id: 'middle', 'aria-label': 'Files' },
    h('div', { class: 'tools' }, drawer, h('div', { class: 'search' }, icon('search'), search), filters, h('div', { class: 'grow' }), order, slider, views, panes),
    chips, header, h('div', { class: 'stage' }, list.el, empty));
  const edge = handle(inspector.el, 'inspector', -1, 280, 900);
  const drawPane = () => {
    edge.hidden = inspector.el.hidden = !settings.pane;
    panes.setAttribute('aria-pressed', String(settings.pane));
  };
  drawPane();
  const root = h('div', { id: 'results' }, scan, h('div', { class: 'panes' }, side, handle(side, 'side', 1, 180, 400), middle, edge, inspector.el), foot);
  middle.addEventListener('click', e => { if (!drawer.contains(e.target)) root.classList.remove('drawer'); });
  show(root, [['Sources', () => { running(); sources(); }], [status.name]]);
  new ResizeObserver(drawMap).observe(map);
  addEventListener('repaint', drawMap);

  draw();
  drawScan();
  await Promise.all([list.reload(), branches()]);
  list.el.focus({ preventScroll: true });

  // Following the scan

  let seen = status.files;
  let fresh = Date.now();
  let ended = status.finished;
  while (!over && !ended) {
    await new Promise(r => setTimeout(r, 400));
    if (over) break;
    status = await get('status');
    ended = status.finished;
    drawScan();
    if (status.files !== seen && (ended || Date.now() - fresh > 900)) {
      seen = status.files;
      fresh = Date.now();
      await Promise.all([list.refresh(), branches()]).catch(() => {});
      fresh = Date.now();
    }
    if (ended) {
      say(`${STAGES[status.stage]}. ${line.textContent}`);
      draw();
    }
  }
}

/** The edge of a pane, which can be dragged, or moved with the arrow keys. */
function handle(pane, key, way, min, max) {
  const set = w => {
    const room = Math.min(max, innerWidth - 560);
    const to = Math.round(Math.max(min, Math.min(room, w)));
    pane.style.width = `${to}px`;
    keep({ [key]: to });
    e.setAttribute('aria-valuenow', to);
  };
  const e = h('div', {
    class: 'edge', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Width of the pane',
    'aria-valuemin': String(min), 'aria-valuemax': String(max), 'aria-valuenow': String(settings[key] || min),
    onpointerdown(down) {
      const from = pane.offsetWidth;
      e.setPointerCapture(down.pointerId);
      e.onpointermove = m => set(from + (m.clientX - down.clientX) * way);
      e.onpointerup = () => { e.onpointermove = null; };
    },
    onkeydown(k) {
      const by = { ArrowLeft: -16, ArrowRight: 16 }[k.key];
      if (by) { k.preventDefault(); set(pane.offsetWidth + by * way); }
    },
  });
  if (settings[key]) pane.style.width = `${settings[key]}px`;
  return e;
}
