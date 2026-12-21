(() => {
  'use strict'
  // Theme, shared with the home page.
  document.querySelector('[data-theme-toggle]').addEventListener('click', () => {
    const root = document.documentElement, now = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    root.dataset.theme = now === 'dark' ? 'light' : 'dark'
    try { localStorage.setItem('recuva-theme', root.dataset.theme) } catch {}
  })
  // Marks the section that is being read in the contents.
  const links = new Map([...document.querySelectorAll('.toc a')].map(a => [a.hash.slice(1), a]))
  const heads = [...document.querySelectorAll('.text h2[id], .text h3[id]')].filter(h => links.has(h.id))
  let now
  const mark = () => {
    const h = heads.findLast(h => h.getBoundingClientRect().top < innerHeight * .3) || heads[0], a = links.get(h.id)
    if (a === now) return
    now?.removeAttribute('aria-current'); a.setAttribute('aria-current', 'true'); now = a
  }
  addEventListener('scroll', mark, { passive: true }); mark()
})()
