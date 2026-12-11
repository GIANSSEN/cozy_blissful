import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes, AlertTriangle, PackageX, CalendarClock, Wallet, Plus, Download, Pencil, Power,
  SlidersHorizontal, Trash2, Undo2, History, Package, FilterX,
} from 'lucide-react';
import API from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import {
  invBase, peso, qty, qtyWithPurchase, purchaseEquivalent, dateFmt, apiError, fieldErrors, todayIso,
  CATEGORY_LABELS, TYPE_LABELS, UNIT_LABELS, MOVEMENT_LABELS,
} from './invShared';
import {
  cardCls, inputCls, invalidCls, Btn, Badge, Kpi, Field, SearchInput, Select, EmptyState, SkeletonRows,
  Pagination, FormModal, Drawer, Stat, ErrorBanner,
} from './invUi';

const useDebounced = (value, ms = 300) => {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
};

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'ok', label: 'OK' },
  { value: 'low', label: 'Low' },
  { value: 'out', label: 'Out of stock' },
  { value: 'expiring', label: 'Expiring soon' },
];
const CATEGORY_OPTIONS = [{ value: '', label: 'All categories' }, ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))];
const TYPE_OPTIONS = [{ value: '', label: 'All types' }, ...Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))];
const ACTIVE_OPTIONS = [{ value: '1', label: 'Active items' }, { value: '0', label: 'Deactivated' }, { value: 'all', label: 'All items' }];

export default function StockItemsTab({ portal = 'admin', perms }) {
  const base = invBase(portal);
  const { toast } = useToast();

  const [summary, setSummary] = useState(null);
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [active, setActive] = useState('1');
  const [page, setPage] = useState(1);
  const [suppliers, setSuppliers] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null); // null | {} (new) | item (edit)
  const [exporting, setExporting] = useState(false);
  const debounced = useDebounced(search);
  const reqId = useRef(0);

  const params = useMemo(() => ({
    search: debounced || undefined, category: category || undefined, status: status || undefined,
    type: type || undefined, active, page, per_page: 25,
  }), [debounced, category, status, type, active, page]);

  const loadSummary = useCallback(() => {
    if (!perms.view) return;
    API.get(`${base}/summary`, { skipCache: true }).then((r) => setSummary(r.data)).catch(() => {});
  }, [base, perms.view]);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    setError('');
    try {
      const res = await API.get(`${base}/items`, { params, skipCache: true });
      if (id !== reqId.current) return;
      setRows(res.data.data || []);
      setMeta(res.data.meta || null);
    } catch (err) {
      if (id === reqId.current) setError(apiError(err, 'Could not load the stock items.'));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [base, params]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadSummary(); }, [loadSummary]);
  useEffect(() => { setPage(1); }, [debounced, category, status, type, active]);
  useEffect(() => {
    API.get(`${base}/suppliers`, { params: { active: '1', per_page: 100 } })
      .then((r) => setSuppliers(r.data.data || [])).catch(() => {});
  }, [base]);

  const refreshAll = useCallback(() => { load(); loadSummary(); }, [load, loadSummary]);
  const hasFilters = Boolean(search || category || status || type || active !== '1');
  const clearFilters = () => { setSearch(''); setCategory(''); setStatus(''); setType(''); setActive('1'); };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = [];
      let p = 1;
      let last = 1;
      do {
        const res = await API.get(`${base}/items`, { params: { ...params, page: p, per_page: 100 }, skipCache: true });
        all.push(...(res.data.data || []));
        last = res.data.meta?.last_page || 1;
        p += 1;
      } while (p <= last && p <= 50);
      const head = ['SKU', 'Name', 'Category', 'Type', 'On hand', 'Usage unit', 'Purchase unit', 'On hand (purchase units)', 'Reorder point', 'Par level', 'Status', 'Avg cost (PHP)', 'Value (PHP)', 'Supplier'];
      const esc = (v) => {
        let s = v === null || v === undefined ? '' : String(v);
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = all.map((i) => [i.sku, i.name, CATEGORY_LABELS[i.category], TYPE_LABELS[i.type], i.on_hand, i.usage_unit, i.purchase_unit, i.on_hand_purchase, i.reorder_point, i.par_level, i.status, i.cost_per_usage_unit, i.stock_value, i.supplier_name].map(esc).join(','));
      const blob = new Blob([`﻿${head.join(',')}\n${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = `stock-items-${todayIso()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      toast.success(`Exported ${all.length} item${all.length === 1 ? '' : 's'}.`);
    } catch (err) {
      toast.error(apiError(err, 'Export failed.'));
    } finally {
      setExporting(false);
    }
  };

  const days = summary?.expiry_warning_days ?? 30;

  return (
    <div className="space-y-4 min-w-0">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <Kpi icon={Boxes} label="Total items" value={summary?.total_items ?? '—'} loading={!summary} onClick={() => setStatus('')} active={status === ''} />
        <Kpi icon={AlertTriangle} label="Low stock" tone="warn" value={summary?.low_stock ?? '—'} loading={!summary} onClick={() => setStatus(status === 'low' ? '' : 'low')} active={status === 'low'} />
        <Kpi icon={PackageX} label="Out of stock" tone="danger" value={summary?.out_of_stock ?? '—'} loading={!summary} onClick={() => setStatus(status === 'out' ? '' : 'out')} active={status === 'out'} />
        <Kpi icon={CalendarClock} label={`Expiring ≤ ${days} days`} tone="orange" value={summary?.expiring ?? '—'} loading={!summary}
          hint={summary?.expired_batches ? `${summary.expired_batches} expired batch${summary.expired_batches === 1 ? '' : 'es'} to write off` : undefined}
          onClick={() => setStatus(status === 'expiring' ? '' : 'expiring')} active={status === 'expiring'} />
        <div className="col-span-2 sm:col-span-1">
          <Kpi icon={Wallet} label="Stock value" tone="good" value={summary ? peso(summary.stock_value) : '—'} loading={!summary} hint="On hand × average cost" />
        </div>
      </div>

      {/* Toolbar */}
      <div className={`${cardCls} p-3 sm:p-4`}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
          <SearchInput value={search} onChange={setSearch} placeholder="Search name or SKU…" label="Search stock items" className="sm:col-span-2 lg:col-span-1" />
          <Select label="Category" value={category} onChange={setCategory} options={CATEGORY_OPTIONS} />
          <Select label="Status" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
          <Select label="Type" value={type} onChange={setType} options={TYPE_OPTIONS} />
          <Select label="Active" value={active} onChange={setActive} options={ACTIVE_OPTIONS} />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
            {loading ? 'Loading…' : `${meta?.total ?? rows.length} item${(meta?.total ?? rows.length) === 1 ? '' : 's'}`}
          </p>
          <div className="flex flex-wrap gap-2">
            {hasFilters && <Btn variant="ghost" size="sm" icon={FilterX} onClick={clearFilters}>Clear filters</Btn>}
            <Btn variant="secondary" size="sm" icon={Download} onClick={exportCsv} busy={exporting} disabled={!rows.length}>Export CSV</Btn>
            {perms.manage && <Btn size="sm" icon={Plus} onClick={() => setForm({})}>Add item</Btn>}
          </div>
        </div>
      </div>

      <ErrorBanner message={error} onRetry={load} />

      {/* Table (md+) / cards (phones) */}
      <div className={`${cardCls} overflow-hidden`}>
        {loading && !rows.length ? <SkeletonRows rows={6} cols={6} /> : !rows.length ? (
          <EmptyState
            icon={Package}
            title={hasFilters ? 'No items match these filters' : 'No stock items yet'}
            text={hasFilters ? 'Try another search or clear the filters.' : perms.manage ? 'Add the products you use and sell to start tracking stock.' : 'The admin has not added any items yet.'}
            action={hasFilters ? <Btn variant="secondary" onClick={clearFilters}>Clear filters</Btn> : perms.manage ? <Btn icon={Plus} onClick={() => setForm({})}>Add item</Btn> : null}
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <caption className="sr-only">Stock items</caption>
                <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th scope="col" className="px-4 py-3">Item</th>
                    <th scope="col" className="px-4 py-3">Category</th>
                    <th scope="col" className="px-4 py-3 text-right">On hand</th>
                    <th scope="col" className="px-4 py-3 text-right">Reorder at</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="px-4 py-3 text-right">Avg cost</th>
                    <th scope="col" className="px-4 py-3 text-right">Value</th>
                  </tr>
                </thead>
                <tbody className={`divide-y divide-slate-100 dark:divide-slate-800 ${loading ? 'opacity-60' : ''}`}>
                  {rows.map((i) => (
                    <tr key={i.id} onClick={() => setOpenId(i.id)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-3">
                        <button type="button" onClick={(e) => { e.stopPropagation(); setOpenId(i.id); }}
                          className="text-left font-bold text-slate-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded dark:text-white">
                          {i.name}
                        </button>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{i.sku}</span> · {TYPE_LABELS[i.type]}{!i.is_active && ' · Deactivated'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{CATEGORY_LABELS[i.category]}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <div className="font-bold text-slate-900 dark:text-white">{qty(i.on_hand, i.usage_unit)}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{purchaseEquivalent(i.on_hand, i)}</div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">{qty(i.reorder_point, i.usage_unit)}</td>
                      <td className="px-4 py-3"><Badge status={i.status} /></td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">{peso(i.cost_per_usage_unit)}<span className="text-xs text-slate-500">/{i.usage_unit}</span></td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">{peso(i.stock_value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((i) => (
                <li key={i.id}>
                  <button type="button" onClick={() => setOpenId(i.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left active:bg-slate-50 dark:active:bg-slate-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-bold text-slate-900 dark:text-white">{i.name}</span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400"><span className="font-mono">{i.sku}</span> · {CATEGORY_LABELS[i.category]}</div>
                      <div className="mt-1 text-sm tabular-nums text-slate-800 dark:text-slate-200">
                        <span className="font-bold">{qty(i.on_hand, i.usage_unit)}</span>
                        <span className="text-xs text-slate-500 dark:text-slate-400"> {purchaseEquivalent(i.on_hand, i)}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge status={i.status} />
                      <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-300">{peso(i.stock_value)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination meta={meta} onPage={setPage} />
          </>
        )}
      </div>

      <ItemDrawer
        base={base}
        itemId={openId}
        perms={perms}
        onClose={() => setOpenId(null)}
        onEdit={(item) => setForm(item)}
        onChanged={refreshAll}
      />

      <ItemFormModal
        base={base}
        item={form}
        suppliers={suppliers}
        onClose={() => setForm(null)}
        onSaved={(saved) => { setForm(null); refreshAll(); if (saved?.id) setOpenId(saved.id); }}
      />
    </div>
  );
}

/* ───────────────────────── Item drawer ───────────────────────── */

function ItemDrawer({ base, itemId, perms, onClose, onEdit, onChanged }) {
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [moves, setMoves] = useState(null);
  const [movePage, setMovePage] = useState(1);
  const [moveType, setMoveType] = useState('');
  const [action, setAction] = useState(null); // {kind:'adjust'|'writeoff'|'return', batch?}
  const [toggling, setToggling] = useState(false);

  const load = useCallback(async () => {
    if (!itemId) return;
    setError('');
    try {
      const res = await API.get(`${base}/items/${itemId}`, { skipCache: true });
      setData(res.data);
    } catch (err) {
      setError(apiError(err, 'Could not load this item.'));
    }
  }, [base, itemId]);

  const loadMoves = useCallback(async () => {
    if (!itemId) return;
    try {
      const res = await API.get(`${base}/items/${itemId}/movements`, { params: { page: movePage, type: moveType || undefined }, skipCache: true });
      setMoves(res.data);
    } catch {
      setMoves({ data: [], meta: null });
    }
  }, [base, itemId, movePage, moveType]);

  useEffect(() => {
    setData(null); setMoves(null); setMovePage(1); setMoveType('');
    if (itemId) load();
  }, [itemId, load]);
  useEffect(() => { if (itemId) loadMoves(); }, [itemId, loadMoves]);

  const item = data?.item;
  const afterAction = () => { setAction(null); load(); loadMoves(); onChanged(); };

  const toggle = async () => {
    setToggling(true);
    try {
      const res = await API.post(`${base}/items/${item.id}/toggle-status`);
      toast.success(res.data.message);
      load(); onChanged();
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setToggling(false);
    }
  };

  return (
    <>
      <Drawer
        open={Boolean(itemId)}
        onClose={onClose}
        title={item ? item.name : 'Loading…'}
        subtitle={item ? `${item.sku} · ${CATEGORY_LABELS[item.category]} · ${TYPE_LABELS[item.type]}` : ''}
        footer={item && perms.manage ? (
          <>
            <Btn icon={SlidersHorizontal} onClick={() => setAction({ kind: 'adjust' })}>Adjust stock</Btn>
            <Btn variant="secondary" icon={Pencil} onClick={() => onEdit(item)}>Edit</Btn>
            <Btn variant="ghost" icon={Power} onClick={toggle} busy={toggling}>{item.is_active ? 'Deactivate' : 'Activate'}</Btn>
          </>
        ) : null}
      >
        <ErrorBanner message={error} onRetry={load} />
        {!item && !error && <SkeletonRows rows={5} cols={3} />}
        {item && (
          <div className="space-y-6">
            <section aria-label="Stock summary" className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-900">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">On hand</p>
                  <p className="text-2xl font-black tabular-nums text-slate-900 dark:text-white">{qty(item.on_hand, item.usage_unit)}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{purchaseEquivalent(item.on_hand, item) || item.purchase_unit}</p>
                </div>
                <Badge status={item.status} className="text-sm" />
              </div>
              {item.expired_qty > 0 && (
                <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 dark:bg-red-950/50 dark:text-red-300">
                  {qty(item.expired_qty, item.usage_unit)} has expired and is not counted. Write it off below.
                </p>
              )}
              <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Stat label="Reorder point" value={qty(item.reorder_point, item.usage_unit)} />
                <Stat label="Par level" value={qty(item.par_level, item.usage_unit)} />
                <Stat label="Suggested order" value={data.suggested_order_qty > 0 ? `${data.suggested_order_qty} × ${item.purchase_unit}` : 'Nothing to order'} />
                <Stat label="Avg cost" value={`${peso(item.cost_per_usage_unit)} / ${item.usage_unit}`} />
                <Stat label="Stock value" value={peso(item.stock_value)} />
                <Stat label="Purchase unit" value={`${item.purchase_unit} = ${qty(item.units_per_purchase, item.usage_unit)}`} />
                <Stat label="Supplier" value={item.supplier_name || 'None set'} />
                {item.selling_price !== null && <Stat label="Selling price" value={peso(item.selling_price)} />}
                <Stat label="Tracks expiry" value={item.track_expiry ? 'Yes' : 'No'} />
              </dl>
            </section>

            <section aria-labelledby="inv-batches">
              <h3 id="inv-batches" className="mb-2 text-sm font-black uppercase tracking-wide text-slate-700 dark:text-slate-300">Batches</h3>
              {!data.batches.length ? (
                <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-400">
                  No stock received yet.
                </p>
              ) : (
                <ul className="space-y-2">
                  {data.batches.map((b) => {
                    const canAct = perms.manage && b.qty_remaining > 0 && (b.status === 'active' || b.status === 'expired');
                    return (
                      <li key={b.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900 dark:text-white">{b.batch_no || 'No batch no.'}</span>
                              <Badge status={b.is_expired && b.status === 'active' ? 'expired' : b.status} />
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              Received {dateFmt(b.received_at)}{b.delivery_no ? ` · ${b.delivery_no}` : ''}
                              {b.expiry_date && <> · Expires {dateFmt(b.expiry_date)}{b.days_to_expiry !== null && b.days_to_expiry >= 0 && b.days_to_expiry <= 30 && <span className="font-bold text-orange-800 dark:text-orange-300"> ({b.days_to_expiry === 0 ? 'today' : `${b.days_to_expiry} d`})</span>}</>}
                            </p>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="font-bold text-slate-900 dark:text-white">{qty(b.qty_remaining, item.usage_unit)}</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">of {qty(b.qty_received, item.usage_unit)} · {peso(b.unit_cost)}/{item.usage_unit}</div>
                          </div>
                        </div>
                        {canAct && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Btn variant="secondary" size="sm" icon={Trash2} onClick={() => setAction({ kind: 'writeoff', batch: b })}>Write off</Btn>
                            {b.delivery_no && <Btn variant="ghost" size="sm" icon={Undo2} onClick={() => setAction({ kind: 'return', batch: b })}>Return to supplier</Btn>}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {data.used_in.length > 0 && (
              <section aria-labelledby="inv-used-in">
                <h3 id="inv-used-in" className="mb-2 text-sm font-black uppercase tracking-wide text-slate-700 dark:text-slate-300">Used in services</h3>
                <ul className="flex flex-wrap gap-2">
                  {data.used_in.map((u) => (
                    <li key={u.service_id} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                      {u.service_name} · {qty(u.quantity, item.usage_unit)}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section aria-labelledby="inv-moves">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 id="inv-moves" className="flex items-center gap-2 text-sm font-black uppercase tracking-wide text-slate-700 dark:text-slate-300">
                  <History className="h-4 w-4" aria-hidden="true" /> Movement history
                </h3>
                <Select label="Movement type" value={moveType} onChange={(v) => { setMoveType(v); setMovePage(1); }} className="!w-auto"
                  options={[{ value: '', label: 'All movements' }, ...Object.entries(MOVEMENT_LABELS).map(([value, label]) => ({ value, label }))]} />
              </div>
              {!moves ? <SkeletonRows rows={3} cols={3} /> : !moves.data.length ? (
                <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-400">No movements yet.</p>
              ) : (
                <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {moves.data.map((m) => (
                      <li key={m.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 dark:text-white">
                            {MOVEMENT_LABELS[m.type] || m.type}
                            {m.is_shortfall && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-bold text-red-800 dark:bg-red-950 dark:text-red-300">Shortfall</span>}
                          </p>
                          <p className="truncate text-xs text-slate-600 dark:text-slate-400">
                            {dateFmt(m.created_at, true)}{m.reference ? ` · ${m.reference}` : ''}{m.batch_no ? ` · ${m.batch_no}` : ''}{m.user_name ? ` · ${m.user_name}` : ''}
                          </p>
                          {m.reason && !m.is_shortfall && <p className="text-xs italic text-slate-600 dark:text-slate-400">“{m.reason}”</p>}
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className={`text-sm font-black ${m.quantity >= 0 ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`}>
                            {m.quantity > 0 ? '+' : ''}{qty(m.quantity, item.usage_unit)}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">{peso(m.total_cost)}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <Pagination meta={moves.meta} onPage={setMovePage} />
                </div>
              )}
            </section>
          </div>
        )}
      </Drawer>

      {item && action?.kind === 'adjust' && <AdjustModal base={base} item={item} onClose={() => setAction(null)} onDone={afterAction} />}
      {item && (action?.kind === 'writeoff' || action?.kind === 'return') && (
        <BatchOutModal base={base} item={item} batch={action.batch} kind={action.kind} onClose={() => setAction(null)} onDone={afterAction} />
      )}
    </>
  );
}

/* ───────────────────────── Adjust / write-off ───────────────────────── */

function AdjustModal({ base, item, onClose, onDone }) {
  const { toast } = useToast();
  const [direction, setDirection] = useState('in');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [expiry, setExpiry] = useState('');
  const [batchNo, setBatchNo] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const n = Number(quantity) || 0;
  const after = direction === 'in' ? item.on_hand + n : item.on_hand - n;

  const submit = async () => {
    const e = {};
    if (!(n > 0)) e.quantity = 'Enter a quantity greater than 0.';
    if (direction === 'out' && n > item.on_hand) e.quantity = `Only ${qty(item.on_hand, item.usage_unit)} is on hand.`;
    if (reason.trim().length < 3) e.reason = 'Please give a reason (at least 3 characters).';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const res = await API.post(`${base}/items/${item.id}/adjust`, {
        direction, quantity: n, reason: reason.trim(),
        expiry_date: direction === 'in' && expiry ? expiry : undefined,
        batch_no: direction === 'in' && batchNo ? batchNo : undefined,
      });
      toast.success(res.data.message);
      onDone();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormModal open onClose={onClose} busy={busy} onSubmit={submit} icon={SlidersHorizontal}
      title={`Adjust ${item.name}`} subtitle={`On hand now: ${qtyWithPurchase(item.on_hand, item)}`}
      submitLabel={direction === 'in' ? 'Add stock' : 'Take out stock'} submitVariant={direction === 'out' ? 'danger' : 'primary'}>
      <fieldset>
        <legend className="mb-1 text-xs font-bold text-slate-700 dark:text-slate-300">Direction</legend>
        <div className="grid grid-cols-2 gap-2">
          {[['in', 'Add (found, correction)'], ['out', 'Take out (lost, used)']].map(([v, l]) => (
            <label key={v} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${direction === v ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-200' : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'}`}>
              <input type="radio" name="direction" value={v} checked={direction === v} onChange={() => setDirection(v)} className="accent-emerald-700" />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label={`Quantity (${item.usage_unit})`} required error={errors.quantity}
        hint={n > 0 ? `After: ${qtyWithPurchase(Math.max(after, 0), item)}` : purchaseEquivalent(item.units_per_purchase, item) && `1 ${item.purchase_unit} = ${qty(item.units_per_purchase, item.usage_unit)}`}>
        <input type="number" inputMode="decimal" min="0" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={inputCls + (errors.quantity ? invalidCls : '')} />
      </Field>
      {direction === 'in' && item.track_expiry && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Batch / lot no." error={errors.batch_no}><input value={batchNo} onChange={(e) => setBatchNo(e.target.value)} maxLength={60} className={inputCls} /></Field>
          <Field label="Expiry date" error={errors.expiry_date}><input type="date" min={todayIso()} value={expiry} onChange={(e) => setExpiry(e.target.value)} className={inputCls} /></Field>
        </div>
      )}
      <Field label="Reason" required error={errors.reason} hint="Kept in the stock history and the audit log.">
        <textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} py-2` + (errors.reason ? invalidCls : '')} placeholder="e.g. Found a sealed bottle in storage" />
      </Field>
      {direction === 'out' && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">Stock is taken from the batch that expires first. This cannot be undone — post an opposite adjustment if needed.</p>}
    </FormModal>
  );
}

function BatchOutModal({ base, item, batch, kind, onClose, onDone }) {
  const { toast } = useToast();
  const [type, setType] = useState(batch.status === 'expired' || batch.is_expired ? 'expired' : 'waste');
  const [quantity, setQuantity] = useState(String(batch.qty_remaining));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const isReturn = kind === 'return';

  const submit = async () => {
    const n = Number(quantity) || 0;
    const e = {};
    if (!(n > 0)) e.quantity = 'Enter a quantity greater than 0.';
    else if (n > batch.qty_remaining) e.quantity = `This batch only has ${qty(batch.qty_remaining, item.usage_unit)}.`;
    if (reason.trim().length < 3) e.reason = 'Please give a reason (at least 3 characters).';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const res = isReturn
        ? await API.post(`${base}/batches/${batch.id}/return`, { quantity: n, reason: reason.trim() })
        : await API.post(`${base}/batches/${batch.id}/write-off`, { type, quantity: n, reason: reason.trim() });
      toast.success(res.data.message);
      onDone();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormModal open onClose={onClose} busy={busy} onSubmit={submit} icon={isReturn ? Undo2 : Trash2} submitVariant="danger"
      title={isReturn ? 'Return to supplier' : 'Write off stock'}
      subtitle={`${item.name} · batch ${batch.batch_no || '—'} · ${qty(batch.qty_remaining, item.usage_unit)} left`}
      submitLabel={isReturn ? 'Record return' : 'Write off'}>
      {!isReturn && (
        <Field label="Why is it leaving?" required>
          <Select label="Write-off type" value={type} onChange={setType} options={[{ value: 'waste', label: 'Waste (spilled, damaged, contaminated)' }, { value: 'expired', label: 'Expired' }]} />
        </Field>
      )}
      <Field label={`Quantity (${item.usage_unit})`} required error={errors.quantity}>
        <input type="number" inputMode="decimal" min="0" step="any" max={batch.qty_remaining} value={quantity} onChange={(e) => setQuantity(e.target.value)} className={inputCls + (errors.quantity ? invalidCls : '')} />
      </Field>
      <Field label="Reason" required error={errors.reason}>
        <textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} py-2` + (errors.reason ? invalidCls : '')}
          placeholder={isReturn ? 'e.g. Wrong scent delivered' : 'e.g. Bottle dropped and broke'} />
      </Field>
      <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-800 dark:bg-red-950/50 dark:text-red-300">This removes the stock for good and is recorded in the history. It cannot be undone.</p>
    </FormModal>
  );
}

/* ───────────────────────── Item form ───────────────────────── */

const EMPTY_ITEM = {
  sku: '', name: '', category: 'massage', type: 'backbar', usage_unit: 'ml', purchase_unit: '', units_per_purchase: '',
  selling_price: '', reorder_point: '', par_level: '', track_expiry: false, default_supplier_id: '', is_active: true,
};

function ItemFormModal({ base, item, suppliers, onClose, onSaved }) {
  const { toast } = useToast();
  const isEdit = Boolean(item?.id);
  const [f, setF] = useState(EMPTY_ITEM);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!item) return;
    setErrors({});
    setF(isEdit ? {
      ...EMPTY_ITEM, ...item,
      selling_price: item.selling_price ?? '', default_supplier_id: item.default_supplier_id ?? '',
    } : EMPTY_ITEM);
  }, [item, isEdit]);

  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));
  const retail = f.type === 'retail' || f.type === 'both';

  const submit = async () => {
    const e = {};
    if (!f.sku.trim()) e.sku = 'Enter a SKU (e.g. OIL-001).';
    if (f.name.trim().length < 2) e.name = 'Enter the item name.';
    if (!f.purchase_unit.trim()) e.purchase_unit = 'How is it bought? e.g. "bottle 1L".';
    if (!(Number(f.units_per_purchase) > 0)) e.units_per_purchase = 'Must be more than 0.';
    if (f.reorder_point === '' || Number(f.reorder_point) < 0) e.reorder_point = 'Enter 0 or more.';
    if (f.par_level === '' || Number(f.par_level) < Number(f.reorder_point || 0)) e.par_level = 'Must be at least the reorder point.';
    if (retail && (f.selling_price === '' || Number(f.selling_price) < 0)) e.selling_price = 'Retail items need a selling price.';
    setErrors(e);
    if (Object.keys(e).length) return;

    setBusy(true);
    const payload = {
      ...f,
      units_per_purchase: Number(f.units_per_purchase), reorder_point: Number(f.reorder_point), par_level: Number(f.par_level),
      selling_price: retail ? Number(f.selling_price) : null, default_supplier_id: f.default_supplier_id ? Number(f.default_supplier_id) : null,
    };
    try {
      const res = isEdit ? await API.put(`${base}/items/${item.id}`, payload) : await API.post(`${base}/items`, payload);
      toast.success(res.data.message);
      onSaved(res.data.item);
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const err = (k) => (errors[k] ? invalidCls : '');

  return (
    <FormModal open={Boolean(item)} onClose={onClose} busy={busy} onSubmit={submit} icon={Package} maxWidth="max-w-2xl"
      title={isEdit ? `Edit ${item.name}` : 'Add stock item'}
      subtitle="Stock is tracked in the usage unit; deliveries are entered in purchase units."
      submitLabel={isEdit ? 'Save changes' : 'Add item'}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="SKU" required error={errors.sku} hint="Letters, numbers, dashes"><input value={f.sku} onChange={set('sku')} maxLength={40} autoCapitalize="characters" className={`${inputCls} font-mono uppercase${err('sku')}`} /></Field>
        <Field label="Name" required error={errors.name} className="sm:col-span-2"><input value={f.name} onChange={set('name')} maxLength={150} className={inputCls + err('name')} /></Field>
        <Field label="Category" required><Select label="Category" value={f.category} onChange={set('category')} options={Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Type" required><Select label="Type" value={f.type} onChange={set('type')} options={Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Usage unit" required error={errors.usage_unit} hint={isEdit ? 'Locked once stock has moved' : undefined}>
          <Select label="Usage unit" value={f.usage_unit} onChange={set('usage_unit')} options={Object.entries(UNIT_LABELS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Purchase unit" required error={errors.purchase_unit} hint='e.g. "bottle 1L", "box 100"'><input value={f.purchase_unit} onChange={set('purchase_unit')} maxLength={40} className={inputCls + err('purchase_unit')} /></Field>
        <Field label={`${f.usage_unit} per purchase unit`} required error={errors.units_per_purchase} hint={f.purchase_unit && Number(f.units_per_purchase) > 0 ? `1 ${f.purchase_unit} = ${qty(f.units_per_purchase, f.usage_unit)}` : 'e.g. 1000 for a 1 L bottle in ml'}>
          <input type="number" inputMode="decimal" min="0" step="any" value={f.units_per_purchase} onChange={set('units_per_purchase')} className={inputCls + err('units_per_purchase')} />
        </Field>
        <Field label="Default supplier" error={errors.default_supplier_id}>
          <Select label="Default supplier" value={String(f.default_supplier_id ?? '')} onChange={set('default_supplier_id')} options={[{ value: '', label: 'None' }, ...suppliers.map((s) => ({ value: String(s.id), label: s.name }))]} />
        </Field>
        <Field label={`Reorder point (${f.usage_unit})`} required error={errors.reorder_point} hint="Alert when stock falls to this">
          <input type="number" inputMode="decimal" min="0" step="any" value={f.reorder_point} onChange={set('reorder_point')} className={inputCls + err('reorder_point')} />
        </Field>
        <Field label={`Par level (${f.usage_unit})`} required error={errors.par_level} hint="A full shelf; orders top up to this">
          <input type="number" inputMode="decimal" min="0" step="any" value={f.par_level} onChange={set('par_level')} className={inputCls + err('par_level')} />
        </Field>
        {retail && (
          <Field label="Selling price (₱)" required error={errors.selling_price}>
            <input type="number" inputMode="decimal" min="0" step="0.01" value={f.selling_price} onChange={set('selling_price')} className={inputCls + err('selling_price')} />
          </Field>
        )}
      </div>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
        <input type="checkbox" checked={Boolean(f.track_expiry)} onChange={set('track_expiry')} className="mt-0.5 h-5 w-5 accent-emerald-700" />
        <span>
          <span className="block text-sm font-bold text-slate-900 dark:text-white">Track expiry dates</span>
          <span className="block text-xs text-slate-600 dark:text-slate-400">Deliveries then need a batch number and expiry date; the oldest-expiring stock is used first.</span>
        </span>
      </label>
    </FormModal>
  );
}
