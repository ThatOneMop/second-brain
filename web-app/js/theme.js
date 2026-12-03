// Runs before first paint so the right theme shows straight away. "auto" follows the device (light or dark).
(function () {
  var d = document.documentElement, LIGHT = { light: 1, paper: 1, mono: 1 };
  var OK = { auto: 1, dark: 1, light: 1, aurora: 1, ocean: 1, neon: 1, mono: 1, midnight: 1, forest: 1, sunset: 1, paper: 1, contrast: 1 };
  function apply() {
    var t = 'auto'; try { t = localStorage.getItem('sb-theme') || 'auto'; } catch (e) {}
    if (!OK[t]) t = 'auto';
    var look = t === 'auto' ? (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
    d.dataset.theme = t; d.dataset.look = look; d.dataset.tone = LIGHT[look] ? 'light' : 'dark';
    try { var a = localStorage.getItem('sb-accent'); if (a) d.dataset.accent = a; else delete d.dataset.accent; } catch (e) {}
  }
  apply(); window.__sbApplyTheme = apply;
  if (window.matchMedia) { var m = matchMedia('(prefers-color-scheme: light)'); (m.addEventListener ? m.addEventListener('change', apply) : m.addListener(apply)); }
})();
