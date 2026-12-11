import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, BarChart3, Wallet, ScrollText, Scale, Scissors, AlertTriangle, CalendarClock, Trash2, Truck, RefreshCw } from 'lucide-react';
import API from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { invBase, peso, num, apiError, todayIso, downloadCsv, CATEGORY_LABELS, MOVEMENT_LABELS, dateFmt } from './invShared';
import { cardCls, inputCls, Btn, Badge, Kpi, Field, Select, EmptyState, SkeletonRows, Pagination, ErrorBanner } from './invUi';

/* Which filters each report understands (mirrors InventoryReportController). */
const REPORTS = [
  { key: 'valuation', label: 'Stock valuation', icon: Wallet, text: 'What your stock is worth today, by category.', filters: ['category'] },
  { key: 'low-stock', label: 'Low stock', icon: AlertTriangle, text: 'Items at or below their reorder point and what to order.', filters: ['category', 'supplier'] },
  { key: 'expiring', label: 'Expiring batches', icon: CalendarClock, text: 'Batches that expire soon or already expired.', filters: ['category', 'days'] },
  { key: 'ledger', label: 'Stock movements', icon: ScrollText, text: 'Every stock change in the period.', filters: ['range', 'type', 'item', 'category'] },
  { key: 'usage-variance', label: 'Usage variance', icon: Scale, text: 'Expected use from recipes against what actually left the shelf.', filters: ['range', 'category'] },
  { key: 'service-cost', label: 'Service cost & margin', icon: Scissors, text: 'Product cost of completed bookings and the margin left.', filters: ['range'] },
  { key: 'waste', label: 'Waste & returns', icon: Trash2, text: 'Write-offs, expired stock and supplier returns.', filters: ['range', 'wasteType', 'category'] },
  { key: 'supplier-deliveries', label: 'Supplier deliveries', icon: Truck, text: 'What each supplier delivered in the period.', filters: ['range', 'supplier'] },
];

const SUMMARY_LABELS = {
  stock_value: ['Stock value', 'money'], expired_value: ['Expired, not written off', 'money'], items: ['Active items', 'n'],
  movements: ['Movements', 'n'], cost_in: ['Value in', 'money'], cost_out: ['Value out', 'money'],
  bookings: ['Completed bookings', 'n'], variance_cost: ['Variance cost', 'money'],
  revenue: ['Revenue', 'money'], product_cost: ['Product cost', 'money'], margin: ['Margin', 'money'],
  low: ['Low', 'n'], out: ['Out of stock', 'n'], days: ['Window (days)', 'n'], value: ['Value at risk', 'money'],
  waste: ['Waste', 'money'], expired: ['Expired', 'money'], returned: ['Returned', 'money'],
  deliveries: ['Deliveries', 'n'], total: ['Total delivered', 'money'],
};

const RIGHT = /(qty|quantity|cost|value|revenue|margin|total|_pct|items|in_stock|bookings|deliveries|lines|on_hand|reorder_point|par_level|days|shortfalls)/;

function cell(key, label, value) {
  if (value === null || value === undefined || value === '') return <span className="text-slate-400">—</span>;
  if (key === 'type') return MOVEMENT_LABELS[value] || value;
  if (key === 'status') return <Badge status={value} />;
  if (key.endsWith('_pct')) return `${num(value)}%`;
  if (key === 'expiry_date') return dateFmt(value);
  if (label.includes('₱')) return peso(value);
  if (typeof value === 'number') {
    if (key === 'variance_qty' && value > 0) return `+${num(value)}`;
    return num(value);
  }
  return String(value);
}

const tone = (key, value) => {
  if (typeof value !== 'number') return '';
  if (key === 'variance_qty' || key === 'variance_cost' || key === 'variance_pct') return value > 0 ? 'text-red-700 dark:text-red-300' : value < 0 ? 'text-emerald-800 dark:text-emerald-300' : '';
  if (key === 'margin' || key === 'margin_pct') return value < 0 ? 'text-red-700 dark:text-red-300' : '';
  if (key === 'days_left') return value < 0 ? 'text-red-700 dark:text-red-300 font-bold' : value <= 7 ? 'text-orange-800 dark:text-orange-300 font-bold' : '';
  if (key === 'quantity') return value < 0 ? 'text-red-700 dark:text-red-300' : 'text-emerald-800 dark:text-emerald-300';
  return '';
};

/** Inventory reports: picker, filters, summary tiles, table, CSV export. */
export default function InventoryReports({ portal = 'admin' }) {
  const base = invBase(portal);
  const { toast } = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [report, setReport] = useState('valuation');
  const [filters, setFilters] = useState({ from: todayIso(-29), to: todayIso(), category: '', supplier_id: '', type: '', item_id: '', days: '30' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [opts, setOpts] = useState({ suppliers: [], items: [], categories: [], movement_types: [] });

  const def = REPORTS.find((r) => r.key === report);
  const has = (f) => def.filters.includes(f);
  const rangeInvalid = has('range') && filters.from && filters.to && filters.from > filters.to;

  useEffect(() => {
    API.get(`${base}/options`, { skipCache: true })
      .then((r) => {
        setOpts({ suppliers: r.data.suppliers || [], items: r.data.items || [], categories: r.data.categories || [], movement_types: r.data.movement_types || [] });
        if (r.data.expiry_warning_days) setFilters((f) => ({ ...f, days: String(r.data.expiry_warning_days) }));
      })
      .catch(() => {});
  }, [base]);

  const params = useMemo(() => {
    const f = REPORTS.find((r) => r.key === report).filters;
    const p = {};
    if (f.includes('range')) { if (filters.from) p.from = filters.from; if (filters.to) p.to = filters.to; }
    if (f.includes('category') && filters.category) p.category = filters.category;
    if (f.includes('supplier') && filters.supplier_id) p.supplier_id = filters.supplier_id;
    if ((f.includes('type') || f.includes('wasteType')) && filters.type) p.type = filters.type;
    if (f.includes('item') && filters.item_id) p.item_id = filters.item_id;
    if (f.includes('days') && filters.days) p.days = filters.days;
    return p;
  }, [filters, report]);

  const load = useCallback(() => {
    if (rangeInvalid) return;
    setLoading(true);
    setError('');
    API.get(`${base}/reports/${report}`, { params: { ...params, page, per_page: 25 }, skipCache: true })
      .then((r) => setData(r.data))
      .catch((err) => setError(apiError(err, 'Could not load the report.')))
      .finally(() => setLoading(false));
  }, [base, report, params, page, rangeInvalid]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  const pick = (key) => {
    if (key === report) return;
    setReport(key);
    setPage(1);
    setData(null);
    setFilters((f) => ({ ...f, type: '' }));
  };
  const setF = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadCsv(API, `${base}/reports/${report}`, params, `inventory-${report}-${todayIso()}.csv`);
      toastRef.current.success('CSV downloaded.');
    } catch (err) {
      toastRef.current.error(apiError(err, 'Could not export the report.'));
    } finally {
      setExporting(false);
    }
  };

  const preset = (days) => { setFilters((f) => ({ ...f, from: todayIso(-(days - 1)), to: todayIso() })); setPage(1); };
  const columns = data?.report === report ? data.columns : [];
  const rows = data?.report === report ? data.rows : [];
  const wasteTypes = ['waste', 'expired', 'return_to_supplier'];

  return (
    <div className="space-y-4 min-w-0">
      {/* Report picker: chips scroll sideways on phones */}
      <div role="tablist" aria-label="Inventory reports" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
        {REPORTS.map((r) => {
          const Icon = r.icon;
          const active = r.key === report;
          return (
            <button key={r.key} type="button" role="tab" aria-selected={active} onClick={() => pick(r.key)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${active ? 'border-emerald-800 bg-emerald-800 text-white dark:border-emerald-600 dark:bg-emerald-600' : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'}`}>
              <Icon className="h-4 w-4" aria-hidden="true" />{r.label}
            </button>
          );
        })}
      </div>

      <section className={`${cardCls} p-4`} aria-label="Report filters">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-black text-slate-900 dark:text-white">{def.label}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{def.text}</p>
          </div>
          <div className="flex gap-2">
            <Btn variant="ghost" size="sm" icon={RefreshCw} onClick={load} disabled={loading || rangeInvalid} aria-label="Refresh report">Refresh</Btn>
            <Btn variant="secondary" size="sm" icon={Download} onClick={exportCsv} busy={exporting} disabled={rangeInvalid || !rows.length}>Export CSV</Btn>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {has('range') && (
            <>
              <Field label="From" error={rangeInvalid ? 'Must be on or before “To”.' : undefined}>
                <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => setF('from', e.target.value)} className={inputCls} />
              </Field>
              <Field label="To">
                <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => setF('to', e.target.value)} className={inputCls} />
              </Field>
            </>
          )}
          {has('category') && (
            <Field label="Category">
              <Select label="Category" value={filters.category} onChange={(v) => setF('category', v)}
                options={[{ value: '', label: 'All categories' }, ...opts.categories.map((c) => ({ value: c, label: CATEGORY_LABELS[c] || c }))]} />
            </Field>
          )}
          {has('supplier') && (
            <Field label="Supplier">
              <Select label="Supplier" value={filters.supplier_id} onChange={(v) => setF('supplier_id', v)}
                options={[{ value: '', label: 'All suppliers' }, ...opts.suppliers.map((s) => ({ value: String(s.id), label: s.name }))]} />
            </Field>
          )}
          {has('type') && (
            <Field label="Movement type">
              <Select label="Movement type" value={filters.type} onChange={(v) => setF('type', v)}
                options={[{ value: '', label: 'All types' }, ...opts.movement_types.map((t) => ({ value: t, label: MOVEMENT_LABELS[t] || t }))]} />
            </Field>
          )}
          {has('wasteType') && (
            <Field label="Type">
              <Select label="Type" value={filters.type} onChange={(v) => setF('type', v)}
                options={[{ value: '', label: 'All' }, ...wasteTypes.map((t) => ({ value: t, label: MOVEMENT_LABELS[t] }))]} />
            </Field>
          )}
          {has('item') && (
            <Field label="Item">
              <Select label="Item" value={filters.item_id} onChange={(v) => setF('item_id', v)}
                options={[{ value: '', label: 'All items' }, ...opts.items.map((i) => ({ value: String(i.id), label: i.name }))]} />
            </Field>
          )}
          {has('days') && (
            <Field label="Expiring within">
              <Select label="Expiring within" value={filters.days} onChange={(v) => setF('days', v)}
                options={[...new Set(['7', '14', '30', '60', '90', filters.days])].sort((a, b) => a - b).map((d) => ({ value: d, label: `${d} days` }))} />
            </Field>
          )}
        </div>
        {has('range') && (
          <div className="mt-3 flex flex-wrap gap-2" aria-label="Quick ranges">
            {[[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']].map(([d, l]) => (
              <button key={d} type="button" onClick={() => preset(d)}
                className="min-h-9 rounded-lg bg-slate-100 px-3 text-xs font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">{l}</button>
            ))}
          </div>
        )}
      </section>

      <ErrorBanner message={error} onRetry={load} />

      {data?.report === report && data.summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Object.entries(data.summary).map(([k, v]) => {
            const [label, kind] = SUMMARY_LABELS[k] || [k, 'n'];
            const negative = k === 'margin' && v < 0;
            return <Kpi key={k} label={label} value={kind === 'money' ? peso(v) : num(v)} tone={negative ? 'danger' : 'neutral'} loading={loading} />;
          })}
        </div>
      )}

      <section className={`${cardCls} overflow-hidden`} aria-label={`${def.label} results`} aria-busy={loading}>
        {data?.range && data.report === report && (
          <p className="border-b border-slate-100 px-4 py-2 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
            {dateFmt(data.range.from)} – {dateFmt(data.range.to)} · Asia/Manila time
          </p>
        )}
        {loading && !rows.length ? (
          <SkeletonRows rows={6} cols={5} />
        ) : !rows.length ? (
          <EmptyState icon={BarChart3} title="Nothing to show" text={has('range') ? 'No records in this period. Try a wider date range.' : 'No records match these filters.'} />
        ) : (
          <div className={`overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="bg-slate-50 dark:bg-slate-950">
                <tr>
                  {columns.map((c, i) => (
                    <th key={c.key} scope="col"
                      className={`whitespace-nowrap px-3 py-2.5 text-xs font-black uppercase tracking-wide text-slate-600 dark:text-slate-400 ${RIGHT.test(c.key) ? 'text-right' : 'text-left'} ${i === 0 ? 'sticky left-0 z-10 bg-slate-50 dark:bg-slate-950' : ''}`}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((row, ri) => (
                  <tr key={row.batch_id ?? ri} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    {columns.map((c, i) => (
                      <td key={c.key}
                        className={`px-3 py-2.5 text-slate-800 dark:text-slate-200 ${RIGHT.test(c.key) ? 'text-right tabular-nums whitespace-nowrap' : ''} ${i === 0 ? 'sticky left-0 bg-white font-semibold text-slate-900 dark:bg-slate-900 dark:text-white' : ''} ${c.key === 'reason' ? 'max-w-[16rem] truncate' : ''} ${tone(c.key, row[c.key])}`}
                        title={c.key === 'reason' && row[c.key] ? row[c.key] : undefined}>
                        {cell(c.key, c.label, row[c.key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data?.report === report && <Pagination meta={data.meta} onPage={setPage} />}
      </section>
      {report === 'usage-variance' && rows.length > 0 && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Positive variance means more left the shelf than the recipes explain (count shortages count as extra use). Check recipe quantities or unrecorded use.
        </p>
      )}
    </div>
  );
}
