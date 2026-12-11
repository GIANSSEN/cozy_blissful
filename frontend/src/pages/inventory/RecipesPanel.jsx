import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardList, Plus, Trash2, Save, Info, Undo2 } from 'lucide-react';
import API from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { invBase, peso, qty, apiError, fieldErrors } from './invShared';
import { cardCls, inputCls, invalidCls, Btn, Field, SearchInput, Select, EmptyState, SkeletonRows, ErrorBanner } from './invUi';

const blank = () => ({ key: Math.random().toString(36).slice(2), item_id: '', quantity_per_service: '', notes: '' });

/**
 * Service Recipes — the products one booking of a service uses. Completing a
 * booking deducts these quantities from stock automatically.
 */
export default function RecipesPanel({ portal = 'admin' }) {
  const base = invBase(portal);
  const { toast } = useToast();
  const { can } = useAuth();
  const canEdit = can('manage-inventory');
  const [services, setServices] = useState(null);
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState('');

  const loadList = useCallback(() => {
    setError('');
    API.get(`${base}/recipes`, { skipCache: true })
      .then((r) => setServices(r.data.services || []))
      .catch((err) => setError(apiError(err, 'Could not load the services.')));
  }, [base]);

  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => {
    API.get(`${base}/options`, { skipCache: true }).then((r) => setItems(r.data.items || [])).catch(() => {});
  }, [base]);
  useEffect(() => {
    if (services?.length && !selected) setSelected(services[0].id);
  }, [services, selected]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (services || []).filter((s) => !term || s.name.toLowerCase().includes(term) || (s.category || '').toLowerCase().includes(term));
  }, [services, search]);

  const groups = useMemo(() => filtered.reduce((acc, s) => {
    (acc[s.category || 'Other'] ||= []).push(s);
    return acc;
  }, {}), [filtered]);

  if (error) return <ErrorBanner message={error} onRetry={loadList} />;
  if (!services) return <div className={cardCls}><SkeletonRows rows={6} cols={3} /></div>;
  if (!services.length) return <div className={cardCls}><EmptyState icon={ClipboardList} title="No services yet" text="Add services first, then set the products each one uses." /></div>;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)] min-w-0">
      {/* Service picker: list on desktop, select on phones */}
      <div className="lg:hidden">
        <Field label="Service">
          <Select label="Service" value={String(selected ?? '')} onChange={(v) => setSelected(Number(v))}
            options={services.map((s) => ({ value: String(s.id), label: `${s.name}${s.lines_count ? ` · ${s.lines_count} product${s.lines_count === 1 ? '' : 's'}` : ' · no recipe'}` }))} />
        </Field>
      </div>
      <aside className={`${cardCls} hidden lg:flex lg:max-h-[calc(100vh-14rem)] lg:flex-col overflow-hidden`} aria-label="Services">
        <div className="border-b border-slate-100 p-3 dark:border-slate-800">
          <SearchInput value={search} onChange={setSearch} placeholder="Find a service…" label="Find a service" />
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {Object.entries(groups).map(([cat, list]) => (
            <div key={cat} className="mb-2">
              <p className="px-2 py-1 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">{cat}</p>
              <ul>
                {list.map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => setSelected(s.id)} aria-current={selected === s.id ? 'true' : undefined}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${selected === s.id ? 'bg-emerald-800 text-white' : 'text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'}`}>
                      <span className="min-w-0 truncate font-semibold">{s.name}</span>
                      <span className={`shrink-0 rounded-full px-2 text-xs font-bold ${selected === s.id ? 'bg-white/20' : s.lines_count ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'}`}>
                        {s.lines_count || '—'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {!filtered.length && <p className="px-3 py-6 text-center text-sm text-slate-500">No service matches.</p>}
        </div>
      </aside>

      {selected && (
        <RecipeEditor key={selected} base={base} serviceId={selected} items={items} canEdit={canEdit}
          onSaved={(summary) => setServices((list) => list.map((s) => (s.id === selected ? { ...s, ...summary } : s)))}
          toast={toast} />
      )}
    </div>
  );
}

function RecipeEditor({ base, serviceId, items, canEdit, onSaved, toast }) {
  const [data, setData] = useState(null);
  const [lines, setLines] = useState([]);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const itemsById = useMemo(() => Object.fromEntries(items.map((i) => [String(i.id), i])), [items]);

  const hydrate = (d) => {
    setData(d);
    setLines(d.lines.length ? d.lines.map((l) => ({ key: String(l.id), item_id: String(l.item_id), quantity_per_service: String(l.quantity_per_service), notes: l.notes || '', inactive: !l.item_active, item_name: l.item_name, usage_unit: l.usage_unit, unit_cost: l.unit_cost })) : []);
    setDirty(false);
    setErrors({});
  };

  const load = useCallback(() => {
    setError('');
    API.get(`${base}/services/${serviceId}/recipe`, { skipCache: true }).then((r) => hydrate(r.data)).catch((err) => setError(apiError(err)));
  }, [base, serviceId]);
  useEffect(() => { load(); }, [load]);

  const setLine = (key, field, value) => { setLines((ls) => ls.map((l) => (l.key === key ? { ...l, [field]: value } : l))); setDirty(true); };
  const costOf = (l) => {
    const it = itemsById[l.item_id];
    const unitCost = it ? it.cost_per_usage_unit : (l.unit_cost || 0);
    return (Number(l.quantity_per_service) || 0) * unitCost;
  };
  const productCost = lines.reduce((s, l) => s + costOf(l), 0);
  const price = data?.service.price || 0;
  const margin = price - productCost;
  const marginPct = price > 0 ? (margin / price) * 100 : null;
  const noCosts = lines.length > 0 && lines.every((l) => costOf(l) === 0);

  const save = async () => {
    const e = {};
    lines.forEach((l, i) => {
      if (!l.item_id) e[`lines.${i}.item_id`] = 'Choose a product.';
      if (!(Number(l.quantity_per_service) > 0)) e[`lines.${i}.quantity_per_service`] = 'More than 0.';
    });
    const ids = lines.map((l) => l.item_id).filter(Boolean);
    if (new Set(ids).size !== ids.length) e.lines = 'Each product can be in the recipe only once.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const res = await API.put(`${base}/services/${serviceId}/recipe`, {
        lines: lines.map((l) => ({ item_id: Number(l.item_id), quantity_per_service: Number(l.quantity_per_service), notes: l.notes || null })),
      });
      toast.success(res.data.message);
      hydrate(res.data);
      onSaved({ lines_count: res.data.lines.length, product_cost: res.data.product_cost, margin: res.data.margin });
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!data) return <div className={cardCls}><SkeletonRows rows={4} cols={3} /></div>;

  return (
    <section className={`${cardCls} min-w-0 overflow-hidden`} aria-labelledby="recipe-title">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
        <div className="min-w-0">
          <h2 id="recipe-title" className="text-lg font-black text-slate-900 dark:text-white">{data.service.name}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">{data.service.category} · price {peso(price)}</p>
        </div>
        <dl className="grid grid-cols-3 gap-3 text-right">
          <div><dt className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">Product cost</dt><dd className="font-black tabular-nums text-slate-900 dark:text-white">{peso(productCost)}</dd></div>
          <div><dt className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">Margin</dt><dd className={`font-black tabular-nums ${margin < 0 ? 'text-red-700 dark:text-red-300' : 'text-emerald-800 dark:text-emerald-300'}`}>{peso(margin)}</dd></div>
          <div><dt className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">Margin %</dt><dd className="font-black tabular-nums text-slate-900 dark:text-white">{marginPct === null ? '—' : `${marginPct.toFixed(1)}%`}</dd></div>
        </dl>
      </header>

      <div className="space-y-3 p-4">
        <p className="flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Quantities are per booking, in each product's usage unit. When a booking of this service is completed, these are deducted from stock (oldest-expiring first).
        </p>
        {noCosts && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">Costs show ₱0 until the products are received through a delivery (cost comes from what you paid).</p>}
        {errors.lines && <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-400">{errors.lines}</p>}

        {!lines.length ? (
          <EmptyState icon={ClipboardList} title="No products in this recipe" text="Completing this service will not deduct any stock."
            action={canEdit ? <Btn icon={Plus} onClick={() => { setLines([blank()]); setDirty(true); }}>Add product</Btn> : null} />
        ) : (
          <ul className="space-y-2">
            {lines.map((l, i) => {
              const it = itemsById[l.item_id];
              const unit = it?.usage_unit || l.usage_unit || '';
              return (
                <li key={l.key} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 p-2 sm:grid-cols-[minmax(0,3fr)_minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:items-start dark:border-slate-800">
                  <Field error={errors[`lines.${i}.item_id`]} className="col-span-2 sm:col-span-1"
                    hint={l.inactive ? 'This product is deactivated — it will be skipped.' : it ? `${peso(it.cost_per_usage_unit)} per ${it.usage_unit}` : undefined}>
                    <Select label={`Product ${i + 1}`} value={l.item_id} disabled={!canEdit} onChange={(v) => setLine(l.key, 'item_id', v)}
                      options={[
                        { value: '', label: 'Choose a product…' },
                        ...(l.item_id && !it ? [{ value: l.item_id, label: `${l.item_name} (inactive)` }] : []),
                        ...items.map((x) => ({ value: String(x.id), label: `${x.name} (${x.usage_unit})` })),
                      ]} />
                  </Field>
                  <Field error={errors[`lines.${i}.quantity_per_service`]}>
                    <div className="relative">
                      <input aria-label={`Quantity per booking, product ${i + 1}`} type="number" inputMode="decimal" min="0" step="any" disabled={!canEdit}
                        value={l.quantity_per_service} onChange={(e) => setLine(l.key, 'quantity_per_service', e.target.value)}
                        className={`${inputCls} pr-16 text-right tabular-nums${errors[`lines.${i}.quantity_per_service`] ? invalidCls : ''}`} />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">{unit}</span>
                    </div>
                  </Field>
                  <div className="flex min-h-11 items-center justify-end text-sm font-bold tabular-nums text-slate-900 dark:text-white" aria-label={`Cost per booking ${peso(costOf(l))}`}>
                    {peso(costOf(l))}
                  </div>
                  {canEdit && (
                    <button type="button" onClick={() => { setLines((ls) => ls.filter((x) => x.key !== l.key)); setDirty(true); }} aria-label={`Remove product ${i + 1}`}
                      className="col-span-2 flex min-h-11 items-center justify-center rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-700 sm:col-span-1 sm:w-11 dark:hover:bg-red-950/50 dark:hover:text-red-400">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  {it && Number(l.quantity_per_service) > 0 && (
                    <p className="col-span-2 text-xs text-slate-500 sm:col-span-4 dark:text-slate-400">{qty(l.quantity_per_service, it.usage_unit)} per booking · 1 {it.purchase_unit} lasts about {Math.floor(it.units_per_purchase / Number(l.quantity_per_service))} bookings</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {canEdit && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <Btn variant="secondary" size="sm" icon={Plus} onClick={() => { setLines((ls) => [...ls, blank()]); setDirty(true); }}>Add product</Btn>
          <div className="flex gap-2">
            {dirty && <Btn variant="ghost" size="sm" icon={Undo2} onClick={() => hydrate(data)} disabled={busy}>Discard</Btn>}
            <Btn icon={Save} onClick={save} busy={busy} disabled={!dirty}>{dirty ? 'Save recipe' : 'Saved'}</Btn>
          </div>
        </footer>
      )}
    </section>
  );
}
