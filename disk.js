/* The disk: one model of 420 sectors, drawn on a canvas in every place the page needs it.
   It holds other files, their records, and one photo of 48 sectors in five pieces.
   Everything that moves here copies a sector out. Nothing in the model is ever changed by a scan. */
(() => {
  'use strict'
  const TAU = Math.PI * 2
  const COLS = 8, ROWS = 6, TILES = COLS * ROWS
  const HUB = 0.56, TRACKS = 6, PITCH = (1 - HUB) / TRACKS
  const ZONES = [54, 66, 80]                      // sectors per track: outer tracks hold more
  const FRAME = { w: 0.74, h: 0.555, y: -0.075 }  // the photo in the hub, in radii
  const SWEEP = 4200, FLY = 760

  // Where the photo is: [track, first sector, sectors]. In file order.
  const PHOTO = [[4, 55, 9], [5, 9, 15], [2, 27, 11], [3, 6, 6], [1, 38, 7]]
  // Records of the file systems, and records that no file system lists any more.
  const RECORDS = [[5, 0, 7], [3, 0, 4], [1, 0, 3]]
  const STRAYS = [[1, 14], [4, 28], [0, 25], [2, 50], [5, 60], [3, 40]]
  // What new files take when they are saved after the photo was deleted.
  const TAKEN = i => (i >= 16 && i < 24) || (i >= 26 && i < 35)

  const cells = build()
  const photoCells = cells.filter(c => c.tile >= 0).sort((a, b) => a.tile - b.tile)

  function build () {
    let s = 20417
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
    const out = []
    for (let t = 0; t < TRACKS; t++) {
      const n = ZONES[t >> 1]
      const row = Array.from({ length: n }, (_, i) => ({ t, i, n, a: (i + 0.5) / n * TAU, kind: 'free', tone: 0, tile: -1, vol: t >> 1 }))
      let i = 0
      while (i < n) {
        const used = rnd() < 0.64, len = used ? 2 + Math.floor(rnd() * 10) : 1 + Math.floor(rnd() * 6), tone = Math.floor(rnd() * 3)
        for (let k = 0; k < len && i < n; k++, i++) if (used) { row[i].kind = 'live'; row[i].tone = tone }
      }
      out.push(row)
    }
    const put = ([t, i, len], f) => { for (let k = 0; k < len; k++) f(out[t][(i + k) % out[t].length], k) }
    for (const r of RECORDS) put(r, c => { c.kind = 'record' })
    for (const [t, i] of STRAYS) out[t][i].kind = 'stray'
    let tile = 0
    for (const r of PHOTO) put(r, (c, k) => { c.kind = 'photo'; c.tile = tile++; c.first = k === 0 })
    return out.flat()
  }

  const hex = v => { v = v.trim().slice(1); return [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16)) }
  const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k)
  const css = c => `rgb(${c[0] | 0} ${c[1] | 0} ${c[2] | 0})`
  const ease = x => 1 - Math.pow(1 - x, 3)
  const clamp = x => Math.max(0, Math.min(1, x))
  const calm = matchMedia('(prefers-reduced-motion: reduce)')

  class Disk {
    constructor (canvas, photo) {
      this.canvas = canvas
      this.ctx = canvas.getContext('2d')
      this.photo = photo
      this.paint = cells.map(() => ({ c: null, from: null, to: null, t0: 0, tile: 0, tileFrom: 0, tileTo: 0 }))
      this.marks = new Set()          // cells with an outline in the accent
      this.landed = new Map()         // tile -> time it left the disk (or -1: already there)
      this.hand = null
      this.chords = false
      this.scan = null
      this.view = () => {}
      this.colours()
      new ResizeObserver(() => this.size()).observe(canvas)
    }

    colours () {
      const s = getComputedStyle(this.canvas), v = n => hex(s.getPropertyValue(n))
      this.k = { ground: v('--disk-ground'), free: v('--disk-free'), live: [v('--disk-live-1'), v('--disk-live-2'), v('--disk-live-3')], record: v('--disk-record'), fresh: v('--disk-new'), accent: v('--disk-accent') }
      this.view(true)
    }

    size () {
      const w = this.canvas.clientWidth
      if (w < 40) return
      const d = Math.min(2, window.devicePixelRatio || 1)
      this.canvas.width = this.canvas.height = Math.round(w * d)
      this.R = this.canvas.width / 2 * 0.985
      this.gap = Math.max(1.4 * d, this.R * 0.0075)
      this.paths = cells.map(c => this.path(c))
      this.draw(performance.now())
    }

    path (c) {
      const r0 = (HUB + c.t * PITCH) * this.R + this.gap / 2, r1 = (HUB + (c.t + 1) * PITCH) * this.R - this.gap / 2
      const a0 = c.i / c.n * TAU, a1 = (c.i + 1) / c.n * TAU, g = this.gap / 2, o = -TAU / 4
      const p = new Path2D()
      p.arc(0, 0, r1, o + a0 + g / r1, o + a1 - g / r1)
      p.arc(0, 0, r0, o + a1 - g / r0, o + a0 + g / r0, true)
      p.closePath()
      return p
    }

    // ---- what each view paints ----

    base (c) {
      const k = this.k
      if (c.kind === 'live') return k.live[c.tone]
      if (c.kind === 'photo') return k.live[1]
      if (c.kind === 'record' || c.kind === 'stray') return k.record
      return k.free
    }

    set (f, now, spread = 0) {
      const t = performance.now(), quick = now || calm.matches
      cells.forEach((c, i) => {
        const p = this.paint[i], [colour, tile] = f(c)
        if (quick || !p.c) { p.c = p.to = colour; p.tile = p.tileTo = tile; p.from = null; return }
        p.from = p.c; p.to = colour; p.tileFrom = p.tile; p.tileTo = tile; p.t0 = t + c.a / TAU * spread
      })
      this.wake()
    }

    /* The hero and the limits: the photo on the disk, and what happened to it. */
    fate (what, now) {
      this.what = what
      this.scan = null; this.hand = null; this.marks.clear()
      this.view = q => this.set(c => {
        if (c.tile < 0) return [this.base(c), 0]
        if (what === 'trimmed') return [this.k.free, 0]
        if (what === 'overwritten' && TAKEN(c.tile)) return [this.k.fresh, 0]
        return [this.k.live[1], 1]
      }, q, 500)
      this.view(now)
    }
    left (i) { return this.what === 'trimmed' ? false : !(this.what === 'overwritten' && TAKEN(i)) }
    get count () { return photoCells.filter(c => this.left(c.tile)).length }

    clearHub () { this.landed.clear(); this.marks.clear(); this.wake() }
    fillHub () { this.landed.clear(); this.marks.clear(); photoCells.forEach(c => { if (this.left(c.tile)) { this.landed.set(c.tile, -1); this.marks.add(c) } }); this.wake() }

    sweep (tick, done) {
      this.clearHub()
      if (calm.matches) { this.fillHub(); tick(this.count); done(); return }
      this.scan = { t0: performance.now(), tick, done, n: 0 }
      this.wake()
    }

    /* The five stages. Each is a still picture of the same disk. */
    stage (n, now) {
      const k = this.k, dim = c => mix(this.base(c), this.k.ground, 0.5)
      this.what = 'alone'
      this.stageNo = n
      this.view = q => this.stage(this.stageNo, q)
      this.marks.clear()
      this.chords = n === 4
      const at = 0.62 * TAU
      this.hand = n === 3 ? at : null
      const look = {
        1: c => c.i === 0 ? k.accent : mix(k.ground, k.accent, [0.14, 0.32, 0.56][c.vol]),
        2: c => c.kind === 'record' ? k.accent : c.kind === 'photo' || c.kind === 'stray' ? k.live[0] : this.base(c),
        3: c => c.a > at ? this.base(c) : c.first || c.kind === 'stray' ? k.accent : mix(this.base(c), k.accent, 0.3),
        4: c => c.kind === 'stray' ? k.accent : dim(c),
        5: c => dim(c)
      }[n]
      this.set(c => [look(c), n === 5 && c.tile >= 0 ? 1 : 0], now, 260)
      this.landed.clear()
      if (n === 5) photoCells.forEach(c => { this.landed.set(c.tile, now || calm.matches ? -1 : performance.now() + c.tile * 11); this.marks.add(c) })
      this.wake()
    }

    // ---- drawing ----

    wake () { if (!this.busy && this.R) { this.busy = true; requestAnimationFrame(t => this.step(t)) } }

    step (t) {
      this.busy = false
      if (this.scan) {
        const s = this.scan, a = clamp((t - s.t0) / SWEEP) * TAU
        this.hand = a
        for (const c of photoCells) if (c.a <= a && this.left(c.tile) && !this.landed.has(c.tile)) { this.landed.set(c.tile, t); this.marks.add(c); s.n++ }
        s.tick(s.n)
        if (a >= TAU && t - s.t0 > SWEEP + FLY) { this.scan = null; this.hand = null; s.done() }
      }
      if (this.draw(t) || this.scan) this.wake()
    }

    draw (t) {
      if (!this.R || !this.paint[0].c) return false
      const { ctx, R, k } = this
      let moving = false
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
      ctx.setTransform(1, 0, 0, 1, this.canvas.width / 2, this.canvas.height / 2)
      cells.forEach((c, i) => {
        const p = this.paint[i]
        if (p.from) {
          const q = clamp((t - p.t0) / 420)
          p.c = mix(p.from, p.to, ease(q)); p.tile = p.tileFrom + (p.tileTo - p.tileFrom) * ease(q)
          if (q < 1) moving = true; else p.from = null
        }
        let colour = p.c
        if (this.scan) {                          // the sectors that the hand has just read
          const back = this.hand - c.a
          if (back >= 0 && back < 0.9) colour = mix(colour, k.accent, 0.75 * (1 - back / 0.9))
        }
        ctx.fillStyle = css(colour)
        ctx.fill(this.paths[i])
        if (p.tile > 0.01 && this.photo.complete && this.photo.naturalWidth) this.tileOnDisk(c, i, p.tile)
        if (this.marks.has(c)) { ctx.strokeStyle = css(k.accent); ctx.lineWidth = this.gap * 0.9; ctx.stroke(this.paths[i]) }
      })
      if (this.chords) this.drawChords()
      if (!this.chords && this.drawFrame(t)) moving = true
      if (this.hand !== null) {
        const a = this.hand - TAU / 4, x = Math.cos(a), y = Math.sin(a)
        ctx.strokeStyle = css(k.accent); ctx.lineWidth = Math.max(2, R * 0.008); ctx.lineCap = 'butt'
        ctx.beginPath(); ctx.moveTo(x * R * (HUB - 0.015), y * R * (HUB - 0.015)); ctx.lineTo(x * R * 1.012, y * R * 1.012); ctx.stroke()
      }
      return moving
    }

    source (tile) {
      const w = this.photo.naturalWidth / COLS, h = this.photo.naturalHeight / ROWS
      return [(tile % COLS) * w, Math.floor(tile / COLS) * h, w, h]
    }

    tileOnDisk (c, i, alpha) {
      const { ctx, R } = this, r = (HUB + (c.t + 0.5) * PITCH) * R, z = Math.max(PITCH * R, TAU / c.n * (r + PITCH * R / 2)) * 1.02
      ctx.save(); ctx.clip(this.paths[i]); ctx.globalAlpha = alpha
      ctx.rotate(c.a); ctx.translate(0, -r)
      ctx.drawImage(this.photo, ...this.source(c.tile), -z / 2, -z / 2, z, z)
      ctx.restore()
    }

    drawFrame (t) {
      const { ctx, R, k } = this
      const w = FRAME.w * R, h = FRAME.h * R, x = -w / 2, y = FRAME.y * R - h / 2, tw = w / COLS, th = h / ROWS, ready = this.photo.complete && this.photo.naturalWidth
      let moving = false, home = 0
      for (let i = 0; i < TILES; i++) { const s = this.landed.get(i); if (s !== undefined && (s < 0 || t - s >= FLY)) home++ }
      if (ready && home === TILES) { ctx.drawImage(this.photo, x, y, w, h); return false }
      const g = this.gap / 2
      ctx.fillStyle = css(k.free)
      for (let i = 0; i < TILES; i++) ctx.fillRect(x + (i % COLS) * tw + g, y + Math.floor(i / COLS) * th + g, tw - 2 * g, th - 2 * g)
      if (!ready) return false
      for (const c of photoCells) {
        const s = this.landed.get(c.tile)
        if (s === undefined) continue
        const q = s < 0 ? 1 : clamp((t - s) / FLY), e = ease(q)
        if (s > 0 && q < 1) moving = true
        if (s > 0 && t < s) continue
        const r = (HUB + (c.t + 0.5) * PITCH) * R, x0 = Math.sin(c.a) * r, y0 = -Math.cos(c.a) * r
        const x1 = x + (c.tile % COLS + 0.5) * tw, y1 = y + (Math.floor(c.tile / COLS) + 0.5) * th
        const bend = Math.sin(e * Math.PI) * 0.07, turn = c.a > Math.PI ? c.a - TAU : c.a
        const z = PITCH * R + (tw - PITCH * R) * e
        ctx.save()
        ctx.translate(x0 + (x1 - x0) * e - (y1 - y0) * bend, y0 + (y1 - y0) * e + (x1 - x0) * bend)
        ctx.rotate(turn * (1 - e))
        ctx.drawImage(this.photo, ...this.source(c.tile), -z / 2 - 0.4, -z / 2 - 0.4, z + 0.8, z + 0.8)
        ctx.restore()
      }
      return moving
    }

    drawChords () {
      const { ctx, R, k } = this
      const at = c => { const r = (HUB + (c.t + 0.5) * PITCH) * R; return [Math.sin(c.a) * r, -Math.cos(c.a) * r] }
      const from = cells.filter(c => c.kind === 'stray'), to = photoCells.filter(c => c.first)
      ctx.strokeStyle = css(k.accent); ctx.lineWidth = Math.max(1.5, R * 0.006)
      to.forEach((c, i) => {
        const [x0, y0] = at(from[i]), [x1, y1] = at(c)
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) * 0.18, (y0 + y1) * 0.18, x1, y1); ctx.stroke()
        ctx.stroke(this.paths[cells.indexOf(c)])
      })
    }
  }

  window.RecuvaDisk = Disk
})()
