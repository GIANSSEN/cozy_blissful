import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardCheck, Plus, ArrowLeft, Save, Send, CheckCircle2, XCircle, ScanLine, Lock,
} from 'lucide-react';
import API from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { invBase, peso, qty, num, dateFmt, apiError, CATEGORY_LABELS } from './invShared';
import {
  cardCls, inputCls, Btn, Badge, Field, SearchInput, Select, EmptyState, SkeletonRows, Pagination,
  FormModal, ConfirmDialog, ErrorBanner,
} from './invUi';

const SCOPES = [{ value: 'all', label: 'All items' }, ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label: `${label} only` }))];

export default function StockCountTab({ portal = 'admin', perms }) {
  const base = invBase(portal);
  const [openId, setOpenId] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  if (openId) {
    return <CountSheet base={base} id={openId} perms={perms} onBack={() => { setOpenId(null); setRefreshKey((k) => k + 1); }} />;
  }
  return <CountList base={base} perms={perms} refreshKey={refreshKey} onOpen={setOpenId} />;
}

function CountList({ base, perms, refreshKey, onOpen }) {
  const { toast } = useToast();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [scope, setScope] = useState('all');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await API.get(`${base}/stock-counts`, { params: { status: status || undefined, page }, skipCache: true });
      setRows(res.data.data || []);
      setMeta(res.data.meta);
    } catch (err) {
      setError(apiError(err, 'Could not load stock counts.'));
    } finally {
      setLoading(false);
    }
  }, [base, status, page]);

  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => { setPage(1); }, [status]);

  const open = rows.find((r) => r.status === 'draft' || r.status === 'submitted');

  const start = async () => {
    setBusy(true);
    try {
      const res = await API.post(`${base}/stock-counts`, { scope, notes: notes || null });
      toast.success(res.data.message);
      setCreating(false);
      onOpen(res.data.stock_count.id);
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className={`${cardCls} flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4`}>
        <div className="min-w-0">
          <p className="font-bold text-slate-900 dark:text-white">Physical stock counts</p>
          <p className="text-sm text-slate-600 dark:text-slate-400">Count the shelf, compare with the system, and post the differences once approved.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select label="Count status" value={status} onChange={setStatus} className="sm:!w-44"
            options={[{ value: '', label: 'All counts' }, { value: 'open', label: 'Open' }, { value: 'approved', label: 'Approved' }, { value: 'cancelled', label: 'Cancelled' }]} />
          <Btn icon={Plus} onClick={() => setCreating(true)}>Start count</Btn>
        </div>
      </div>

      {open && (
        <button type="button" onClick={() => onOpen(open.id)}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-left text-sm font-semibold text-sky-900 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-200">
          <span>{open.count_no} is {open.status === 'draft' ? 'in progress' : 'waiting for approval'} — {open.counted_count}/{open.lines_count} counted.</span>
          <span className="shrink-0 underline">{open.status === 'submitted' && perms.approve ? 'Review' : 'Continue'}</span>
        </button>
      )}

      <ErrorBanner message={error} onRetry={load} />

      <div className={`${cardCls} overflow-hidden`}>
        {loading && !rows.length ? <SkeletonRows rows={3} cols={4} /> : !rows.length ? (
          <EmptyState icon={ClipboardCheck} title="No stock counts yet" text="Start a count to check the shelf against the system." action={<Btn icon={Plus} onClick={() => setCreating(true)}>Start count</Btn>} />
        ) : (
          <>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => onOpen(c.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 dark:hover:bg-slate-800/50">
                    <div className="min-w-0">
                      <p className="font-mono font-bold text-slate-900 dark:text-white">{c.count_no}</p>
                      <p className="truncate text-sm text-slate-600 dark:text-slate-400">
                        {SCOPES.find((s) => s.value === c.scope)?.label} · {c.counted_count}/{c.lines_count} counted · {c.variance_count} difference{c.variance_count === 1 ? '' : 's'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {dateFmt(c.created_at, true)}{c.counted_by ? ` · ${c.counted_by}` : ''}{c.approved_by ? ` · approved by ${c.approved_by}` : ''}
                      </p>
                    </div>
                    <Badge status={c.status} />
                  </button>
                </li>
              ))}
            </ul>
            <Pagination meta={meta} onPage={setPage} />
          </>
        )}
      </div>

      <FormModal open={creating} onClose={() => setCreating(false)} busy={busy} onSubmit={start} icon={ClipboardCheck}
        title="Start a stock count" subtitle="The system quantity of every item is saved now; count as soon as you can." submitLabel="Start counting">
        <Field label="What will you count?" required>
          <Select label="Count scope" value={scope} onChange={setScope} options={SCOPES} />
        </Field>
        <Field label="Notes" hint="e.g. storage room, front shelf">
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} className={`${inputCls} py-2`} />
        </Field>
      </FormModal>
    </div>
  );
}

function CountSheet({ base, id, perms, onBack }) {
  const { toast } = useToast();
  const [count, setCount] = useState(null);
  const [error, setError] = useState('');
  const [values, setValues] = useState({}); // lineId -> { counted, reason }
  const [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState(null); // 'submit' | 'approve' | 'cancel' | 'leave'
  const inputs = useRef({});

  const hydrate = (sc) => {
    setCount(sc);
    setValues(Object.fromEntries(sc.lines.map((l) => [l.id, { counted: l.counted_qty === null ? '' : String(l.counted_qty), reason: l.reason || '' }])));
    setDirty(false);
  };

  const load = useCallback(() => {
    setError('');
    API.get(`${base}/stock-counts/${id}`, { skipCache: true }).then((r) => hydrate(r.data.stock_count)).catch((err) => setError(apiError(err)));
  }, [base, id]);
  useEffect(() => { load(); }, [load]);

  // Warn before closing the tab with unsaved counts.
  useEffect(() => {
    if (!dirty) return undefined;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const editable = count && (count.status === 'draft' || (count.status === 'submitted' && perms.approve));
  const lines = useMemo(() => {
    if (!count) return [];
    const term = search.trim().toLowerCase();
    return count.lines.filter((l) => {
      const v = values[l.id]?.counted ?? '';
      if (term && !l.item_name.toLowerCase().includes(term) && !(l.item_sku || '').toLowerCase().includes(term)) return false;
      if (onlyOpen && v !== '') return false;
      if (onlyDiff && (v === '' || Math.abs(Number(v) - l.system_qty) < 0.0005)) return false;
      return true;
    });
  }, [count, values, search, onlyOpen, onlyDiff]);

  const counted = count ? count.lines.filter((l) => (values[l.id]?.counted ?? '') !== '').length : 0;
  const total = count?.lines.length || 0;
  const varianceValue = count ? count.lines.reduce((s, l) => {
    const v = values[l.id]?.counted;
    return v === '' || v === undefined ? s : s + (Number(v) - l.system_qty) * l.cost_per_usage_unit;
  }, 0) : 0;

  const setVal = (lineId, field, v) => {
    setValues((p) => ({ ...p, [lineId]: { ...p[lineId], [field]: v } }));
    setDirty(true);
  };

  const save = async (quiet = false) => {
    const payload = count.lines.map((l) => {
      const v = values[l.id] || {};
      return { id: l.id, counted_qty: v.counted === '' || v.counted === undefined ? null : Number(v.counted), reason: v.reason || null };
    });
    if (payload.some((p) => p.counted_qty !== null && (Number.isNaN(p.counted_qty) || p.counted_qty < 0))) {
      toast.error('Counted quantities must be 0 or more.');
      return false;
    }
    setBusy('save');
    try {
      const res = await API.put(`${base}/stock-counts/${id}/lines`, { lines: payload });
      hydrate(res.data.stock_count);
      if (!quiet) toast.success('Counts saved.');
      return true;
    } catch (err) {
      toast.error(apiError(err));
      return false;
    } finally {
      setBusy('');
    }
  };

  const act = async (kind) => {
    if (dirty && kind !== 'cancel' && !(await save(true))) { setConfirm(null); return; }
    setBusy(kind);
    try {
      const res = await API.post(`${base}/stock-counts/${id}/${kind}`);
      toast.success(res.data.message);
      hydrate(res.data.stock_count);
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setBusy('');
      setConfirm(null);
    }
  };

  // Scan-friendly: Enter in the search box jumps to the item whose SKU matches exactly.
  const onSearchKey = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const term = search.trim().toLowerCase();
    const hit = count?.lines.find((l) => (l.item_sku || '').toLowerCase() === term) || (lines.length === 1 ? lines[0] : null);
    if (hit) {
      inputs.current[hit.id]?.focus();
      inputs.current[hit.id]?.select();
    }
  };

  const back = () => (dirty ? setConfirm('leave') : onBack());

  if (error) return <div className="space-y-3"><Btn variant="ghost" icon={ArrowLeft} onClick={onBack}>Back to counts</Btn><ErrorBanner message={error} onRetry={load} /></div>;
  if (!count) return <div className={cardCls}><SkeletonRows rows={6} cols={3} /></div>;

  return (
    <div className="space-y-4 min-w-0 pb-24">
      <div className={`${cardCls} p-3 sm:p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2">
            <Btn variant="ghost" size="sm" icon={ArrowLeft} onClick={back} aria-label="Back to counts" className="!px-2" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-mono text-lg font-black text-slate-900 dark:text-white">{count.count_no}</h2>
                <Badge status={count.status} />
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {SCOPES.find((s) => s.value === count.scope)?.label} · started {dateFmt(count.created_at, true)}{count.counted_by ? ` by ${count.counted_by}` : ''}
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400">Difference value</p>
            <p className={`text-lg font-black tabular-nums ${varianceValue < -0.005 ? 'text-red-700 dark:text-red-300' : varianceValue > 0.005 ? 'text-emerald-800 dark:text-emerald-300' : 'text-slate-900 dark:text-white'}`}>{peso(varianceValue)}</p>
          </div>
        </div>
        <div className="mt-3">
          <div className="flex justify-between text-xs font-semibold text-slate-600 dark:text-slate-400"><span>{counted} of {total} counted</span><span>{total ? Math.round((counted / total) * 100) : 0}%</span></div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={counted} aria-label="Counting progress">
            <div className="h-full rounded-full bg-emerald-700 transition-[width] motion-reduce:transition-none dark:bg-emerald-500" style={{ width: `${total ? (counted / total) * 100 : 0}%` }} />
          </div>
        </div>
        {count.status === 'approved' && (
          <p className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
            <Lock className="h-4 w-4" aria-hidden="true" /> Approved {dateFmt(count.approved_at, true)}{count.approved_by ? ` by ${count.approved_by}` : ''}. The adjustments were posted and this count is locked.
          </p>
        )}
        {count.status === 'submitted' && !perms.approve && (
          <p className="mt-3 rounded-xl bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-900 dark:bg-sky-950/50 dark:text-sky-200">Submitted — waiting for an admin to approve.</p>
        )}
      </div>

      <div className={`${cardCls} sticky top-2 z-10 grid grid-cols-1 gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center`}>
        <div className="relative" onKeyDown={onSearchKey}>
          <SearchInput value={search} onChange={setSearch} placeholder="Search or scan SKU, then Enter…" label="Find item to count" />
          <ScanLine className="pointer-events-none absolute right-11 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} className="h-5 w-5 accent-emerald-700" /> Not counted yet
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300">
          <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} className="h-5 w-5 accent-emerald-700" /> Differences only
        </label>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        {!lines.length ? <EmptyState icon={ClipboardCheck} title="Nothing to show" text="No items match the search or filters." /> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {lines.map((l) => {
              const v = values[l.id] || { counted: '', reason: '' };
              const hasVal = v.counted !== '';
              const variance = hasVal ? Number(v.counted) - l.system_qty : null;
              const diff = variance !== null && Math.abs(variance) >= 0.0005;
              return (
                <li key={l.id} className={`px-4 py-3 ${diff ? 'bg-amber-50/60 dark:bg-amber-950/20' : ''}`}>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-center">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white">{l.item_name}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        <span className="font-mono">{l.item_sku}</span> · {CATEGORY_LABELS[l.category]} · System: <span className="font-semibold tabular-nums">{qty(l.system_qty, l.usage_unit)}</span>
                      </p>
                      {diff && (
                        <p className={`mt-0.5 text-sm font-bold tabular-nums ${variance < 0 ? 'text-red-700 dark:text-red-300' : 'text-emerald-800 dark:text-emerald-300'}`}>
                          {variance > 0 ? '+' : ''}{num(variance)} {l.usage_unit} · {peso(variance * l.cost_per_usage_unit)}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <label htmlFor={`cnt-${l.id}`} className="sr-only">Counted {l.item_name} in {l.usage_unit}</label>
                      <input
                        id={`cnt-${l.id}`}
                        ref={(el) => { inputs.current[l.id] = el; }}
                        type="number" inputMode="decimal" min="0" step="any"
                        value={v.counted}
                        disabled={!editable}
                        onChange={(e) => setVal(l.id, 'counted', e.target.value)}
                        onFocus={(e) => e.target.select()}
                        placeholder="Count"
                        className={`${inputCls} h-12 text-right text-lg font-bold tabular-nums`}
                      />
                      <span className="w-16 shrink-0 text-sm text-slate-600 dark:text-slate-400">{l.usage_unit}</span>
                    </div>
                  </div>
                  {diff && editable && (
                    <div className="mt-2">
                      <label htmlFor={`rsn-${l.id}`} className="sr-only">Reason for the difference on {l.item_name}</label>
                      <input id={`rsn-${l.id}`} value={v.reason} onChange={(e) => setVal(l.id, 'reason', e.target.value)} maxLength={300}
                        placeholder="Reason for the difference (optional)" className={inputCls} />
                    </div>
                  )}
                  {diff && !editable && v.reason && <p className="mt-1 text-xs italic text-slate-600 dark:text-slate-400">“{v.reason}”</p>}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {(editable || ((perms.approve || perms.manage) && count.status !== 'approved' && count.status !== 'cancelled')) && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur lg:left-auto lg:right-6 lg:bottom-6 lg:rounded-2xl lg:border dark:border-slate-800 dark:bg-slate-900/95"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-end gap-2">
            {(perms.approve || perms.manage) && <Btn variant="ghost" icon={XCircle} onClick={() => setConfirm('cancel')} disabled={Boolean(busy)}>Cancel count</Btn>}
            {editable && <Btn variant="secondary" icon={Save} onClick={() => save()} busy={busy === 'save'} disabled={!dirty || Boolean(busy)}>{dirty ? 'Save' : 'Saved'}</Btn>}
            {count.status === 'draft' && <Btn icon={Send} onClick={() => setConfirm('submit')} disabled={!counted || Boolean(busy)} busy={busy === 'submit'}>Submit</Btn>}
            {count.status === 'submitted' && perms.approve && <Btn icon={CheckCircle2} onClick={() => setConfirm('approve')} busy={busy === 'approve'} disabled={Boolean(busy)}>Approve &amp; post</Btn>}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => !busy && setConfirm(null)}
        busy={Boolean(busy)}
        onConfirm={() => (confirm === 'leave' ? onBack() : act(confirm))}
        icon={confirm === 'approve' ? CheckCircle2 : confirm === 'submit' ? Send : XCircle}
        tone={confirm === 'cancel' || confirm === 'leave' ? 'danger' : 'primary'}
        title={{
          submit: 'Submit this count?',
          approve: 'Approve and post the differences?',
          cancel: 'Cancel this count?',
          leave: 'Leave without saving?',
        }[confirm] || ''}
        message={{
          submit: `${counted} of ${total} items are counted. Items left blank are skipped. After submitting, only an admin can change the numbers.`,
          approve: `One stock adjustment is posted per item with a difference (total ${peso(varianceValue)}). The count is then locked and cannot be edited.`,
          cancel: 'Nothing is posted to stock. This cannot be undone.',
          leave: 'Your unsaved counts on this screen will be lost.',
        }[confirm] || ''}
        confirmLabel={{ submit: 'Submit', approve: 'Approve & post', cancel: 'Cancel count', leave: 'Leave' }[confirm] || 'OK'}
      />
    </div>
  );
}
