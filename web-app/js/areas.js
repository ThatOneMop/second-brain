// PARA-style areas by keyword score, plus a PARA bucket guess.
export const BASE_AREAS = {
  'Game Dev': ['game', 'unity', 'godot', 'three.js', 'blender', 'quest', 'level', 'npc', 'hud', 'playtest', 'sprite', 'shader', 'passthrough', 'multiplayer', 'map', 'district', 'bug', 'bugs', 'rocket kart'],
  'Moto': ['moto', 'mx', 'enduro', 'ktm', 'husqvarna', 'supercross', 'motocross', 'motogp', 'wsbk', 'aorc', 'ausx', 'ausmx', 'track', 'dirt bike', '85sx', 'shorts', 'rider', 'bike', 'riding', 'ride', 'trailer', 'riding coach'],
  'Swim': ['swim', 'backstroke', 'freestyle', 'open water', 'pool', 'lap', 'nationals', 'meet', 'butterfly', 'breaststroke', 'swim coach', 'taper', 'goggles', 'race cap'],
  'School': ['school', 'year 7', 'maths', 'math', 'exam', 'homework', 'assignment', 'teacher', 'science', 'english', 'test prep', 'poster', 'project due'],
  'Fitness': ['calisthenics', 'pull-up', 'push-up', 'plank', 'workout', 'strength', 'fitness', 'training plan', 'trx'],
  'Mech Arena': ['mech arena', 'mech', 'loadout', 'pilot', 'a-coins'],
  'Side Hustles': ['side hustle', 'business', 'mushroom', 'website', 'income', 'sell', 'customers', 'profit', 'etsy'],
  'Planner': ['calendar', 'schedule', 'reminder', 'routine', 'planner', 'agenda', 'weekly plan'],
  'AI Setup': ['openrouter', 'model', 'agent', 'grok', 'chatgpt', 'claude', 'gemini', 'deepseek', 'api', 'prompt', 'llm'],
  'News': ['news', 'brief', 'headline'],
};

export function makeAreas(custom = {}) {
  const a = {};
  for (const [k, v] of Object.entries(BASE_AREAS)) a[k] = [...v];
  for (const [k, v] of Object.entries(custom || {})) a[k] = [...new Set([...(a[k] || []), ...v.map(w => w.toLowerCase())])];
  return a;
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cache = new Map();
function rx(w) { if (!cache.has(w)) cache.set(w, new RegExp('(?<![a-z])' + esc(w) + '(?![a-z])', 'g')); return cache.get(w); }

export function scores(text, areas) {
  const t = (text || '').toLowerCase();
  const out = {};
  for (const [area, words] of Object.entries(areas)) {
    let s = 0;
    for (const w of words) { const m = t.match(rx(w)); if (m) s += Math.min(m.length, 20) * (w.includes(' ') ? 2 : 1); }
    if (s) out[area] = s;
  }
  return out;
}

export function classify(text, title = '', areas = BASE_AREAS) {
  const sc = scores((title + ' ').repeat(3) + (text || '').slice(0, 20000), areas);
  let best = 'Other', bs = 0;
  for (const [k, v] of Object.entries(sc)) if (v > bs) { best = k; bs = v; }
  return best;
}

// PARA guess: Project = has open tasks/status; Archive = stopped/done/old; Resource = reference; else Area.
export function guessPara(doc) {
  const t = doc.text || '';
  if (/\b(stopped|archived|cancelled|superseded|on hold)\b/i.test(t.slice(0, 600))) return 'Archive';
  if (/^\s*[-*]\s*\[ \]|^\s*(?:[-*]\s*)?TODO\b|\bstatus\s*:|\bnext steps?\b/im.test(t)) return 'Project';
  if (/^(Agent:|ChatGPT|Claude|Gemini|Grok|Copilot|Meta AI|Perplexity|Chat export|Spreadsheet|JSON|Web page)/.test(doc.source || '')) return 'Resource';
  return 'Area';
}
