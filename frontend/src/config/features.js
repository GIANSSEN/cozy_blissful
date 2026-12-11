/**
 * Feature flags for modules that are not live yet.
 *
 * Read once from Vite env at build time. Every flag defaults to OFF:
 * a module only appears (nav item AND route) when its variable is exactly "true".
 *
 *   VITE_FEATURE_POS=true        → Point of Sale
 *   VITE_FEATURE_INVENTORY=true  → Inventory + Service Recipes
 *   VITE_FEATURE_REPORTS=true    → Reports
 *   VITE_FEATURE_SMS=true        → SMS Logs
 */
const env = import.meta.env || {};

const flag = (name) => String(env[name] ?? '').trim().toLowerCase() === 'true';

export const FEATURES = Object.freeze({
  pos: flag('VITE_FEATURE_POS'),
  inventory: flag('VITE_FEATURE_INVENTORY'),
  reports: flag('VITE_FEATURE_REPORTS'),
  sms: flag('VITE_FEATURE_SMS'),
});

/** True when the named flag is on. Items without a flag are always enabled. */
export const isFeatureEnabled = (name) => (name ? Boolean(FEATURES[name]) : true);
