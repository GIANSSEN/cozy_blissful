import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  X, Loader2, AlertCircle, Clock, Phone, Home, Building2, StickyNote, Wallet,
  CheckCircle2, CalendarClock, UserCheck, Ban, Banknote, Smartphone, QrCode,
} from 'lucide-react';
import API from '../../api/axios';

// ─── Formatting ──────────────────────────────────────────────────────────────

export const toDate = (v) => {
  if (!v) return null;
  const d = new Date(typeof v === 'string' && !v.includes('T') ? v.replace(' ', 'T') : v);
  return Number.isNaN(d.getTime()) ? null : d;
};
export const fmtTime = (v) => toDate(v)?.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }) ?? '—';
export const fmtDay = (v) => toDate(v)?.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' }) ?? '—';
export const fmtLongDay = (v) => toDate(v)?.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) ?? '—';
export const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const apiError = (err, fallback = 'Something went wrong. Please try again.') =>
  !err?.response ? 'Can’t reach the server. Check your connection and try again.'
    : err.response.status >= 500 ? fallback : (err.response.data?.message || fallback);

export const STATUS = {
  Pending: { label: 'Needs approval', cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30' },
  Confirmed: { label: 'Confirmed', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30' },
  'In Progress': { label: 'In session', cls: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/30' },
  'Completed by Therapist': { label: 'Ready to settle', cls: 'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:border-violet-500/30' },
  Completed: { label: 'Completed', cls: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-white/5 dark:text-slate-300 dark:border-white/10' },
  Cancelled: { label: 'Cancelled', cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30' },
};

export const ATTENTION = {
  settle: { label: 'Collect payment & close', tone: 'text-violet-700 dark:text-violet-300' },
  overdue: { label: 'Time passed — not started', tone: 'text-red-600 dark:text-red-300' },
  approve: { label: 'New request — assign a therapist', tone: 'text-amber-700 dark:text-amber-300' },
  assign: { label: 'Confirmed but no therapist', tone: 'text-amber-700 dark:text-amber-300' },
};

const METHOD_LABEL = { cash: 'Cash', gcash: 'GCash', maya: 'Maya', paymaya: 'Maya', qrph: 'QR Ph', online: 'Online' };
export const methodLabel = (m) => METHOD_LABEL[String(m || '').toLowerCase()] || 'Cash';

// ─── Primitives ──────────────────────────────────────────────────────────────

export const Panel = ({ className = '', children, ...rest }) => (
  <div className={`rounded-3xl bg-white border border-[#efe9df] shadow-[0_4px_20px_rgba(15,23,42,0.04)] dark:bg-[#151c28] dark:border-white/10 ${className}`} {...rest}>{children}</div>
);

export const StatusPill = ({ status }) => {
  const s = STATUS[status] || { label: status, cls: STATUS.Completed.cls };
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap ${s.cls}`}>
      {status === 'In Progress' && <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />}{s.label}
    </span>
  );
};

export const PaymentPill = ({ payment }) => {
  if (!payment) return null;
  if (payment.status === 'paid') {
    return <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30"><CheckCircle2 className="w-3 h-3" /> Paid {peso(payment.paid)}{payment.paid_method ? ` · ${methodLabel(payment.paid_method)}` : ''}</span>;
  }
  const text = payment.status === 'partially_paid' ? `Part paid · ${peso(payment.due)} left`
    : payment.status === 'awaiting_payment' ? `Paying online… ${peso(payment.due)}`
      : `Unpaid ${peso(payment.due)} · ${methodLabel(payment.chosen_method)}`;
  return <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-900 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30"><Wallet className="w-3 h-3" /> {text}</span>;
};

export const Btn = ({ tone = 'primary', className = '', busy, children, ...rest }) => {
  const tones = {
    primary: 'text-white bg-[#062c22] hover:bg-[#0a3d30] dark:bg-emerald-700 dark:hover:bg-emerald-600',
    ghost: 'text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 dark:bg-white/5 dark:text-slate-200 dark:border-white/10 dark:hover:bg-white/10',
    danger: 'text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
    solidDanger: 'text-white bg-red-600 hover:bg-red-700',
    violet: 'text-white bg-violet-700 hover:bg-violet-800',
  };
  return (
    <button type="button" className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${tones[tone]} ${className}`} disabled={busy || rest.disabled} {...rest}>
      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{children}
    </button>
  );
};

export const ErrorNote = ({ children }) => children ? (
  <p role="alert" className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30">
    <AlertCircle className="w-4 h-4 flex-shrink-0" /> <span>{children}</span>
  </p>
) : null;

/** Accessible bottom-sheet / centered dialog. */
export const Dialog = ({ title, subtitle, icon: Icon, onClose, busy, children, footer, wide }) => {
  const ref = useRef(null);
  const close = useCallback(() => { if (!busy) onClose(); }, [busy, onClose]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);
  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/60 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <motion.div
        ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }}
        className={`w-full ${wide ? 'sm:max-w-xl' : 'sm:max-w-md'} max-h-[92vh] flex flex-col bg-white dark:bg-[#151c28] text-slate-800 dark:text-slate-100 rounded-t-3xl sm:rounded-3xl shadow-2xl outline-none`}
      >
        <div className="flex items-start gap-3 p-5 pb-3 border-b border-slate-100 dark:border-white/10">
          {Icon && <span className="w-10 h-10 rounded-2xl flex items-center justify-center bg-[#062c22]/[0.07] dark:bg-white/10 text-emerald-900 dark:text-emerald-300 flex-shrink-0"><Icon className="w-5 h-5" /></span>}
          <div className="flex-1 min-w-0">
            <h3 className="font-black text-base leading-tight">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={close} disabled={busy} aria-label="Close" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer disabled:opacity-40"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">{children}</div>
        {footer && <div className="p-4 border-t border-slate-100 dark:border-white/10 flex flex-col-reverse sm:flex-row gap-2 sm:justify-end" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>{footer}</div>}
      </motion.div>
    </motion.div>
  );
};

/** Compact booking summary used at the top of every dialog. */
export const BookingSummary = ({ b }) => (
  <div className="rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200/70 dark:border-white/10 p-3.5 text-xs space-y-1.5">
    <div className="flex items-center justify-between gap-2">
      <span className="font-black text-sm text-slate-900 dark:text-white truncate">{b.client?.name}</span>
      <span className="font-mono text-[11px] text-slate-500">{b.ref}</span>
    </div>
    <p className="text-slate-700 dark:text-slate-300">{b.service}</p>
    <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> {fmtDay(b.starts_at)} · {fmtTime(b.starts_at)}–{fmtTime(b.ends_at)} ({b.duration} min)</p>
  </div>
);

// ─── Booking card ────────────────────────────────────────────────────────────

export const BookingCard = ({ b, onAction, compact = false }) => {
  const isHome = b.service_type === 'home_service';
  const att = b.attention ? ATTENTION[b.attention] : null;
  const canChange = ['Pending', 'Confirmed'].includes(b.status);
  return (
    <Panel className="p-4 sm:p-5 space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-14 flex-shrink-0 text-center rounded-2xl bg-[#062c22] text-white py-2">
          <p className="text-[9px] font-bold uppercase opacity-70">{fmtDay(b.starts_at).split(',')[0]}</p>
          <p className="text-sm font-black leading-tight">{fmtTime(b.starts_at).replace(/\s?[AP]M/i, '')}</p>
          <p className="text-[9px] font-bold opacity-70">{fmtTime(b.starts_at).match(/[AP]M/i)?.[0]}</p>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-black text-sm text-slate-900 dark:text-white truncate">{b.client?.name}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 break-words">{b.service}</p>
            </div>
            <StatusPill status={b.status} />
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{fmtDay(b.starts_at)} · {fmtTime(b.starts_at)}–{fmtTime(b.ends_at)} · {b.ref}</p>
          {att && <p className={`text-[11px] font-bold mt-1 ${att.tone}`}>● {att.label}</p>}
        </div>
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300">
            <UserCheck className="w-3 h-3" /> {b.therapist?.name || 'No therapist yet'}
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 max-w-full">
            {isHome ? <Home className="w-3 h-3 flex-shrink-0" /> : <Building2 className="w-3 h-3" />}
            <span className="truncate">{isHome ? (b.client_address || 'Home service') : 'At the salon'}</span>
          </span>
          {b.client?.phone && (
            <a href={`tel:${b.client.phone}`} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 text-emerald-800 dark:text-emerald-300 font-bold hover:border-emerald-500"><Phone className="w-3 h-3" /> {b.client.phone}</a>
          )}
          <PaymentPill payment={b.payment} />
        </div>
      )}

      {!compact && b.notes && (
        <p className="text-[11px] text-amber-950 dark:text-amber-200 bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/60 dark:border-amber-500/20 rounded-xl px-3 py-2 flex items-start gap-1.5 whitespace-pre-line">
          <StickyNote className="w-3.5 h-3.5 flex-shrink-0 mt-px" /> <span className="break-words">{b.notes}</span>
        </p>
      )}

      {(canChange || b.status === 'Completed by Therapist') && (
        <div className="flex flex-wrap gap-2 pt-1">
          {b.status === 'Completed by Therapist' && (
            <Btn tone="violet" onClick={() => onAction('settle', b)}><Banknote className="w-3.5 h-3.5" /> {b.payment?.due > 0 ? `Collect ${peso(b.payment.due)}` : 'Close booking'}</Btn>
          )}
          {canChange && (
            <>
              <Btn onClick={() => onAction('assign', b)}><UserCheck className="w-3.5 h-3.5" /> {b.therapist ? 'Change therapist' : b.status === 'Pending' ? 'Assign & confirm' : 'Assign therapist'}</Btn>
              {!compact && <Btn tone="ghost" onClick={() => onAction('reschedule', b)}><CalendarClock className="w-3.5 h-3.5" /> Reschedule</Btn>}
              {!compact && <Btn tone="danger" onClick={() => onAction('cancel', b)}><Ban className="w-3.5 h-3.5" /> Cancel</Btn>}
            </>
          )}
        </div>
      )}
      {b.status === 'In Progress' && <p className="text-[11px] text-sky-700 dark:text-sky-300 font-semibold">With {b.therapist?.name || 'therapist'} now · ends around {fmtTime(b.ends_at)}. The therapist will mark it finished.</p>}
    </Panel>
  );
};

// ─── Assign ──────────────────────────────────────────────────────────────────

export const AssignDialog = ({ booking, onClose, onDone }) => {
  const [opts, setOpts] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    API.get(`/staff/appointments/${booking.id}/assign-options`)
      .then((r) => {
        setOpts(r.data.therapists);
        const first = r.data.therapists.find((t) => t.available && !t.is_current);
        setSelected(first?.id ?? null);
      })
      .catch((e) => setError(apiError(e, 'Couldn’t load therapists.')));
  }, [booking.id]);

  const submit = async () => {
    if (!selected) return;
    setBusy(true); setError('');
    try {
      const r = await API.post(`/staff/appointments/${booking.id}/assign`, { therapist_id: selected });
      onDone(r.data.message);
    } catch (e) {
      setError(apiError(e));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={booking.status === 'Pending' ? 'Assign therapist & confirm' : 'Change therapist'}
      subtitle={booking.status === 'Pending' ? 'The client gets a confirmation email.' : 'Only therapists on duty and free at this time can be chosen.'}
      icon={UserCheck} onClose={onClose} busy={busy}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Cancel</Btn><Btn onClick={submit} busy={busy} disabled={!selected}>{booking.status === 'Pending' ? 'Assign & confirm' : 'Save'}</Btn></>}
    >
      <BookingSummary b={booking} />
      {!opts && !error && <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Checking who’s free…</div>}
      {opts && (
        <div role="radiogroup" aria-label="Therapists" className="space-y-2">
          {opts.length === 0 && <p className="text-xs text-slate-500">No therapists have accounts yet.</p>}
          {opts.map((t) => {
            const on = selected === t.id;
            const disabled = !t.available || t.is_current;
            return (
              <label key={t.id} className={`flex items-center gap-3 p-3 rounded-2xl border transition ${disabled ? 'opacity-60 cursor-not-allowed bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10' : on ? 'border-emerald-700 bg-emerald-50 dark:bg-emerald-500/10 cursor-pointer' : 'border-slate-200 dark:border-white/10 hover:border-emerald-400 cursor-pointer'}`}>
                <input type="radio" name="therapist" className="sr-only" disabled={disabled} checked={on} onChange={() => setSelected(t.id)} />
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black ${t.available ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-slate-200 text-slate-500 dark:bg-white/10'}`}>{t.name.charAt(0)}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-bold truncate">{t.name}</span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">{t.is_current ? 'Currently assigned' : t.reason || `Free · ${t.specialty}`}</span>
                </span>
                {t.available && !t.is_current && <span className={`w-4 h-4 rounded-full border-2 ${on ? 'border-emerald-700 bg-emerald-700' : 'border-slate-300'}`} />}
              </label>
            );
          })}
          {opts.length > 0 && !opts.some((t) => t.available && !t.is_current) && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30">
              Nobody else is free. Put a therapist on duty for {fmtDay(booking.starts_at)} in <strong>Duty roster</strong>, or reschedule this booking.
            </p>
          )}
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
    </Dialog>
  );
};

// ─── Cancel ──────────────────────────────────────────────────────────────────

const CANCEL_PRESETS = ['Client asked to cancel', 'No therapist available at that time', 'Client did not show up', 'Duplicate booking'];

export const CancelDialog = ({ booking, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const trimmed = reason.trim();
  const paid = booking.payment?.paid > 0;

  const submit = async () => {
    if (trimmed.length < 5) { setError('Please write a short reason (at least 5 characters).'); return; }
    setBusy(true); setError('');
    try {
      const r = await API.post(`/staff/appointments/${booking.id}/status`, { status: 'Cancelled', reason: trimmed });
      onDone(r.data.message, r.data.refund_due > 0 ? 'warning' : 'success');
    } catch (e) {
      setError(apiError(e));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Cancel this booking?" subtitle="All treatments in this booking will be cancelled. This can’t be undone." icon={Ban}
      onClose={onClose} busy={busy}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Keep booking</Btn><Btn tone="solidDanger" onClick={submit} busy={busy}>Cancel booking</Btn></>}
    >
      <BookingSummary b={booking} />
      {paid && (
        <p className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30">
          The client already paid {peso(booking.payment.paid)} online. You’ll need to refund it after cancelling.
        </p>
      )}
      <div className="space-y-1.5">
        <label htmlFor="cancel-reason" className="text-xs font-bold">Reason <span className="text-red-600">*</span> <span className="font-normal text-slate-500">— the client will see this</span></label>
        <textarea
          id="cancel-reason" rows={3} maxLength={300} value={reason}
          onChange={(e) => { setReason(e.target.value); setError(''); }}
          aria-invalid={!!error}
          className="w-full p-3 rounded-xl text-sm border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
          placeholder="e.g. Client called to cancel"
        />
        <div className="flex flex-wrap gap-1.5">
          {CANCEL_PRESETS.map((p) => (
            <button key={p} type="button" onClick={() => { setReason(p); setError(''); }} className={`text-[11px] px-2.5 py-1 rounded-lg border cursor-pointer ${reason === p ? 'bg-red-600 text-white border-red-600' : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5'}`}>{p}</button>
          ))}
        </div>
        <p className="text-[11px] text-slate-400 text-right">{trimmed.length}/300</p>
      </div>
      <ErrorNote>{error}</ErrorNote>
    </Dialog>
  );
};

// ─── Reschedule ──────────────────────────────────────────────────────────────

export const RescheduleDialog = ({ booking, onClose, onDone }) => {
  const today = ymd(new Date());
  const max = ymd(new Date(Date.now() + 90 * 86400000));
  const [date, setDate] = useState(() => {
    const d = (booking.datetime || '').slice(0, 10);
    return d && d >= today ? d : today;
  });
  const [slots, setSlots] = useState(null);
  const [slotError, setSlotError] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!date || date < today || date > max) { setSlots([]); setSlotError('Choose a date from today up to 90 days ahead.'); return undefined; }
    let alive = true;
    setSlots(null); setTime(''); setSlotError('');
    API.get(`/staff/appointments/${booking.id}/slots`, { params: { date } })
      .then((r) => { if (alive) setSlots(r.data.slots); })
      .catch((e) => { if (alive) { setSlots([]); setSlotError(apiError(e, 'Couldn’t load times.')); } });
    return () => { alive = false; };
  }, [booking.id, date, today, max]);

  const free = (slots || []).filter((s) => s.available);

  const submit = async () => {
    if (!time) { setError('Pick a new time.'); return; }
    setBusy(true); setError('');
    try {
      const r = await API.post(`/staff/appointments/${booking.id}/reschedule`, { datetime: `${date} ${time}`, notes: note.trim() || undefined });
      onDone(r.data.message);
    } catch (e) {
      setError(apiError(e));
      setBusy(false);
    }
  };

  return (
    <Dialog
      wide title="Reschedule booking" subtitle={`Needs ${booking.duration} min in a row${booking.therapist ? ` with ${booking.therapist.name}` : ''}.`} icon={CalendarClock}
      onClose={onClose} busy={busy}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Cancel</Btn><Btn onClick={submit} busy={busy} disabled={!time}>Move to {time ? `${fmtDay(`${date} ${time}`)} ${free.find((s) => s.time === time)?.label}` : '…'}</Btn></>}
    >
      <BookingSummary b={booking} />
      <div className="space-y-1.5">
        <label htmlFor="rs-date" className="text-xs font-bold">New date</label>
        <input id="rs-date" type="date" min={today} max={max} value={date} onChange={(e) => setDate(e.target.value)}
          className="w-full p-3 rounded-xl text-sm border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 focus:outline-none focus:ring-2 focus:ring-emerald-600" />
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-bold">New time</p>
        {slots === null && <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Checking free times…</div>}
        {slots && slots.length > 0 && free.length === 0 && <p className="text-xs text-amber-800 dark:text-amber-300">No free time this day ({slots[0]?.reason?.toLowerCase()}). Try another date.</p>}
        {slots && slots.length > 0 && (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5" role="radiogroup" aria-label="Available times">
            {slots.map((s) => (
              <button
                key={s.time} type="button" role="radio" aria-checked={time === s.time}
                disabled={!s.available} title={s.reason || undefined}
                onClick={() => { setTime(s.time); setError(''); }}
                className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer disabled:cursor-not-allowed ${time === s.time ? 'bg-[#062c22] text-white border-[#062c22]' : s.available ? 'border-slate-200 dark:border-white/10 hover:border-emerald-500' : 'border-transparent bg-slate-100 dark:bg-white/5 text-slate-400 line-through'}`}
              >
                {s.label}{s.current ? ' •' : ''}
              </button>
            ))}
          </div>
        )}
        <ErrorNote>{slotError}</ErrorNote>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="rs-note" className="text-xs font-bold">Note to client <span className="font-normal text-slate-500">(optional)</span></label>
        <input id="rs-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Moved at client’s request"
          className="w-full p-3 rounded-xl text-sm border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 focus:outline-none focus:ring-2 focus:ring-emerald-600" />
      </div>
      <ErrorNote>{error}</ErrorNote>
    </Dialog>
  );
};

// ─── Settle ──────────────────────────────────────────────────────────────────

const PAY_OPTIONS = [
  { id: 'cash', label: 'Cash', icon: Banknote },
  { id: 'gcash', label: 'GCash', icon: Smartphone },
  { id: 'maya', label: 'Maya', icon: Wallet },
  { id: 'qrph', label: 'QR Ph', icon: QrCode },
];

export const SettleDialog = ({ booking, onClose, onDone }) => {
  const due = Number(booking.payment?.due || 0);
  const chosen = String(booking.payment?.chosen_method || 'cash').toLowerCase().replace('paymaya', 'maya');
  const [method, setMethod] = useState(PAY_OPTIONS.some((p) => p.id === chosen) ? chosen : 'cash');
  const [received, setReceived] = useState('');
  const [refNo, setRefNo] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const cash = Number(received);
  const change = method === 'cash' && received !== '' && cash >= due ? cash - due : 0;

  const validate = () => {
    const e = {};
    if (due > 0 && method === 'cash') {
      if (received === '' || Number.isNaN(cash)) e.amount_received = 'Enter the cash received.';
      else if (cash < due) e.amount_received = `Must be at least ${peso(due)}.`;
      else if (cash > due + 100000) e.amount_received = 'That amount looks too high — please check.';
    }
    if (due > 0 && method !== 'cash') {
      const r = refNo.trim();
      if (!r) e.reference_no = 'Enter the reference number from the client’s receipt.';
      else if (r.length < 4 || !/^[A-Za-z0-9\- ]+$/.test(r)) e.reference_no = 'Use letters, numbers and dashes (at least 4).';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async () => {
    if (!validate()) return;
    setBusy(true); setError('');
    try {
      const r = await API.post(`/staff/appointments/${booking.id}/settle-payment`, {
        payment_method: method,
        amount_received: method === 'cash' && due > 0 ? cash : undefined,
        reference_no: method !== 'cash' && due > 0 ? refNo.trim() : undefined,
        notes: note.trim() || undefined,
      });
      onDone(r.data.message);
    } catch (e) {
      const server = e?.response?.data?.errors;
      if (server) setErrors(Object.fromEntries(Object.entries(server).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])));
      setError(apiError(e));
      setBusy(false);
    }
  };

  const input = (bad) => `w-full p-3 rounded-xl text-sm border bg-white dark:bg-white/5 focus:outline-none focus:ring-2 ${bad ? 'border-red-400 focus:ring-red-400' : 'border-slate-200 dark:border-white/10 focus:ring-emerald-600'}`;

  return (
    <Dialog
      title={due > 0 ? 'Collect payment & close' : 'Close booking'} subtitle="The therapist has finished. Record the payment to complete this booking." icon={Banknote}
      onClose={onClose} busy={busy}
      footer={<><Btn tone="ghost" onClick={onClose} disabled={busy}>Cancel</Btn><Btn onClick={submit} busy={busy}>{due > 0 ? `Record ${peso(due)} & complete` : 'Complete booking'}</Btn></>}
    >
      <BookingSummary b={booking} />
      <div className="rounded-2xl border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/10 text-xs">
        {booking.services?.filter((s) => s.status !== 'Cancelled').map((s) => (
          <div key={s.id} className="flex justify-between gap-3 px-3.5 py-2">
            <span>{s.name}</span>
            <span className="tabular-nums">{s.payment_status === 'paid' ? <span className="text-emerald-700 dark:text-emerald-300 font-bold">Paid</span> : peso(s.price)}</span>
          </div>
        ))}
        <div className="flex justify-between px-3.5 py-2.5 font-black text-sm"><span>Amount to collect</span><span className="tabular-nums">{peso(due)}</span></div>
      </div>

      {due > 0 ? (
        <>
          <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-4 gap-1.5">
            {PAY_OPTIONS.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={method === p.id} onClick={() => { setMethod(p.id); setErrors({}); }}
                className={`flex flex-col items-center gap-1 py-2.5 rounded-xl text-[11px] font-bold border cursor-pointer ${method === p.id ? 'bg-[#062c22] text-white border-[#062c22]' : 'border-slate-200 dark:border-white/10 hover:border-emerald-500'}`}>
                <p.icon className="w-4 h-4" /> {p.label}
              </button>
            ))}
          </div>
          {method === 'cash' ? (
            <div className="space-y-1.5">
              <label htmlFor="cash-in" className="text-xs font-bold">Cash received <span className="text-red-600">*</span></label>
              <input id="cash-in" type="number" inputMode="decimal" min={due} step="0.01" value={received} onChange={(e) => { setReceived(e.target.value); setErrors({}); }}
                aria-invalid={!!errors.amount_received} className={input(errors.amount_received)} placeholder={due.toFixed(2)} />
              <div className="flex flex-wrap gap-1.5">
                {[due, Math.ceil(due / 100) * 100, Math.ceil(due / 500) * 500, Math.ceil(due / 1000) * 1000].filter((v, i, a) => a.indexOf(v) === i).map((v) => (
                  <button key={v} type="button" onClick={() => { setReceived(String(v)); setErrors({}); }} className="text-[11px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer">{peso(v)}</button>
                ))}
              </div>
              {errors.amount_received ? <p className="text-[11px] text-red-600">{errors.amount_received}</p>
                : change > 0 && <p className="text-sm font-black text-emerald-800 dark:text-emerald-300">Give change: {peso(change)}</p>}
            </div>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="ref-no" className="text-xs font-bold">{PAY_OPTIONS.find((p) => p.id === method)?.label} reference no. <span className="text-red-600">*</span></label>
              <input id="ref-no" maxLength={40} value={refNo} onChange={(e) => { setRefNo(e.target.value); setErrors({}); }} aria-invalid={!!errors.reference_no}
                className={input(errors.reference_no)} placeholder="From the client’s payment screen" />
              {errors.reference_no ? <p className="text-[11px] text-red-600">{errors.reference_no}</p>
                : <p className="text-[11px] text-slate-500">Check that {peso(due)} arrived in the salon’s account before completing.</p>}
            </div>
          )}
        </>
      ) : (
        <p className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30">
          Already paid in full online — nothing to collect.
        </p>
      )}
      <div className="space-y-1.5">
        <label htmlFor="settle-note" className="text-xs font-bold">Desk note <span className="font-normal text-slate-500">(optional, not shown to client)</span></label>
        <input id="settle-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={input(false)} />
      </div>
      <ErrorNote>{error}</ErrorNote>
    </Dialog>
  );
};

/** Renders whichever dialog `action` asks for. */
export const BookingActionDialogs = ({ action, onClose, onDone }) => {
  if (!action) return null;
  const props = { booking: action.booking, onClose, onDone };
  switch (action.type) {
    case 'assign': return <AssignDialog key="assign" {...props} />;
    case 'cancel': return <CancelDialog key="cancel" {...props} />;
    case 'reschedule': return <RescheduleDialog key="reschedule" {...props} />;
    case 'settle': return <SettleDialog key="settle" {...props} />;
    default: return null;
  }
};

