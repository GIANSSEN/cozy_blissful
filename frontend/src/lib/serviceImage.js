// Resolve a service's stored `image` value into something an <img> can load.
// The backend stores free text, so accept every shape it may contain:
//   • absolute URLs (https://…), data:/blob: URIs  → used as-is
//   • "/storage/…" or any root-relative path         → used as-is
//   • "storage/…"                                   → prefixed with "/"
//   • bare disk paths ("services/abc.jpg")           → served from /storage/
export const resolveServiceImage = (raw) => {
  const v = String(raw ?? '').trim();
  if (!v) return null;
  if (/^(https?:|data:image\/|blob:)/i.test(v)) return v;
  if (v.startsWith('//')) return `https:${v}`;
  if (v.startsWith('/')) return v;
  if (/^storage\//i.test(v)) return `/${v}`;
  return `/storage/${v.replace(/^public\//i, '')}`;
};

// Category → visual theme used when a service has no photo (or it fails to load).
// Order matters: the first entry whose keyword appears in the category wins,
// so "Spa & Facial" is matched before the generic massage/spa keywords.
const THEMES = [
  { match: ['spa & facial', 'facial', 'skin', 'face'], emoji: '🌸', from: '#7a5a1e', to: '#bfa15f' },
  { match: ['massage', 'thai', 'body'], emoji: '💆', from: '#0a3d30', to: '#1f6b55' },
  { match: ['nail', 'manicure', 'pedicure'], emoji: '💅', from: '#6b2c3e', to: '#b0566e' },
  { match: ['beauty', 'wellness', 'other', 'lash', 'brow'], emoji: '✨', from: '#4a3566', to: '#7d62a3' },
  { match: ['hair', 'cut', 'color'], emoji: '💇', from: '#2d3a6b', to: '#5767a8' },
  { match: ['wax', 'spa', 'scrub'], emoji: '🌿', from: '#2f5d3a', to: '#5f9a6a' },
];

export const serviceTheme = (category) => {
  const c = String(category || '').toLowerCase();
  return THEMES.find((t) => t.match.some((m) => c.includes(m))) || { emoji: '✦', from: '#062c22', to: '#0f5040' };
};
