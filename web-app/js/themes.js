// The theme list (the colours themselves live in app.css). Saved per device in localStorage.
export const THEMES = [
  { id: 'auto', name: 'Auto', note: 'Follows your device', sw: ['#f5f6f8', '#111318'] },
  { id: 'light', name: 'Light', note: 'Clean and bright', sw: ['#f5f6f8', '#4f46e5'] },
  { id: 'dark', name: 'Dark', note: 'Easy on the eyes', sw: ['#111318', '#8b9bff'] },
  { id: 'midnight', name: 'Midnight', note: 'Deep blue, gamer vibes', sw: ['#0b1426', '#4cc2ff'] },
  { id: 'forest', name: 'Forest', note: 'Calm greens', sw: ['#0f1a15', '#4ade80'] },
  { id: 'sunset', name: 'Sunset', note: 'Warm plum and orange', sw: ['#1c1117', '#fb923c'] },
  { id: 'paper', name: 'Paper', note: 'Warm, like a notebook', sw: ['#f6f1e7', '#9a3412'] },
  { id: 'contrast', name: 'High contrast', note: 'Strongest contrast', sw: ['#000000', '#ffd400'] },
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
