/**
 * Shared helpers for the inventory screens (admin + staff).
 * Formatting is Philippine-peso / en-PH; quantities always carry their unit.
 */

/** API base for the current portal: '/admin/inventory' or '/staff/inventory'. */
export const invBase = (portal) => (portal === 'staff' ? '/staff/inventory' : '/admin/inventory');

const pesoFmt = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 });
const shortFmt = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });

export const peso = (n) => pesoFmt.format(Number(n) || 0);
export const num = (n) => qtyFmt.format(Number(n) || 0);

/** "1,250 ml" */
export const qty = (n, unit) => `${num(n)}${unit ? ` ${unit}` : ''}`;

/** Purchase-unit name without its size: "bottle 1L" → "bottle", "box 100" → "box". */
export const purchaseNoun = (purchaseUnit = '') => {
  const word = String(purchaseUnit).trim().split(/[\s(]/)[0] || 'unit';
  return word.toLowerCase();
};

const plural = (word, n) => (Math.abs(n - 1) < 1e-9 ? word : (/(s|x|ch|sh)$/.test(word) ? `${word}es` : `${word}s`));

/** "≈ 1.25 bottles" for a usage-unit quantity, or '' when the purchase unit is the usage unit. */
export const purchaseEquivalent = (usageQty, item) => {
  const per = Number(item?.units_per_purchase) || 0;
  if (per <= 0 || per === 1) return '';
  const n = (Number(usageQty) || 0) / per;
  const noun = purchaseNoun(item.purchase_unit);
  return `≈ ${shortFmt.format(n)} ${plural(noun, n)}`;
};

/** "1,250 ml ≈ 1.25 bottles" */
export const qtyWithPurchase = (usageQty, item) => {
  const eq = purchaseEquivalent(usageQty, item);
  return `${qty(usageQty, item?.usage_unit)}${eq ? ` ${eq}` : ''}`;
};

export const dateFmt = (iso, withTime = false) => {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-PH', withTime
    ? { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric', year: 'numeric' });
};

/** Today as YYYY-MM-DD in local time. */
export const todayIso = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Tabs of the inventory page (?tab=). */
export const INVENTORY_TABS = { items: 'Stock Items', deliveries: 'Deliveries & Orders', suppliers: 'Suppliers', counts: 'Stock Count' };
export const inventoryTabLabel = (tab) => INVENTORY_TABS[tab] || INVENTORY_TABS.items;

export const CATEGORY_LABELS = { massage: 'Massage', facial: 'Facial', nails: 'Nails', general: 'General', retail: 'Retail' };
export const TYPE_LABELS = { backbar: 'Back-bar', retail: 'Retail', both: 'Back-bar & retail' };
export const UNIT_LABELS = { ml: 'ml (millilitres)', g: 'g (grams)', pcs: 'pcs (pieces)', application: 'application (uses)' };

export const MOVEMENT_LABELS = {
  delivery: 'Delivery',
  service_usage: 'Service usage',
  pos_sale: 'POS sale',
  adjustment_in: 'Adjustment in',
  adjustment_out: 'Adjustment out',
  waste: 'Waste',
  expired: 'Expired',
  return_to_supplier: 'Return to supplier',
  reversal: 'Reversal',
};

/** Tailwind classes per status — light + dark, AA contrast. */
export const STATUS_META = {
  ok:       { label: 'OK',       cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800' },
  low:      { label: 'Low',      cls: 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800' },
  out:      { label: 'Out',      cls: 'bg-red-50 text-red-800 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800' },
  expiring: { label: 'Expiring', cls: 'bg-orange-50 text-orange-900 ring-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:ring-orange-800' },
  // documents
  draft:              { label: 'Draft',              cls: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700' },
  ordered:            { label: 'Ordered',            cls: 'bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800' },
  partially_received: { label: 'Partly received',    cls: 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800' },
  received:           { label: 'Received',           cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800' },
  cancelled:          { label: 'Cancelled',          cls: 'bg-slate-100 text-slate-500 ring-slate-200 line-through dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700' },
  submitted:          { label: 'Submitted',          cls: 'bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800' },
  approved:           { label: 'Approved',           cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800' },
  // batches
  active:      { label: 'Active',      cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800' },
  depleted:    { label: 'Used up',     cls: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700' },
  expired:     { label: 'Expired',     cls: 'bg-red-50 text-red-800 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800' },
  written_off: { label: 'Written off', cls: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700' },
};

/** First useful message of an API error (422 field errors included). */
export const apiError = (err, fallback = 'Something went wrong. Please try again.') => {
  const data = err?.response?.data;
  if (data?.errors && typeof data.errors === 'object') {
    const first = Object.values(data.errors).flat()[0];
    if (first) return String(first);
  }
  if (data?.message) return String(data.message);
  if (err?.code === 'ECONNABORTED') return 'The server took too long to answer. Please try again.';
  if (!err?.response) return 'Cannot reach the server. Check your connection.';
  return fallback;
};

/** Field errors map from a 422 response: { 'lines.0.qty_received': 'msg' } */
export const fieldErrors = (err) => {
  const errors = err?.response?.data?.errors;
  if (!errors || typeof errors !== 'object') return {};
  return Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, Array.isArray(v) ? v[0] : String(v)]));
};

/** Permission flags for the screens, from AuthContext.can(). */
export const invPerms = (can) => ({
  view: can('view-inventory'),
  manage: can('manage-inventory'),
  receive: can('receive-deliveries') || can('manage-inventory'),
  suppliers: can('manage-suppliers'),
  approve: can('approve-stock-counts'),
  reports: can('view-inventory-reports'),
});

/** Downloads a CSV report through the authenticated API client. */
export const downloadCsv = async (API, url, params, filename) => {
  const res = await API.get(url, { params: { ...params, format: 'csv' }, responseType: 'blob', skipCache: true });
  const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
};
