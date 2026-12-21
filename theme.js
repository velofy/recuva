/* Runs before the page paints: marks that scripts work, and applies a stored theme. */
(() => {
  const root = document.documentElement
  root.classList.add('js')
  try { const t = localStorage.getItem('recuva-theme'); if (t === 'light' || t === 'dark') root.dataset.theme = t } catch {}
})()
