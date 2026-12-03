// The theme list (the palettes live in themes.css). Saved per device in localStorage.
// `tone` is light/dark (drives browser UI + theme-colour); `sw` = [background, accent, second accent] for the menu dots.
export const THEMES = [
  { id: 'auto', name: 'Auto', note: 'Follows your device', sw: ['#f3f4f9', '#0e1016', '#4338ca'] },
  { id: 'dark', name: 'Dark', tone: 'dark', note: 'Easy on the eyes', sw: ['#0e1016', '#8b9bff', '#c4a4ff'] },
  { id: 'light', name: 'Light', tone: 'light', note: 'Clean and bright', sw: ['#f3f4f9', '#4338ca', '#7c3aed'] },
  { id: 'aurora', name: 'Aurora', tone: 'dark', note: 'Teal and violet northern lights', sw: ['#060a14', '#5eead4', '#c4b5fd'], isNew: true },
  { id: 'ocean', name: 'Ocean', tone: 'dark', note: 'Deep lagoon, cool cyan', sw: ['#031820', '#2dd4ee', '#6ee7b7'], isNew: true },
  { id: 'neon', name: 'Neon', tone: 'dark', note: 'Cyber magenta and cyan glow', sw: ['#08040f', '#ff4df0', '#22e5ff'], isNew: true },
  { id: 'mono', name: 'Mono', tone: 'light', note: 'Black on white, sharp and bold', sw: ['#f1f1ee', '#0a0a0a', '#3a3a44'], isNew: true },
  { id: 'midnight', name: 'Midnight', tone: 'dark', note: 'Night-sky blue and violet', sw: ['#080f22', '#7aa2ff', '#b794ff'] },
  { id: 'forest', name: 'Forest', tone: 'dark', note: 'Calm greens', sw: ['#0a1510', '#5be08d', '#c4f06b'] },
  { id: 'sunset', name: 'Sunset', tone: 'dark', note: 'Warm plum, orange and pink', sw: ['#1a0e14', '#ff9a4d', '#ff74ad'] },
  { id: 'paper', name: 'Paper', tone: 'light', note: 'Warm, like a notebook', sw: ['#f4eee0', '#9a3412', '#7c5a05'] },
  { id: 'contrast', name: 'High contrast', tone: 'dark', note: 'Strongest contrast', sw: ['#000000', '#ffd400', '#5ce1ff'] },
];
export const currentTheme = () => { try { return localStorage.getItem('sb-theme') || 'auto'; } catch { return 'auto'; } };
export function setTheme(id) {
  if (!THEMES.some(t => t.id === id)) id = 'auto';
  try { localStorage.setItem('sb-theme', id); } catch {}
  window.__sbApplyTheme?.();
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg || '#111318');
  return id;
}
