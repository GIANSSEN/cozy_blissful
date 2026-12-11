import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, Plus, Pencil, Power, Trash2, Phone, Mail, MapPin, Clock } from 'lucide-react';
import API from '../../api/axios';
import { useToast } from '../../context/ToastContext';
import { invBase, apiError, fieldErrors, dateFmt } from './invShared';
import {
  cardCls, inputCls, invalidCls, Btn, Badge, Field, SearchInput, Select, EmptyState, SkeletonRows,
  Pagination, FormModal, ConfirmDialog, ErrorBanner,
} from './invUi';

export default function SuppliersTab({ portal = 'admin', perms }) {
  const base = invBase(portal);
  const { toast } = useToast();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [active, setActive] = useState('all');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(null);
  const [confirm, setConfirm] = useState(null); // {supplier, kind:'delete'|'toggle'}
  const [busy, setBusy] = useState(false);
  const reqId = useRef(0);
  const [q, setQ] = useState('');

  useEffect(() => { const t = setTimeout(() => setQ(search), 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setPage(1); }, [q, active]);

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    setError('');
    try {
      const res = await API.get(`${base}/suppliers`, { params: { search: q || undefined, active, page }, skipCache: true });
      if (id !== reqId.current) return;
      setRows(res.data.data || []);
      setMeta(res.data.meta);
    } catch (err) {
      if (id === reqId.current) setError(apiError(err, 'Could not load suppliers.'));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [base, q, active, page]);

  useEffect(() => { load(); }, [load]);

  const runConfirm = async () => {
    const { supplier, kind } = confirm;
    setBusy(true);
    try {
      const res = kind === 'delete'
        ? await API.delete(`${base}/suppliers/${supplier.id}`)
        : await API.post(`${base}/suppliers/${supplier.id}/toggle-status`);
      toast.success(res.data.message);
      setConfirm(null);
      load();
    } catch (err) {
      toast.error(apiError(err));
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className={`${cardCls} flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:p-4`}>
        <SearchInput value={search} onChange={setSearch} placeholder="Search supplier or contact…" label="Search suppliers" className="flex-1" />
        <Select label="Status" value={active} onChange={setActive} className="sm:!w-44"
          options={[{ value: 'all', label: 'All suppliers' }, { value: '1', label: 'Active' }, { value: '0', label: 'Inactive' }]} />
        {perms.suppliers && <Btn icon={Plus} onClick={() => setForm({})}>Add supplier</Btn>}
      </div>

      <ErrorBanner message={error} onRetry={load} />

      <div className={`${cardCls} overflow-hidden`}>
        {loading && !rows.length ? <SkeletonRows rows={4} cols={4} /> : !rows.length ? (
          <EmptyState icon={Building2} title={q ? 'No supplier matches your search' : 'No suppliers yet'}
            text={q ? 'Try another name.' : 'Add the companies you buy products from.'}
            action={perms.suppliers && !q ? <Btn icon={Plus} onClick={() => setForm({})}>Add supplier</Btn> : null} />
        ) : (
          <>
            <ul className={`grid grid-cols-1 gap-px bg-slate-100 md:grid-cols-2 xl:grid-cols-3 dark:bg-slate-800 ${loading ? 'opacity-60' : ''}`}>
              {rows.map((s) => (
                <li key={s.id} className="flex flex-col gap-3 bg-white p-4 dark:bg-slate-900">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-bold text-slate-900 dark:text-white">{s.name}</p>
                      {s.contact_person && <p className="text-sm text-slate-600 dark:text-slate-400">{s.contact_person}</p>}
                    </div>
                    <Badge status={s.is_active ? 'active' : 'cancelled'} label={s.is_active ? 'Active' : 'Inactive'} />
                  </div>
                  <ul className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
                    {s.phone && <li className="flex items-center gap-2"><Phone className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><a className="hover:underline" href={`tel:${s.phone.replace(/\s/g, '')}`}>{s.phone}</a></li>}
                    {s.email && <li className="flex items-center gap-2 min-w-0"><Mail className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><a className="truncate hover:underline" href={`mailto:${s.email}`}>{s.email}</a></li>}
                    {s.address && <li className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span className="break-words">{s.address}</span></li>}
                    <li className="flex items-center gap-2"><Clock className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />Lead time {s.lead_time_days} day{s.lead_time_days === 1 ? '' : 's'}</li>
                  </ul>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                    <span>{s.items_count ?? 0} item{s.items_count === 1 ? '' : 's'}</span>
                    <span>{s.open_po_count ?? 0} open order{s.open_po_count === 1 ? '' : 's'}</span>
                    <span>Last delivery: {s.last_delivery_at ? dateFmt(s.last_delivery_at) : 'none'}</span>
                  </div>
                  {perms.suppliers && (
                    <div className="mt-auto flex flex-wrap gap-2 pt-1">
                      <Btn variant="secondary" size="sm" icon={Pencil} onClick={() => setForm(s)}>Edit</Btn>
                      <Btn variant="ghost" size="sm" icon={Power} onClick={() => setConfirm({ supplier: s, kind: 'toggle' })}>{s.is_active ? 'Deactivate' : 'Activate'}</Btn>
                      <Btn variant="ghost" size="sm" icon={Trash2} onClick={() => setConfirm({ supplier: s, kind: 'delete' })} className="text-red-700 dark:text-red-400">Delete</Btn>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <Pagination meta={meta} onPage={setPage} />
          </>
        )}
      </div>

      <SupplierForm base={base} supplier={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => !busy && setConfirm(null)}
        onConfirm={runConfirm}
        busy={busy}
        icon={confirm?.kind === 'delete' ? Trash2 : Power}
        tone={confirm?.kind === 'delete' || confirm?.supplier?.is_active ? 'danger' : 'primary'}
        title={confirm?.kind === 'delete' ? `Delete ${confirm?.supplier?.name}?` : `${confirm?.supplier?.is_active ? 'Deactivate' : 'Activate'} ${confirm?.supplier?.name}?`}
        message={confirm?.kind === 'delete'
          ? 'Only a supplier with no items, orders or deliveries can be deleted. If it has history, deactivate it instead.'
          : confirm?.supplier?.is_active
            ? 'It will no longer appear when creating purchase orders. Its history stays.'
            : 'It will be available again for new purchase orders.'}
        confirmLabel={confirm?.kind === 'delete' ? 'Delete supplier' : confirm?.supplier?.is_active ? 'Deactivate' : 'Activate'}
      />
    </div>
  );
}

const EMPTY = { name: '', contact_person: '', phone: '', email: '', address: '', lead_time_days: 3, notes: '' };

function SupplierForm({ base, supplier, onClose, onSaved }) {
  const { toast } = useToast();
  const isEdit = Boolean(supplier?.id);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supplier) return;
    setErrors({});
    setF(isEdit ? { ...EMPTY, ...Object.fromEntries(Object.entries(supplier).map(([k, v]) => [k, v ?? ''])) } : EMPTY);
  }, [supplier, isEdit]);

  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  const submit = async () => {
    const e = {};
    if (f.name.trim().length < 2) e.name = 'Enter the supplier name.';
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) e.email = 'Enter a valid email.';
    if (f.lead_time_days === '' || Number(f.lead_time_days) < 0) e.lead_time_days = 'Enter 0 or more days.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const payload = {
      name: f.name.trim(), contact_person: f.contact_person || null, phone: f.phone || null, email: f.email || null,
      address: f.address || null, lead_time_days: Number(f.lead_time_days), notes: f.notes || null,
    };
    try {
      const res = isEdit ? await API.put(`${base}/suppliers/${supplier.id}`, payload) : await API.post(`${base}/suppliers`, payload);
      toast.success(res.data.message);
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(apiError(err));
    } finally {
      setBusy(false);
    }
  };

  const bad = (k) => (errors[k] ? invalidCls : '');

  return (
    <FormModal open={Boolean(supplier)} onClose={onClose} busy={busy} onSubmit={submit} icon={Building2}
      title={isEdit ? `Edit ${supplier.name}` : 'Add supplier'} submitLabel={isEdit ? 'Save changes' : 'Add supplier'}>
      <Field label="Supplier name" required error={errors.name}><input value={f.name} onChange={set('name')} maxLength={150} className={inputCls + bad('name')} /></Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Contact person" error={errors.contact_person}><input value={f.contact_person} onChange={set('contact_person')} maxLength={120} className={inputCls} /></Field>
        <Field label="Phone" error={errors.phone}><input type="tel" inputMode="tel" value={f.phone} onChange={set('phone')} maxLength={40} className={inputCls + bad('phone')} placeholder="0917 123 4567" /></Field>
        <Field label="Email" error={errors.email}><input type="email" inputMode="email" value={f.email} onChange={set('email')} maxLength={150} className={inputCls + bad('email')} /></Field>
        <Field label="Lead time (days)" required error={errors.lead_time_days} hint="Days from order to delivery">
          <input type="number" inputMode="numeric" min="0" max="365" value={f.lead_time_days} onChange={set('lead_time_days')} className={inputCls + bad('lead_time_days')} />
        </Field>
      </div>
      <Field label="Address" error={errors.address}><input value={f.address} onChange={set('address')} maxLength={300} className={inputCls} /></Field>
      <Field label="Notes" error={errors.notes}><textarea rows={3} value={f.notes} onChange={set('notes')} maxLength={2000} className={`${inputCls} py-2`} placeholder="Payment terms, minimum order…" /></Field>
    </FormModal>
  );
}
