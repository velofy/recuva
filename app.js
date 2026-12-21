(() => {
  'use strict'
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)]
  const disks = []
  const photo = new Image()

  // ---- theme ----
  const dark = matchMedia('(prefers-color-scheme: dark)')
  const repaint = () => disks.forEach(d => d.colours())
  $('[data-theme-toggle]').addEventListener('click', () => {
    const root = document.documentElement, now = root.dataset.theme || (dark.matches ? 'dark' : 'light')
    root.dataset.theme = now === 'dark' ? 'light' : 'dark'
    try { localStorage.setItem('recuva-theme', root.dataset.theme) } catch {}
    repaint()
  })
  dark.addEventListener('change', repaint)

  // ---- hero ----
  const make = c => { const d = new RecuvaDisk(c, photo); disks.push(d); return d }
  const hero = make($('#hero-disk')), go = $('#hero-go'), file = $('#hero-file'), status = $('#hero-status'), count = $('#hero-count')
  const deleted = {
    alone: 'IMG_2041.jpg is gone from its folder. Its 48 sectors are still on the disk.',
    overwritten: 'IMG_2041.jpg was deleted, and then new files took 17 of its sectors.',
    trimmed: 'IMG_2041.jpg was deleted, and the SSD cleared all 48 of its sectors.'
  }
  const scanned = {
    alone: 'All 48 sectors read. The photo is whole, and the disk is as it was.',
    overwritten: '31 of 48 sectors read. The other 17 belong to new files now, and nothing can bring them back.',
    trimmed: 'The scan read every sector and found no trace of the photo. After TRIM, nobody can.'
  }
  let fate = 'alone', phase = 'deleted'
  function show (p) {
    phase = p
    file.classList.toggle('gone', p === 'deleted')
    go.textContent = p === 'scanning' ? 'Scanning' : p === 'deleted' ? 'Scan the disk' : fate === 'alone' ? 'Delete it again' : 'Start again'
    go.setAttribute('aria-disabled', p === 'scanning')
    // The running count is for the eye only: a screen reader hears the start and the result.
    status.textContent = p === 'scanning' ? '' : (p === 'deleted' ? deleted : scanned)[fate]
    count.textContent = ''
  }
  function remove (f) { fate = f; hero.fate(f); hero.clearHub(); show('deleted') }
  function scan () {
    show('scanning')
    let last = -1
    hero.sweep(n => { if (n !== last && phase === 'scanning') count.textContent = `Reading every sector. ${last = n} of 48 found.` }, () => show('found'))
  }
  go.addEventListener('click', () => { if (phase === 'deleted') scan(); else if (phase === 'found') remove(fate) })
  $$('input[name=fate]').forEach(i => i.addEventListener('change', () => { if (i.checked) remove(i.value) }))
  hero.fate('alone', true)
  show('deleted')

  // ---- limits ----
  $$('canvas[data-fate]').forEach(c => { const d = make(c); d.fate(c.dataset.fate, true); d.fillHub() })

  // ---- five stages ----
  const stages = make($('#scan-disk'))
  stages.stage(1, true)
  const narrow = matchMedia('(max-width: 60rem)')
  let watch
  const follow = () => {
    watch?.disconnect()
    watch = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return
      const n = +e.target.dataset.stage
      if (n !== stages.stageNo) stages.stage(n)
    }), { rootMargin: narrow.matches ? '-62% 0px -36% 0px' : '-49% 0px -49% 0px' })
    $$('.stages li').forEach(li => watch.observe(li))
  }
  follow()
  narrow.addEventListener('change', follow)

  // The first scan runs by itself, once, when the disk is in view and the photo has loaded.
  photo.onload = () => {
    disks.forEach(d => d.wake())
    new IntersectionObserver((es, o) => es.forEach(e => {
      if (!e.isIntersecting) return
      o.disconnect()
      setTimeout(() => { if (phase === 'deleted' && fate === 'alone') scan() }, 900)
    }), { threshold: 0.35 }).observe($('#hero-disk'))
  }
  photo.src = 'assets/photo.webp'

  // ---- the small menu closes when a link in it is used ----
  const menu = $('.menu')
  menu.addEventListener('click', e => { if (e.target.closest('a')) menu.open = false })
  menu.addEventListener('keydown', e => { if (e.key === 'Escape') { menu.open = false; $('summary', menu).focus() } })

  // ---- copy buttons ----
  $$('.copy').forEach(b => b.addEventListener('click', async () => {
    const code = b.parentElement.querySelector('code')
    try { await navigator.clipboard.writeText(code.textContent); b.textContent = 'Copied' } catch {
      getSelection().selectAllChildren(code); b.textContent = 'Selected'
    }
    setTimeout(() => { b.textContent = 'Copy' }, 1600)
  }))

  // ---- the visitor's system, marked and put first ----
  const ua = navigator.userAgent, os = /Android|iPhone|iPad/.test(ua) ? '' : /Mac/.test(ua) ? 'mac' : /Windows/.test(ua) ? 'win' : /Linux|X11/.test(ua) ? 'linux' : ''
  if (os) $(`[data-os=${os}]`).classList.add('yours')

  // ---- measured results: bench.json. A field that is missing or null is not shown. ----
  const has = v => v !== undefined && v !== null && v !== ''
  fetch('bench.json').then(r => r.ok ? r.json() : null).then(b => {
    if (!b || !Array.isArray(b.rows)) return
    const rows = b.rows.filter(r => has(r.disk)), cols = (b.columns || []).filter(c => rows.some(r => has(r[c.key])))
    if (!rows.length || cols.length < 2) return
    const box = $('#bench'), cell = (tag, text, c) => { const e = document.createElement(tag); e.textContent = text; if (c.number) e.className = 'num'; return e }
    cols.forEach(c => { const th = cell('th', c.label, c); th.scope = 'col'; $('thead tr', box).append(th) })
    rows.forEach(r => {
      const tr = document.createElement('tr')
      cols.forEach((c, i) => {
        const e = cell(i ? 'td' : 'th', has(r[c.key]) ? `${typeof r[c.key] === 'number' ? r[c.key].toLocaleString('en') : r[c.key]}${c.unit ? ' ' + c.unit : ''}` : '', c)
        if (!i) e.scope = 'row'
        tr.append(e)
      })
      $('tbody', box).append(tr)
    })
    const say = (k, v) => { if (has(v)) { const e = $(`[data-bench=${k}]`, box); e.textContent = v; e.hidden = false } }
    say('note', b.note)
    say('source', [['Machine', b.machine], ['Version', b.version], ['Measured', b.date]].filter(x => has(x[1])).map(x => x.join(': ')).join('. '))
    box.hidden = false
  }).catch(() => {})
})()
