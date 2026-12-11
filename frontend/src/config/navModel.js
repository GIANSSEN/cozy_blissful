/**
 * Pure helpers over a nav config (config/adminNav.js, config/staffNav.js).
 * No React here, so the sidebar, breadcrumbs and page titles all agree on
 * what is visible and what is active.
 */
import { isFeatureEnabled } from './features';

/** Link target of an item or child: path plus `?tab=` when it has one. */
export const hrefOf = (node) => (node.tab ? `${node.path}?tab=${encodeURIComponent(node.tab)}` : node.path);

/**
 * Feature flag, permission and role checks for one node.
 * `permission` may be a string or an array (any one of them is enough), because
 * role defaults use Spatie names (manage-appointments) while per-user overrides
 * use module keys (bookings).
 */
export const isNodeAllowed = (node, { can, role }) => {
  if (!isFeatureEnabled(node.featureFlag)) return false;
  if (node.permission) {
    const needed = Array.isArray(node.permission) ? node.permission : [node.permission];
    if (!(typeof can === 'function' && needed.some((p) => can(p)))) return false;
  }
  if (Array.isArray(node.roles) && node.roles.length > 0) {
    const r = String(role || '').toLowerCase();
    if (!node.roles.map((x) => String(x).toLowerCase()).includes(r)) return false;
  }
  return true;
};

/**
 * Drop everything the current user may not see. A parent whose children are all
 * hidden disappears, and so does a group whose items are all hidden.
 */
export const filterNav = (groups, ctx) => groups
  .map((group) => {
    const items = group.items
      .filter((item) => isNodeAllowed(item, ctx))
      .map((item) => {
        if (!Array.isArray(item.children)) return item;
        const children = item.children.filter((child) => isNodeAllowed(child, ctx));
        return children.length > 0 ? { ...item, children } : null;
      })
      .filter(Boolean);
    return items.length > 0 ? { ...group, items } : null;
  })
  .filter(Boolean);

const pathMatches = (pathname, target) => Boolean(target)
  && (pathname === target || pathname.startsWith(`${target}/`));

/** A child is active when its path matches and, if it has a tab, the tab matches too. */
export const isChildActive = (child, pathname, tab) => {
  if (!pathMatches(pathname, child.path)) return false;
  if (!child.tab) return true;
  return tab ? tab === child.tab : Boolean(child.defaultTab);
};

/**
 * A top-level item is active on its own path, any matchPath, or an active child.
 * (A parent's matchPaths cover tabs that are not in its submenu, e.g. staff
 * Bookings on ?tab=attention.)
 */
export const isItemActive = (item, pathname, tab) => {
  if (Array.isArray(item.children) && item.children.some((child) => isChildActive(child, pathname, tab))) return true;
  if (pathMatches(pathname, item.path)) return true;
  return (item.matchPaths || []).some((p) => pathMatches(pathname, p));
};

/** Where the current URL sits in the (filtered) nav: { group, item, child, extra } or null. */
export const findTrail = (groups, pathname, tab) => {
  for (const group of groups) {
    for (const item of group.items) {
      if (!isItemActive(item, pathname, tab)) continue;
      const child = (item.children || []).find((c) => isChildActive(c, pathname, tab)) || null;
      const extraKey = Object.keys(item.crumbs || {}).find((p) => pathMatches(pathname, p));
      return { group, item, child, extra: extraKey ? item.crumbs[extraKey] : null };
    }
  }
  return null;
};

/**
 * Breadcrumb labels for a trail, e.g. ['Catalog & Stock', 'Services', 'Offers'].
 * Consecutive repeats are merged, so the "System" group + "System" parent reads
 * "System / Settings", not "System / System / Settings".
 */
export const trailLabels = (trail) => {
  if (!trail) return [];
  const raw = [trail.group?.label, trail.item?.label, trail.child?.label, trail.extra].filter(Boolean);
  return raw.filter((label, i) => i === 0 || label.toLowerCase() !== raw[i - 1].toLowerCase());
};

/**
 * Filter groups by a search query (case-insensitive, by label).
 * An item whose own label matches keeps all its children; otherwise only the
 * matching children stay. Parents with hits are flagged `forceOpen`.
 */
export const searchNav = (groups, query) => {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map((group) => {
      const items = group.items
        .map((item) => {
          const selfHit = item.label.toLowerCase().includes(q);
          if (!Array.isArray(item.children)) return selfHit ? item : null;
          const childHits = item.children.filter((c) => c.label.toLowerCase().includes(q));
          if (selfHit) return { ...item, forceOpen: true };
          return childHits.length > 0 ? { ...item, children: childHits, forceOpen: true } : null;
        })
        .filter(Boolean);
      return items.length > 0 ? { ...group, items } : null;
    })
    .filter(Boolean);
};

/** Format a badge count: null when hidden (0 / missing), "99+" above 99. */
export const formatBadge = (count) => {
  const n = Number(count) || 0;
  if (n <= 0) return null;
  return n > 99 ? '99+' : String(n);
};
