import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  X, Wallet, QrCode, Smartphone, ShieldCheck, Loader2, AlertCircle,
  CheckCircle2, Clock, Lock, ArrowRight, RefreshCw, Banknote, Info,
} from 'lucide-react';
import {
  getPaymentSummary, createCheckoutSession, simulateTestPayment,
  PAYMENT_METHODS, PAYMENT_METHOD_LIST, PAYMENT_SANDBOX_ENABLED,
  defaultMethodFor, formatPeso, formatSchedule, bookingRef, paymentErrorMessage,
} from '../../api/paymongo';

const METHOD_ICON = { gcash: Smartphone, paymaya: Wallet, qrph: QrCode };

const STEPS = ['Review', 'Choose method', 'Approve & done'];

const NEXT_STEPS = {
  gcash: [
    'We open PayMongo’s secure checkout page.',
    'Log in to GCash and approve the exact amount shown.',
    'You return here automatically and your booking is marked paid.',
  ],
  paymaya: [
    'We open PayMongo’s secure checkout page.',
    'Log in to Maya and approve the exact amount shown.',
    'You return here automatically and your booking is marked paid.',
  ],
  qrph: [
    'We open PayMongo’s secure checkout page with a QR code.',
    'Scan it with any bank or e-wallet app (BDO, BPI, GCash, Maya…) and confirm.',
    'Keep the page open — it confirms on its own once the payment lands.',
  ],
};

const timeLeft = (iso) => {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));
  return mins <= 1 ? 'less than a minute' : `${mins} minutes`;
};

// ─── Small building blocks ───────────────────────────────────────────────────

const Stepper = ({ current }) => (
  <ol className="flex items-center gap-1.5 mt-4" aria-label="Payment progress">
    {STEPS.map((label, i) => {
      const done = i < current;
      const active = i === current;
      return (
        <li key={label} className="flex items-center gap-1.5 flex-1 min-w-0">
          <span
            className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black flex-shrink-0 ${
              done ? 'bg-[#bfa15f] text-[#062c22]' : active ? 'bg-white text-[#062c22]' : 'bg-white/15 text-white/60'
            }`}
            aria-current={active ? 'step' : undefined}
          >
            {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : i + 1}
          </span>
          <span className={`text-[10px] font-bold truncate ${active ? 'text-white' : 'text-emerald-200/60'}`}>{label}</span>
          {i < STEPS.length - 1 && <span className="hidden sm:block flex-1 h-px bg-white/15" />}
        </li>
      );
    })}
  </ol>
);

const Notice = ({ tone = 'info', icon: Icon = Info, title, children }) => {
  const tones = {
    info: 'bg-sky-50 border-sky-200 text-sky-900',
    warn: 'bg-amber-50 border-amber-200 text-amber-900',
    error: 'bg-red-50 border-red-200 text-red-800',
    ok: 'bg-emerald-50 border-emerald-200 text-emerald-900',
  };
  return (
    <div className={`flex items-start gap-2.5 p-3.5 rounded-2xl border text-xs leading-relaxed ${tones[tone]}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon className="w-4 h-4 flex-shrink-0 mt-0.5" />
      <div className="min-w-0">
        {title && <p className="font-bold mb-0.5">{title}</p>}
        <div className="opacity-90">{children}</div>
      </div>
    </div>
  );
};

const MethodOption = ({ method, selected, onSelect, disabled }) => {
  const Icon = METHOD_ICON[method.id] || Wallet;
  const isOn = selected === method.id;
  return (
    <label
      className={`flex items-center gap-3 p-3.5 rounded-2xl border-2 cursor-pointer transition-all ${
        isOn ? 'bg-white shadow-md' : 'bg-white/70 border-slate-200 hover:border-slate-300'
      } ${disabled ? 'opacity-60 pointer-events-none' : ''}`}
      style={isOn ? { borderColor: method.color } : undefined}
    >
      <input
        type="radio"
        name="paymongo-method"
        value={method.id}
        checked={isOn}
        onChange={() => onSelect(method.id)}
        className="sr-only"
      />
      <span
        className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
        style={{ background: isOn ? method.color : `${method.color}14`, color: isOn ? '#fff' : method.color }}
      >
        <Icon className="w-5 h-5" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-bold text-sm text-slate-900">{method.label}</span>
        <span className="block text-[11px] text-slate-500">{method.description}</span>
      </span>
      <span
        className="w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0"
        style={{ borderColor: isOn ? method.color : '#cbd5e1' }}
        aria-hidden="true"
      >
        {isOn && <span className="w-2.5 h-2.5 rounded-full" style={{ background: method.color }} />}
      </span>
    </label>
  );
};

// ─── Modal ───────────────────────────────────────────────────────────────────

/**
 * PayMongo payment modal.
 *
 * The amount is always read from the server (/payment/summary) — never from the
 * card the client clicked — so the client sees exactly what PayMongo will charge.
 *
 * Props: appointment ({ id, payment_method? }), onClose(), onPaid() — called when
 * the booking turns out to be already paid (e.g. paid in another tab).
 */
export default function PaymentModal({ appointment, onClose, onPaid, onSuccess }) {
  const apptId = appointment?.id;
  const [summary, setSummary] = useState(null);
  const [loadState, setLoadState] = useState('loading'); // loading | ready | error
  const [loadError, setLoadError] = useState('');
  const [method, setMethod] = useState(() => defaultMethodFor(appointment?.payment_method));
  const [phase, setPhase] = useState('idle'); // idle | redirecting | simulating
  const [error, setError] = useState('');
  const dialogRef = useRef(null);
  const busy = phase !== 'idle';

  const load = useCallback(async () => {
    if (!apptId) {
      setLoadState('error');
      setLoadError('We could not find this booking.');
      return;
    }
    setLoadState('loading');
    setLoadError('');
    try {
      const data = await getPaymentSummary(apptId);
      setSummary(data);
      setLoadState('ready');
    } catch (err) {
      setLoadError(paymentErrorMessage(err, 'We could not load what is owed on this booking.'));
      setLoadState('error');
    }
  }, [apptId]);

  useEffect(() => { load(); }, [load]);

  const close = useCallback(() => { if (!busy) onClose?.(); }, [busy, onClose]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    dialogRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  const isPaid = summary?.payment_status === 'paid';
  const canPay = loadState === 'ready' && summary?.can_pay_online && !isPaid;
  // Dev-only shortcut: works even when PayMongo itself is unavailable.
  const canSimulate = PAYMENT_SANDBOX_ENABLED && loadState === 'ready' && !isPaid && Number(summary?.amount_due) > 0;
  const payableItems = (summary?.items || []).filter((i) => i.payable);
  const settledItems = (summary?.items || []).filter((i) => !i.payable);
  const selected = PAYMENT_METHODS[method] || PAYMENT_METHODS.gcash;
  const step = isPaid ? 3 : busy ? 2 : canPay ? 1 : 0;

  const handlePay = async () => {
    if (!canPay || busy) return;
    setError('');
    setPhase('redirecting');
    try {
      const data = await createCheckoutSession({ appointmentId: apptId, paymentMethodTypes: [method] });
      if (!data?.checkout_url) throw new Error('PayMongo did not return a payment page. Please try again.');
      window.location.assign(data.checkout_url);
    } catch (err) {
      const body = err?.response?.data;
      if (err?.response?.status === 409 && body?.already_paid) {
        setSummary(body);
        setPhase('idle');
        onPaid?.();
        return;
      }
      setError(err?.response ? paymentErrorMessage(err) : (err?.message || paymentErrorMessage(err)));
      setPhase('idle');
      if ([422, 503].includes(err?.response?.status)) load();
    }
  };

  const handleSimulate = async () => {
    if (!canSimulate || busy) return;
    setError('');
    setPhase('simulating');
    try {
      await simulateTestPayment({ appointmentId: apptId, paymentMethod: method });
      onSuccess?.();
      window.location.assign(`/payment/success?appointment_id=${apptId}`);
    } catch (err) {
      setError(paymentErrorMessage(err, 'Test payment failed.'));
      setPhase('idle');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      style={{ background: 'rgba(2,20,15,0.6)', backdropFilter: 'blur(8px)' }}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <motion.div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pay-title"
        initial={{ y: 32, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 32, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 30 }}
        className="w-full sm:max-w-md flex flex-col rounded-t-[1.75rem] sm:rounded-[1.75rem] overflow-hidden shadow-2xl outline-none bg-[#faf8f5]"
        style={{ maxHeight: '94vh' }}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 flex-shrink-0" style={{ background: 'linear-gradient(135deg,#062c22,#0a3d30)' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#e8cc8a]">Secure online payment</p>
              <h2 id="pay-title" className="text-white font-black text-lg leading-tight mt-1">
                {isPaid ? 'This booking is paid' : 'Pay for your booking'}
              </h2>
              <p className="text-emerald-200/80 text-xs mt-0.5">Booking {bookingRef(summary?.appointment_id || apptId)}</p>
            </div>
            <button
              type="button"
              onClick={close}
              disabled={busy}
              aria-label="Close"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-emerald-100 hover:text-white bg-white/10 hover:bg-white/20 transition disabled:opacity-40 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <Stepper current={step} />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-4">
          {loadState === 'loading' && (
            <div className="space-y-3" aria-busy="true" aria-label="Loading payment details">
              {[72, 120, 64].map((h) => (
                <div key={h} className="rounded-2xl bg-slate-200/60 animate-pulse" style={{ height: h }} />
              ))}
            </div>
          )}

          {loadState === 'error' && (
            <div className="space-y-3">
              <Notice tone="error" icon={AlertCircle} title="Couldn’t load your payment details">{loadError}</Notice>
              <button type="button" onClick={load} className="w-full py-3 rounded-xl text-xs font-bold text-emerald-900 bg-white border border-slate-200 hover:bg-slate-50 flex items-center justify-center gap-2 cursor-pointer">
                <RefreshCw className="w-3.5 h-3.5" /> Try again
              </button>
            </div>
          )}

          {loadState === 'ready' && summary && (
            <>
              {isPaid ? (
                <Notice tone="ok" icon={CheckCircle2} title="Nothing left to pay">
                  We have received {formatPeso(summary.amount_paid)} for this booking. You don’t need to pay again.
                </Notice>
              ) : (
                <>
                  {/* 1. What you are paying for */}
                  <section aria-labelledby="pay-summary" className="rounded-2xl bg-white border border-slate-200/80 overflow-hidden">
                    <h3 id="pay-summary" className="px-4 pt-3.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">You are paying for</h3>
                    <ul className="px-4 divide-y divide-slate-100">
                      {payableItems.map((item) => (
                        <li key={item.id} className="py-2.5 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-800 break-words">{item.name}</p>
                            <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <Clock className="w-3 h-3 flex-shrink-0" />
                              {formatSchedule(item.datetime)}{item.duration ? ` · ${item.duration} min` : ''}
                            </p>
                          </div>
                          <span className="text-sm font-bold text-slate-800 tabular-nums whitespace-nowrap">{formatPeso(item.price)}</span>
                        </li>
                      ))}
                      {settledItems.map((item) => (
                        <li key={item.id} className="py-2 flex items-center justify-between gap-3 text-[11px] text-slate-400">
                          <span className="line-through truncate">{item.name}</span>
                          <span className="font-bold whitespace-nowrap">{item.payment_status === 'paid' ? 'Already paid' : 'Cancelled'}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="px-4 py-3.5 bg-emerald-50/70 border-t border-emerald-100 flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-900">Total to pay</span>
                      <span className="text-xl font-black text-emerald-900 tabular-nums">{formatPeso(summary.amount_due)}</span>
                    </div>
                  </section>

                  {!summary.can_pay_online && (
                    <Notice tone="warn" icon={Banknote} title="Online payment isn’t available for this booking">
                      {summary.reason}
                    </Notice>
                  )}

                  {summary.can_pay_online && (
                    <>
                      {summary.checkout_open && (
                        <Notice tone="warn" icon={Clock} title="You started a payment earlier">
                          That payment page closes in {timeLeft(summary.checkout_expires_at)}. Continuing opens a fresh page and closes the old one,
                          so you can never be charged twice. If you already approved it, we’ll detect that automatically.
                        </Notice>
                      )}

                      {/* 2. How to pay */}
                      <fieldset className="space-y-2" disabled={busy}>
                        <legend className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">Choose how to pay</legend>
                        <div role="radiogroup" className="space-y-2">
                          {PAYMENT_METHOD_LIST.map((m) => (
                            <MethodOption key={m.id} method={m} selected={method} onSelect={setMethod} disabled={busy} />
                          ))}
                        </div>
                      </fieldset>

                      {/* 3. What happens next */}
                      <section aria-labelledby="pay-next" className="rounded-2xl bg-white border border-slate-200/80 p-4">
                        <h3 id="pay-next" className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2.5">What happens next</h3>
                        <ol className="space-y-2">
                          {(NEXT_STEPS[method] || NEXT_STEPS.gcash).map((text, i) => (
                            <li key={text} className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed">
                              <span className="w-5 h-5 rounded-full bg-[#062c22] text-[#e8cc8a] text-[10px] font-black flex items-center justify-center flex-shrink-0">{i + 1}</span>
                              <span>{text}</span>
                            </li>
                          ))}
                        </ol>
                        <p className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100">
                          Didn’t finish? No problem — nothing is charged, your booking stays, and you can pay again or pay at the counter.
                        </p>
                      </section>

                      <div className="flex items-center gap-2 text-[11px] text-slate-500 px-1">
                        <ShieldCheck className="w-4 h-4 text-emerald-700 flex-shrink-0" />
                        <span>Processed by <strong className="text-slate-700">PayMongo</strong>. We never see or store your wallet or bank login.</span>
                      </div>

                    </>
                  )}
                </>
              )}

              {canSimulate && (
                <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 p-3 space-y-2">
                  <p className="text-[10px] font-black uppercase tracking-wider text-amber-800">Developer mode only</p>
                  <p className="text-[11px] text-amber-900/80">Marks this booking paid without PayMongo. Hidden in production builds.</p>
                  <button
                    type="button"
                    onClick={handleSimulate}
                    disabled={busy}
                    className="w-full py-2 rounded-xl text-[11px] font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
                  >
                    {phase === 'simulating' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                    Simulate successful payment
                  </button>
                </div>
              )}
              {error && <Notice tone="error" icon={AlertCircle} title="Payment couldn’t start">{error}</Notice>}
            </>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-5 sm:px-6 pt-3.5 border-t border-slate-200/70 bg-white flex flex-col-reverse sm:flex-row gap-2.5 flex-shrink-0"
          style={{ paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className="sm:flex-1 py-3 min-h-[46px] rounded-xl font-bold text-xs text-slate-600 border border-slate-200 hover:bg-slate-50 transition disabled:opacity-40 cursor-pointer"
          >
            {isPaid || (loadState === 'ready' && !summary?.can_pay_online) ? 'Close' : 'Not now'}
          </button>
          {canPay && (
            <button
              type="button"
              onClick={handlePay}
              disabled={busy}
              className="sm:flex-[2] py-3 px-4 min-h-[46px] rounded-xl font-bold text-sm text-white flex items-center justify-center gap-2 transition shadow-lg disabled:opacity-70 cursor-pointer hover:brightness-110"
              style={{ background: 'linear-gradient(135deg,#062c22,#0f5040)' }}
            >
              {phase === 'redirecting' ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> Opening secure page…</>
              ) : (
                <><Lock className="w-3.5 h-3.5 text-[#e8cc8a]" /> Pay {formatPeso(summary.amount_due)} with {selected.label} <ArrowRight className="w-4 h-4" /></>
              )}
            </button>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
