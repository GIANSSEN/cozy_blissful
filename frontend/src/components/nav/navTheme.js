/**
 * Colour tokens for the sidebar shell (admin + staff). Every colour the shell
 * paints comes from here; the component exposes them as CSS variables.
 *
 * Text tokens are picked for WCAG AA on their own sidebar background:
 *   light (#ffffff): txt 16.9:1 · txtSub 9.5:1 · txtMuted 5.9:1 · gold 4.7:1 · danger 5.7:1
 *   dark  (#161b26): txt 14.4:1 · txtSub 9.6:1 · txtMuted 6.0:1 · gold 9.0:1 · danger 6.2:1
 * Badges use white on #b91c1c (6.5:1) in both themes.
 */
export const NAV_THEME = {
  light: {
    bg: '#ffffff',
    border: 'rgba(15,23,42,0.08)',
    hover: '#f3f5f8',
    activeBg: '#e7f2ee',
    accent: '#0a3d30',
    txt: '#1a1d23',
    txtSub: '#3f4653',
    txtMuted: '#5d6573',
    gold: '#8c7033',
    danger: '#c81e1e',
    dangerHover: 'rgba(200,30,30,0.08)',
    badgeBg: '#b91c1c',
    badgeTxt: '#ffffff',
    newBg: '#fbf0d2',
    newTxt: '#6b4f12',
    focus: '#0a3d30',
    inputBg: '#f3f5f8',
    markBg: '#fde68a',
    markTxt: '#1a1d23',
    tooltipBg: '#1a1d23',
    tooltipTxt: '#ffffff',
    popBg: '#ffffff',
    popShadow: '0 12px 32px rgba(15,23,42,0.16)',
    drawerShadow: '4px 0 32px rgba(0,0,0,0.12)',
    logoShadow: '0 4px 14px rgba(10,61,48,0.35)',
    backdrop: 'rgba(0,0,0,0.6)',
    scrollThumb: 'rgba(15,23,42,0.18)',
  },
  dark: {
    bg: '#161b26',
    border: 'rgba(255,255,255,0.08)',
    hover: '#1e2535',
    activeBg: '#18302a',
    accent: '#34d399',
    txt: '#e6ebf3',
    txtSub: '#b8c2d1',
    txtMuted: '#8d99ad',
    gold: '#d4b87a',
    danger: '#f87171',
    dangerHover: 'rgba(248,113,113,0.12)',
    badgeBg: '#b91c1c',
    badgeTxt: '#ffffff',
    newBg: '#3a3017',
    newTxt: '#f3d58a',
    focus: '#34d399',
    inputBg: '#1e2535',
    markBg: '#5b4a14',
    markTxt: '#fde68a',
    tooltipBg: '#e6ebf3',
    tooltipTxt: '#161b26',
    popBg: '#1b2130',
    popShadow: '0 12px 32px rgba(0,0,0,0.55)',
    drawerShadow: '4px 0 40px rgba(0,0,0,0.55)',
    logoShadow: '0 4px 14px rgba(0,0,0,0.45)',
    backdrop: 'rgba(0,0,0,0.6)',
    scrollThumb: 'rgba(255,255,255,0.16)',
  },
};

/** The tokens as CSS custom properties (`--sb-bg`, `--sb-txt-muted`, …). */
export const navThemeVars = (mode) => {
  const t = NAV_THEME[mode === 'dark' ? 'dark' : 'light'];
  const vars = {};
  Object.entries(t).forEach(([key, value]) => {
    vars[`--sb-${key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`] = value;
  });
  return vars;
};
