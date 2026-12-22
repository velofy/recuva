/* Runs before the page paints: marks that scripts work, names the system, and applies a stored theme. */
(() => {
  const root = document.documentElement
  root.classList.add('js')
  // Which download to bring forward. Android's name also says Linux, so it is asked first.
  const ua = navigator.userAgent
  const os = /Android/.test(ua) ? 'android' : /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1) ? '' : /Windows/.test(ua) ? 'win' : /Mac/.test(ua) ? 'mac' : /Linux|CrOS/.test(ua) ? 'linux' : ''
  if (os) root.dataset.os = os
  try { const t = localStorage.getItem('recuva-theme'); if (t === 'light' || t === 'dark') root.dataset.theme = t } catch {}
})()
