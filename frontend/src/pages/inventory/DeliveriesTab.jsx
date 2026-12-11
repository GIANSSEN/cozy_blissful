import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardList, Truck, Plus, Wand2, PackageCheck, Send, XCircle, Pencil, Trash2, FileText, AlertTriangle,
} from 'lucide-react';
import API from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { invBase, peso, qty, num, dateFmt, apiError, fieldErrors, todayIso, CATEGORY_LABELS } from './invShared';
import {
  cardCls, inputCls, invalidCls, Btn, Badge, Field, SearchInput, Select, EmptyState, SkeletonRows,
  Pagination, FormModal, ConfirmDialog, ErrorBanner, Stat,
} from './invUi';
import ModalShell from '../../components/ui/ModalShell';

const PO_STATUS = [
  { value: 'open', label: 'Open orders' },
  { value: '', label: 'All orders' },
  { value: 'draft', label: 'Draft' },
  { value: 'ordered', label: 'Ordered' },
  { value: 'partially_received', label: 'Partly received' },
  { value: 'received', label: 'Received' },
  { value: 'cancelled', label: 'Cancelled' },
];

/** Shared lookups: active items + suppliers. */
function useOptions(base) {
  const [opts, setOpts] = useState({ items: [], suppliers: [] });
  const reload = useCallback(() => {
    API.get(`${base}/options`, { skipCache: true }).then((r) => setOpts({ items: r.data.items || [], suppliers: r.data.suppliers || [] })).catch(() => {});
  }, [base]);
  useEffect(() => { reload(); }, [reload]);
  return [opts, reload];
}

export default function DeliveriesTab({ portal = 'admin', perms }) {
  const base = invBase(portal);
  const [view, setView] = useState('orders');
  const [opts, reloadOpts] = useOptions(base);
  const [receiveFor, setReceiveFor] = useState(null); // null | {} | {po}
  const [refreshKey, setRefreshKey] = useState(0);
  const bump = () => { setRefreshKey((k) => k + 1); reloadOpts(); };

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Deliveries and orders" className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {[['orders', 'Purchase orders', ClipboardList], ['deliveries', 'Deliveries', Truck]].map(([key, label, Icon]) => (
            <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)}
              className={`inline-flex min-h-10 max-lg:min-h-11 items-center gap-2 rounded-lg px-3 sm:px-4 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${view === key ? 'bg-white text-emerald-900 shadow-sm dark:bg-slate-950 dark:text-emerald-300' : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'}`}>
              <Icon className="h-4 w-4" aria-hidden="true" />{label}
            </button>
          ))}
        </div>
        {perms.receive && <Btn icon={PackageCheck} onClick={() => setReceiveFor({})}>Receive delivery</Btn>}
      </div>

      {view === 'orders'
        ? <PurchaseOrders base={base} perms={perms} opts={opts} refreshKey={refreshKey} onChanged={bump} onReceive={(po) => setReceiveFor({ po })} />
        : <DeliveriesList base={base} refreshKey={refreshKey} />}

      {receiveFor && (
        <ReceiveModal base={base} opts={opts} initialPo={receiveFor.po || null} onClose={() => setReceiveFor(null)}
          onDone={() => { setReceiveFor(null); setView('deliveries'); bump(); }} />
      )}
    </div>
  );
}

/* ───────────────────────── Purchase orders ───────────────────────── */

function PurchaseOrders({ base, perms, opts, refreshKey, onChanged, onReceive }) {
  const { toast } = useToast();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('open');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [builder, setBuilder] = useState(null); // null | {} | po
  const [lowStock, setLowStock] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const reqId = useRef(0);

  useEffect(() => { const t = setTimeout(() => setQ(search), 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setPage(1); }, [q, status]);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    setError('');
    try {
      const res = await API.get(`${base}/purchase-orders`, { params: { status: status || undefined, search: q || undefined, page }, skipCache: true });
      if (id !== reqId.current) return;
      setRows(res.data.data || []);
      setMeta(res.data.meta);
    } catch (err) {
      if (id === reqId.current) setError(apiError(err, 'Could not load purchase orders.'));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [base, status, q, page]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const changed = () => { load(); onChanged(); };

  return (
    <>
      <div className={`${cardCls} flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:p-4`}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search PO number…" label="Search purchase orders" className="flex-1" />
        <Select label="Order status" value={status} onChange={setStatus} options={PO_STATUS} className="sm:!w-48" />
        {perms.manage && (
          <div className="flex flex-wrap gap-2">
            <Btn variant="subtle" icon={Wand2} onClick={() => setLowStock(true)}>From low stock</Btn>
            <Btn icon={Plus} onClick={() => setBuilder({})}>New order</Btn>
          </div>
        )}
      </div>

      <ErrorBanner message={error} onRetry={load} />

      <div className={`${cardCls} overflow-hidden`}>
        {loading && !rows.length ? <SkeletonRows rows={4} cols={5} /> : !rows.length ? (
          <EmptyState icon={ClipboardList} title="No purchase orders here"
            text={status === 'open' ? 'Nothing is waiting to be ordered or delivered.' : 'Try another status.'}
            action={perms.manage ? <Btn icon={Wand2} variant="subtle" onClick={() => setLowStock(true)}>Create from low stock</Btn> : null} />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <caption className="sr-only">Purchase orders</caption>
                <thead className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th scope="col" className="px-4 py-3">PO</th>
                    <th scope="col" className="px-4 py-3">Supplier</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="px-4 py-3">Ordered</th>
                    <th scope="col" className="px-4 py-3">Expected</th>
                    <th scope="col" className="px-4 py-3 text-right">Lines</th>
                    <th scope="col" className="px-4 py-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className={`divide-y divide-slate-100 dark:divide-slate-800 ${loading ? 'opacity-60' : ''}`}>
                  {rows.map((po) => (
                    <tr key={po.id} onClick={() => setDetailId(po.id)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-3">
                        <button type="button" onClick={(e) => { e.stopPropagation(); setDetailId(po.id); }} className="rounded font-mono font-bold text-slate-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 dark:text-white">{po.po_number}</button>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{po.supplier_name}</td>
                      <td className="px-4 py-3"><Badge status={po.status} /></td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{dateFmt(po.order_date)}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{dateFmt(po.expected_date)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{po.lines_count}</td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">{peso(po.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((po) => (
                <li key={po.id}>
                  <button type="button" onClick={() => setDetailId(po.id)} className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700">
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-slate-900 dark:text-white">{po.po_number}</p>
                      <p className="truncate text-sm text-slate-600 dark:text-slate-400">{po.supplier_name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{po.lines_count} line{po.lines_count === 1 ? '' : 's'} · {dateFmt(po.order_date || po.created_at)}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge status={po.status} />
                      <span className="text-sm font-bold tabular-nums">{peso(po.total)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination meta={meta} onPage={setPage} />
          </>
        )}
      </div>

      {builder && <PoBuilder base={base} opts={opts} po={builder.id ? builder : null} onClose={() => setBuilder(null)} onSaved={() => { setBuilder(null); changed(); }} />}
      {lowStock && <LowStockModal base={base} onClose={() => setLowStock(false)} onCreated={() => { setLowStock(false); setStatus('draft'); changed(); }} />}
      {detailId && (
        <PoDetail base={base} id={detailId} perms={perms} onClose={() => setDetailId(null)} onChanged={changed}
          onEdit={(po) => { setDetailId(null); setBuilder(po); }}
          onReceive={(po) => { setDetailId(null); onReceive(po); }}
          toast={toast} />
      )}
    </>
  );
}

function PoDetail({ base, id, perms, onClose, onChanged, onEdit, onReceive, toast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(null); // 'order' | 'cancel'
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError('');
    API.get(`${base}/purchase-orders/${id}`, { skipCache: true }).then((r) => setData(r.data)).catch((err) => setError(apiError(err)));
  }, [base, id]);
  useEffect(() => { load(); }, [load]);

  const po = data?.purchase_order;
  const run = async () => {
    setBusy(true);
    try {
      const res = await API.post(`${base}/purchase-orders/${id}/${confirm === 'order' ? 'order' : 'cancel'}`);
      toast.success(res.data.message);
      setConfirm(null);
      load();
      onChanged();
    } catch (err) {
      toast.error(apiError(err));
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  const nothingReceived = po?.lines?.every((l) => l.qty_received <= 0);

  return (
    <>
      <ModalShell open onClose={onClose} title={po ? po.po_number : 'Purchase order'} subtitle={po ? `${po.supplier_name} · created ${dateFmt(po.created_at)}${po.created_by ? ` by ${po.created_by}` : ''}` : ''}
        icon={<FileText className="h-5 w-5 text-white" aria-hidden="true" />} maxWidth="max-w-3xl" labelledBy="po-detail-title"
        footer={po ? (
          <>
            {perms.manage && po.status === 'draft' && <Btn variant="secondary" icon={Pencil} onClick={() => onEdit(po)}>Edit</Btn>}
            {perms.manage && ['draft', 'ordered'].includes(po.status) && nothingReceived && <Btn variant="ghost" icon={XCircle} onClick={() => setConfirm('cancel')}>Cancel order</Btn>}
            {perms.manage && po.status === 'draft' && <Btn icon={Send} onClick={() => setConfirm('order')}>Place order</Btn>}
            {perms.receive && ['ordered', 'partially_received'].includes(po.status) && <Btn icon={PackageCheck} onClick={() => onReceive(po)}>Receive delivery</Btn>}
          </>
        ) : null}>
        <ErrorBanner message={error} onRetry={load} />
        {!po && !error && <SkeletonRows rows={3} cols={4} />}
        {po && (
          <div className="space-y-5">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Status" value={<Badge status={po.status} />} />
              <Stat label="Ordered" value={dateFmt(po.order_date)} />
              <Stat label="Expected" value={dateFmt(po.expected_date)} />
              <Stat label="Total" value={peso(po.total)} />
            </dl>
            {po.notes && <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:bg-slate-900 dark:text-slate-300">{po.notes}</p>}
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-slate-50 text-left text-xs font-bold uppercase text-slate-600 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th scope="col" className="px-3 py-2">Item</th>
                    <th scope="col" className="px-3 py-2 text-right">Ordered</th>
                    <th scope="col" className="px-3 py-2 text-right">Received</th>
                    <th scope="col" className="px-3 py-2 text-right">Unit cost</th>
                    <th scope="col" className="px-3 py-2 text-right">Line total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {po.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2"><div className="font-semibold text-slate-900 dark:text-white">{l.item_name}</div><div className="text-xs text-slate-500">{l.purchase_unit}</div></td>
                      <td className="px-3 py-2 text-right tabular-nums">{num(l.qty_ordered)}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${l.qty_received >= l.qty_ordered ? 'text-emerald-800 dark:text-emerald-300 font-bold' : ''}`}>{num(l.qty_received)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{peso(l.unit_cost)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">{peso(l.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.deliveries?.length > 0 && (
              <section>
                <h3 className="mb-2 text-sm font-black uppercase tracking-wide text-slate-700 dark:text-slate-300">Deliveries on this order</h3>
                <ul className="space-y-2">
                  {data.deliveries.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-800">
                      <span className="font-mono font-bold">{d.delivery_no}</span>
                      <span className="text-slate-600 dark:text-slate-400">DR {d.delivery_receipt_no} · {dateFmt(d.received_at, true)}{d.received_by ? ` · ${d.received_by}` : ''}</span>
                      <span className="font-bold tabular-nums">{peso(d.total)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </ModalShell>
      <ConfirmDialog open={Boolean(confirm)} onClose={() => !busy && setConfirm(null)} onConfirm={run} busy={busy}
        icon={confirm === 'cancel' ? XCircle : Send} tone={confirm === 'cancel' ? 'danger' : 'primary'}
        title={confirm === 'cancel' ? `Cancel ${po?.po_number}?` : `Place ${po?.po_number}?`}
        message={confirm === 'cancel' ? 'The order will be marked cancelled. This cannot be undone.' : 'The order becomes "Ordered" and can no longer be edited. Deliveries can then be received against it.'}
        confirmLabel={confirm === 'cancel' ? 'Cancel order' : 'Place order'} />
    </>
  );
}

const newLine = () => ({ key: Math.random().toString(36).slice(2), item_id: '', qty_ordered: '', unit_cost: '' });

function PoBuilder({ base, opts, po, onClose, onSaved }) {
  const { toast } = useToast();
  const isEdit = Boolean(po?.id);
  const [supplierId, setSupplierId] = useState(po ? String(po.supplier_id) : '');
  const [expected, setExpected] = useState(po?.expected_date || '');
  const [notes, setNotes] = useState(po?.notes || '');
  const [lines, setLines] = useState(() => (po?.lines?.length
    ? po.lines.map((l) => ({ key: String(l.id), item_id: String(l.item_id), qty_ordered: String(l.qty_ordered), unit_cost: String(l.unit_cost) }))
    : [newLine()]));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const placeRef = useRef(false);

  const itemsById = useMemo(() => Object.fromEntries(opts.items.map((i) => [String(i.id), i])), [opts.items]);
  const supplierItems = useMemo(() => {
    const own = opts.items.filter((i) => String(i.default_supplier_id) === supplierId);
    const rest = opts.items.filter((i) => String(i.default_supplier_id) !== supplierId);
    return [...own, ...rest];
  }, [opts.items, supplierId]);
  const total = lines.reduce((s, l) => s + (Number(l.qty_ordered) || 0) * (Number(l.unit_cost) || 0), 0);

  const setLine = (key, field, value) => setLines((ls) => ls.map((l) => {
    if (l.key !== key) return l;
    const next = { ...l, [field]: value };
    if (field === 'item_id' && value && !l.unit_cost) {
      const it = itemsById[value];
      if (it && it.cost_per_usage_unit > 0) next.unit_cost = String(Math.round(it.cost_per_usage_unit * it.units_per_purchase * 100) / 100);
    }
    return next;
  }));

  const submit = async () => {
    const e = {};
    if (!supplierId) e.supplier_id = 'Choose a supplier.';
    const filled = lines.filter((l) => l.item_id || l.qty_ordered || l.unit_cost);
    if (!filled.length) e.lines = 'Add at least one item.';
    filled.forEach((l, i) => {
      if (!l.item_id) e[`lines.${i}.item_id`] = 'Choose an item.';
      if (!(Number(l.qty_ordered) > 0)) e[`lines.${i}.qty_ordered`] = 'More than 0.';
      if (l.unit_cost === '' || Number(l.unit_cost) < 0) e[`lines.${i}.unit_cost`] = '0 or more.';
    });
    const ids = filled.map((l) => l.item_id).filter(Boolean);
    if (new Set(ids).size !== ids.length) e.lines = 'Each item can be on the order only once.';
    setErrors(e);
    if (Object.keys(e).length) return;

    setBusy(true);
    const payload = {
      supplier_id: Number(supplierId), expected_date: expected || null, notes: notes || null, place_order: placeRef.current,
      lines: filled.map((l) => ({ item_id: Number(l.item_id), qty_ordered: Number(l.qty_ordered), unit_cost: Number(l.unit_cost) })),
    };
    try {
      const res = isEdit ? await API.put(`${base}/purchase-orders/${po.id}`, payload) : await API.post(`${base}/purchase-orders`, payload);
      toast.success(res.data.message);
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(apiError(err));
    } finally {
      setBusy(false);
      placeRef.current = false;
    }
  };

  const filledIndex = (key) => lines.filter((l) => l.item_id || l.qty_ordered || l.unit_cost).findIndex((l) => l.key === key);
  const lineErr = (key, field) => { const i = filledIndex(key); return i >= 0 ? errors[`lines.${i}.${field}`] : undefined; };

  return (
    <FormModal open onClose={onClose} busy={busy} onSubmit={submit} icon={ClipboardList} maxWidth="max-w-3xl"
      title={isEdit ? `Edit ${po.po_number}` : 'New purchase order'} subtitle="Quantities and costs are per purchase unit (bottle, box …)."
      submitLabel="Save draft"
      extraFooter={!isEdit ? <Btn variant="subtle" icon={Send} disabled={busy} onClick={() => { placeRef.current = true; submit(); }}>Save &amp; place order</Btn> : null}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Supplier" required error={errors.supplier_id}>
          <Select label="Supplier" value={supplierId} onChange={setSupplierId} options={[{ value: '', label: 'Choose a supplier…' }, ...opts.suppliers.map((s) => ({ value: String(s.id), label: s.name }))]} className={errors.supplier_id ? invalidCls : ''} />
        </Field>
        <Field label="Expected delivery" error={errors.expected_date}>
          <input type="date" min={todayIso()} value={expected} onChange={(e) => setExpected(e.target.value)} className={inputCls} />
        </Field>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs font-bold text-slate-700 dark:text-slate-300">Items <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></legend>
        {errors.lines && <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-400">{errors.lines}</p>}
        {lines.map((l, idx) => {
          const it = itemsById[l.item_id];
          return (
            <div key={l.key} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 p-2 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto] sm:items-start dark:border-slate-800">
              <Field error={lineErr(l.key, 'item_id')} className="col-span-2 sm:col-span-1">
                <Select label={`Item ${idx + 1}`} value={l.item_id} onChange={(v) => setLine(l.key, 'item_id', v)}
                  options={[{ value: '', label: 'Choose an item…' }, ...supplierItems.map((i) => ({ value: String(i.id), label: `${i.name} — ${i.purchase_unit}${i.status === 'low' || i.status === 'out' ? ' (low)' : ''}` }))]} />
              </Field>
              <Field error={lineErr(l.key, 'qty_ordered')} hint={it ? `= ${qty((Number(l.qty_ordered) || 0) * it.units_per_purchase, it.usage_unit)}` : undefined}>
                <input aria-label={`Quantity for item ${idx + 1}`} type="number" inputMode="decimal" min="0" step="any" placeholder="Qty" value={l.qty_ordered} onChange={(e) => setLine(l.key, 'qty_ordered', e.target.value)} className={inputCls} />
              </Field>
              <Field error={lineErr(l.key, 'unit_cost')} hint={(Number(l.qty_ordered) || 0) > 0 ? `= ${peso((Number(l.qty_ordered) || 0) * (Number(l.unit_cost) || 0))}` : undefined}>
                <input aria-label={`Unit cost for item ${idx + 1}`} type="number" inputMode="decimal" min="0" step="0.01" placeholder="₱ / unit" value={l.unit_cost} onChange={(e) => setLine(l.key, 'unit_cost', e.target.value)} className={inputCls} />
              </Field>
              <button type="button" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [newLine()]))} aria-label={`Remove item ${idx + 1}`}
                className="col-span-2 flex min-h-11 items-center justify-center rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-700 sm:col-span-1 sm:w-11 dark:hover:bg-red-950/50 dark:hover:text-red-400">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Btn variant="secondary" size="sm" icon={Plus} onClick={() => setLines((ls) => [...ls, newLine()])}>Add item</Btn>
          <p className="text-sm font-bold text-slate-900 dark:text-white">Total: <span className="tabular-nums">{peso(total)}</span></p>
        </div>
      </fieldset>

      <Field label="Notes"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} className={`${inputCls} py-2`} /></Field>
    </FormModal>
  );
}

function LowStockModal({ base, onClose, onCreated }) {
  const { toast } = useToast();
  const [groups, setGroups] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    API.get(`${base}/purchase-orders/low-stock`, { skipCache: true })
      .then((r) => {
        const g = r.data.groups || [];
        setGroups(g);
        setPicked(Object.fromEntries(g.filter((x) => x.supplier_id).flatMap((x) => x.items.map((i) => [i.item_id, true]))));
      })
      .catch((err) => setError(apiError(err)));
  }, [base]);

  const ids = Object.entries(picked).filter(([, v]) => v).map(([k]) => Number(k));
  const submit = async () => {
    if (!ids.length) { toast.warning('Pick at least one item.'); return; }
    setBusy(true);
    try {
      const res = await API.post(`${base}/purchase-orders/from-low-stock`, { item_ids: ids });
      toast.success(res.data.message);
      if (res.data.skipped_items?.length) toast.info(`Skipped (no supplier): ${res.data.skipped_items.join(', ')}`);
      onCreated();
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormModal open onClose={onClose} busy={busy} onSubmit={submit} icon={Wand2} maxWidth="max-w-2xl"
      title="Create orders from low stock" subtitle="One draft order per supplier, pre-filled to bring each item back to its par level."
      submitLabel={`Create draft${ids.length ? ` (${ids.length} item${ids.length === 1 ? '' : 's'})` : ''}`} submitDisabled={!groups || !ids.length}>
      <ErrorBanner message={error} />
      {!groups && !error && <SkeletonRows rows={3} cols={3} />}
      {groups && !groups.length && <EmptyState icon={PackageCheck} title="Nothing is low on stock" text="Every active item is above its reorder point." />}
      {groups?.map((g) => (
        <fieldset key={g.supplier_id ?? 'none'} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
          <legend className="px-1 text-sm font-black text-slate-900 dark:text-white">{g.supplier_name}</legend>
          {!g.supplier_id && (
            <p className="mb-2 flex items-start gap-2 text-xs font-semibold text-amber-900 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /> Set a default supplier on these items to include them.
            </p>
          )}
          <ul className="space-y-1">
            {g.items.map((i) => (
              <li key={i.item_id}>
                <label className={`flex min-h-11 items-center gap-3 rounded-lg px-2 ${g.supplier_id ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60' : 'opacity-60'}`}>
                  <input type="checkbox" disabled={!g.supplier_id} checked={Boolean(picked[i.item_id])} onChange={(e) => setPicked((p) => ({ ...p, [i.item_id]: e.target.checked }))} className="h-5 w-5 accent-emerald-700" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{i.name}</span>
                    <span className="block text-xs text-slate-600 dark:text-slate-400">On hand {qty(i.on_hand, i.usage_unit)} · reorder at {qty(i.reorder_point, i.usage_unit)}</span>
                  </span>
                  <span className="shrink-0 text-right text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                    {num(i.suggested_qty)} × <span className="font-normal">{i.purchase_unit}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ))}
    </FormModal>
  );
}

/* ───────────────────────── Deliveries list ───────────────────────── */

function DeliveriesList({ base, refreshKey }) {
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const reqId = useRef(0);

  useEffect(() => { const t = setTimeout(() => setQ(search), 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setPage(1); }, [q, from, to]);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    setError('');
    try {
      const res = await API.get(`${base}/deliveries`, { params: { search: q || undefined, from: from || undefined, to: to || undefined, page }, skipCache: true });
      if (id !== reqId.current) return;
      setRows(res.data.data || []);
      setMeta(res.data.meta);
    } catch (err) {
      if (id === reqId.current) setError(apiError(err, 'Could not load deliveries.'));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [base, q, from, to, page]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const openDetail = (d) => {
    setDetail({ loading: true, delivery_no: d.delivery_no });
    API.get(`${base}/deliveries/${d.id}`, { skipCache: true }).then((r) => setDetail(r.data.delivery)).catch(() => setDetail(null));
  };

  return (
    <>
      <div className={`${cardCls} grid grid-cols-1 gap-2 p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] sm:p-4`}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search delivery or DR number…" label="Search deliveries" />
        <Field label="From"><input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></Field>
        <Field label="To"><input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={inputCls} /></Field>
      </div>
      <ErrorBanner message={error} onRetry={load} />
      <div className={`${cardCls} overflow-hidden`}>
        {loading && !rows.length ? <SkeletonRows rows={4} cols={5} /> : !rows.length ? (
          <EmptyState icon={Truck} title="No deliveries yet" text="Received deliveries appear here with their DR number." />
        ) : (
          <>
            <ul className={`divide-y divide-slate-100 dark:divide-slate-800 ${loading ? 'opacity-60' : ''}`}>
              {rows.map((d) => (
                <li key={d.id}>
                  <button type="button" onClick={() => openDetail(d)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 px-4 py-3 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 sm:grid-cols-[10rem_minmax(0,1fr)_10rem_7rem] sm:items-center dark:hover:bg-slate-800/50">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">{d.delivery_no}</span>
                    <span className="text-right font-bold tabular-nums sm:order-last">{peso(d.total)}</span>
                    <span className="truncate text-sm text-slate-700 dark:text-slate-300">{d.supplier_name}{d.po_number ? ` · ${d.po_number}` : ''} · DR {d.delivery_receipt_no}</span>
                    <span className="text-xs text-slate-500 sm:text-sm dark:text-slate-400">{dateFmt(d.received_at, true)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination meta={meta} onPage={setPage} />
          </>
        )}
      </div>
      {detail && (
        <ModalShell open onClose={() => setDetail(null)} title={detail.delivery_no} labelledBy="dlv-detail-title" maxWidth="max-w-2xl"
          subtitle={detail.loading ? 'Loading…' : `${detail.supplier_name} · DR ${detail.delivery_receipt_no} · ${dateFmt(detail.received_at, true)}`}
          icon={<Truck className="h-5 w-5 text-white" aria-hidden="true" />}>
          {detail.loading ? <SkeletonRows rows={3} cols={3} /> : (
            <div className="space-y-3">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Purchase order" value={detail.po_number || 'None'} />
                <Stat label="Received by" value={detail.received_by || '—'} />
                <Stat label="Lines" value={detail.lines_count} />
                <Stat label="Total" value={peso(detail.total)} />
              </dl>
              {detail.notes && <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm dark:bg-slate-900">{detail.notes}</p>}
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {detail.lines.map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white">{l.item_name}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{num(l.qty_received)} × {l.purchase_unit} @ {peso(l.unit_cost)}{l.batch_no ? ` · batch ${l.batch_no}` : ''}{l.expiry_date ? ` · exp ${dateFmt(l.expiry_date)}` : ''}</p>
                      {l.over_delivery_reason && <p className="text-xs italic text-amber-900 dark:text-amber-300">Extra: {l.over_delivery_reason}</p>}
                    </div>
                    <span className="shrink-0 font-bold tabular-nums">{peso(l.line_total)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </ModalShell>
      )}
    </>
  );
}

/* ───────────────────────── Receive delivery ───────────────────────── */

const rcvLine = (o = {}) => ({ key: Math.random().toString(36).slice(2), item_id: '', purchase_order_line_id: null, remaining: null, qty_received: '', unit_cost: '', batch_no: '', expiry_date: '', over_delivery_reason: '', ...o });

function ReceiveModal({ base, opts, initialPo, onClose, onDone }) {
  const { toast } = useToast();
  const [openPos, setOpenPos] = useState([]);
  const [poId, setPoId] = useState(initialPo ? String(initialPo.id) : '');
  const [supplierId, setSupplierId] = useState(initialPo ? String(initialPo.supplier_id) : '');
  const [dr, setDr] = useState('');
  const [receivedAt, setReceivedAt] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState([rcvLine()]);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [loadingPo, setLoadingPo] = useState(false);
  const itemsById = useMemo(() => Object.fromEntries(opts.items.map((i) => [String(i.id), i])), [opts.items]);
  // The toast helpers are re-created on every render; keep them out of effect dependencies.
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    Promise.all([
      API.get(`${base}/purchase-orders`, { params: { status: 'ordered', per_page: 100 }, skipCache: true }),
      API.get(`${base}/purchase-orders`, { params: { status: 'partially_received', per_page: 100 }, skipCache: true }),
    ]).then(([a, b]) => setOpenPos([...(a.data.data || []), ...(b.data.data || [])])).catch(() => {});
  }, [base]);

  useEffect(() => {
    if (!poId) return;
    setLoadingPo(true);
    API.get(`${base}/purchase-orders/${poId}`, { skipCache: true })
      .then((r) => {
        const po = r.data.purchase_order;
        setSupplierId(String(po.supplier_id));
        const pending = po.lines.filter((l) => l.qty_remaining > 0);
        setLines((pending.length ? pending : po.lines).map((l) => rcvLine({
          item_id: String(l.item_id), purchase_order_line_id: l.id, remaining: l.qty_remaining,
          qty_received: String(l.qty_remaining || ''), unit_cost: String(l.unit_cost),
        })));
      })
      .catch((err) => toastRef.current.error(apiError(err)))
      .finally(() => setLoadingPo(false));
  }, [base, poId]);

  const setLine = (key, field, value) => setLines((ls) => ls.map((l) => {
    if (l.key !== key) return l;
    const next = { ...l, [field]: value };
    if (field === 'item_id' && value && !l.unit_cost) {
      const it = itemsById[value];
      if (it && it.cost_per_usage_unit > 0) next.unit_cost = String(Math.round(it.cost_per_usage_unit * it.units_per_purchase * 100) / 100);
    }
    return next;
  }));

  const total = lines.reduce((s, l) => s + (Number(l.qty_received) || 0) * (Number(l.unit_cost) || 0), 0);

  const submit = async () => {
    const e = {};
    if (!poId && !supplierId) e.supplier_id = 'Choose the supplier.';
    if (!dr.trim()) e.delivery_receipt_no = "Enter the supplier's DR number.";
    const filled = lines.filter((l) => l.item_id || l.qty_received);
    if (!filled.length) e.lines = 'Add at least one item.';
    filled.forEach((l, i) => {
      const it = itemsById[l.item_id];
      if (!l.item_id) e[`lines.${i}.item_id`] = 'Choose an item.';
      if (!(Number(l.qty_received) > 0)) e[`lines.${i}.qty_received`] = 'More than 0.';
      if (l.unit_cost === '' || Number(l.unit_cost) < 0) e[`lines.${i}.unit_cost`] = '0 or more.';
      if (it?.track_expiry && !l.batch_no.trim()) e[`lines.${i}.batch_no`] = 'Batch no. required.';
      if (it?.track_expiry && !l.expiry_date) e[`lines.${i}.expiry_date`] = 'Expiry required.';
      if (l.expiry_date && l.expiry_date <= todayIso()) e[`lines.${i}.expiry_date`] = 'Must be after today.';
      if (l.remaining !== null && Number(l.qty_received) > l.remaining + 1e-9 && !l.over_delivery_reason.trim()) e[`lines.${i}.over_delivery_reason`] = 'Reason for the extra quantity.';
    });
    setErrors(e);
    if (Object.keys(e).length) { toast.warning('Please fix the highlighted fields.'); return; }

    setBusy(true);
    try {
      const res = await API.post(`${base}/deliveries`, {
        purchase_order_id: poId ? Number(poId) : null,
        supplier_id: supplierId ? Number(supplierId) : null,
        delivery_receipt_no: dr.trim(),
        received_at: receivedAt ? new Date(receivedAt).toISOString() : null,
        notes: notes || null,
        lines: filled.map((l) => ({
          item_id: Number(l.item_id), purchase_order_line_id: l.purchase_order_line_id,
          qty_received: Number(l.qty_received), unit_cost: Number(l.unit_cost),
          batch_no: l.batch_no.trim() || null, expiry_date: l.expiry_date || null,
          over_delivery_reason: l.over_delivery_reason.trim() || null,
        })),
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

  const filledIdx = (key) => lines.filter((l) => l.item_id || l.qty_received).findIndex((l) => l.key === key);
  const lineErr = (key, f) => { const i = filledIdx(key); return i >= 0 ? errors[`lines.${i}.${f}`] : undefined; };

  return (
    <FormModal open onClose={onClose} busy={busy} onSubmit={submit} icon={PackageCheck} maxWidth="max-w-4xl"
      title="Receive delivery" subtitle="Quantities are in purchase units. Stock goes up as soon as you save." submitLabel={`Receive${total > 0 ? ` · ${peso(total)}` : ''}`}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Purchase order" hint="Optional — prefills what is still due">
          <Select label="Purchase order" value={poId} onChange={(v) => { setPoId(v); if (!v) setLines([rcvLine()]); }}
            options={[{ value: '', label: 'No purchase order' }, ...openPos.map((p) => ({ value: String(p.id), label: `${p.po_number} — ${p.supplier_name}` }))]} />
        </Field>
        <Field label="Supplier" required={!poId} error={errors.supplier_id}>
          <Select label="Supplier" value={supplierId} onChange={setSupplierId} disabled={Boolean(poId)}
            options={[{ value: '', label: 'Choose a supplier…' }, ...opts.suppliers.map((s) => ({ value: String(s.id), label: s.name }))]} />
        </Field>
        <Field label="DR number" required error={errors.delivery_receipt_no} hint="Supplier's delivery receipt">
          <input value={dr} onChange={(e) => setDr(e.target.value)} maxLength={60} className={inputCls + (errors.delivery_receipt_no ? invalidCls : '')} />
        </Field>
        <Field label="Received at" hint="Leave empty for now" error={errors.received_at}>
          <input type="datetime-local" value={receivedAt} max={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)} onChange={(e) => setReceivedAt(e.target.value)} className={inputCls} />
        </Field>
      </div>

      <fieldset className="space-y-2" aria-busy={loadingPo}>
        <legend className="mb-1 text-xs font-bold text-slate-700 dark:text-slate-300">Items received <span className="text-red-700 dark:text-red-400" aria-hidden="true">*</span></legend>
        {errors.lines && <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-400">{errors.lines}</p>}
        {loadingPo ? <SkeletonRows rows={2} cols={4} /> : lines.map((l, idx) => {
          const it = itemsById[l.item_id];
          const over = l.remaining !== null && Number(l.qty_received) > l.remaining + 1e-9;
          return (
            <div key={l.key} className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-[minmax(0,2.5fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_auto] lg:items-start">
                <Field error={lineErr(l.key, 'item_id')} className="col-span-2 lg:col-span-1"
                  hint={l.remaining !== null ? `Still due: ${num(l.remaining)} ${it?.purchase_unit || ''}` : it ? `${CATEGORY_LABELS[it.category]} · ${it.purchase_unit}` : undefined}>
                  <Select label={`Item ${idx + 1}`} value={l.item_id} onChange={(v) => setLine(l.key, 'item_id', v)} disabled={l.purchase_order_line_id !== null}
                    options={[{ value: '', label: 'Choose an item…' }, ...opts.items.map((i) => ({ value: String(i.id), label: `${i.name} — ${i.purchase_unit}` }))]} />
                </Field>
                <Field error={lineErr(l.key, 'qty_received')} hint={it ? `= ${qty((Number(l.qty_received) || 0) * it.units_per_purchase, it.usage_unit)}` : undefined}>
                  <input aria-label={`Quantity received, item ${idx + 1}`} type="number" inputMode="decimal" min="0" step="any" placeholder="Qty" value={l.qty_received} onChange={(e) => setLine(l.key, 'qty_received', e.target.value)} className={inputCls + (lineErr(l.key, 'qty_received') ? invalidCls : '')} />
                </Field>
                <Field error={lineErr(l.key, 'unit_cost')}>
                  <input aria-label={`Unit cost, item ${idx + 1}`} type="number" inputMode="decimal" min="0" step="0.01" placeholder="₱ / unit" value={l.unit_cost} onChange={(e) => setLine(l.key, 'unit_cost', e.target.value)} className={inputCls + (lineErr(l.key, 'unit_cost') ? invalidCls : '')} />
                </Field>
                <Field error={lineErr(l.key, 'batch_no')}>
                  <input aria-label={`Batch number, item ${idx + 1}`} placeholder={it?.track_expiry ? 'Batch no. *' : 'Batch no.'} value={l.batch_no} onChange={(e) => setLine(l.key, 'batch_no', e.target.value)} maxLength={60} className={inputCls + (lineErr(l.key, 'batch_no') ? invalidCls : '')} />
                </Field>
                <Field error={lineErr(l.key, 'expiry_date')}>
                  <input aria-label={`Expiry date, item ${idx + 1}${it?.track_expiry ? ' (required)' : ''}`} type="date" min={todayIso(1)} value={l.expiry_date} onChange={(e) => setLine(l.key, 'expiry_date', e.target.value)} className={inputCls + (lineErr(l.key, 'expiry_date') ? invalidCls : '')} />
                </Field>
                <button type="button" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [rcvLine()]))} aria-label={`Remove item ${idx + 1}`}
                  className="col-span-2 flex min-h-11 items-center justify-center rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-700 lg:col-span-1 lg:w-11 dark:hover:bg-red-950/50 dark:hover:text-red-400">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              {over && (
                <Field label={`More than ordered (+${num(Number(l.qty_received) - l.remaining)}) — why?`} required error={lineErr(l.key, 'over_delivery_reason')} className="mt-2">
                  <input value={l.over_delivery_reason} onChange={(e) => setLine(l.key, 'over_delivery_reason', e.target.value)} maxLength={300} className={inputCls} placeholder="e.g. Supplier sent a free extra" />
                </Field>
              )}
            </div>
          );
        })}
        {!poId && <Btn variant="secondary" size="sm" icon={Plus} onClick={() => setLines((ls) => [...ls, rcvLine()])}>Add item</Btn>}
        {poId && <Btn variant="ghost" size="sm" icon={Plus} onClick={() => setLines((ls) => [...ls, rcvLine()])}>Add an item not on the order</Btn>}
      </fieldset>

      <Field label="Notes"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} className={`${inputCls} py-2`} /></Field>
    </FormModal>
  );
}
