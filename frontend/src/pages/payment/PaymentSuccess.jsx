import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { CheckCircle2, Loader2, Clock, AlertCircle, ArrowRight, Printer, RefreshCw, CalendarCheck, Mail } from 'lucide-react';
import {
  verifyPayment, formatPeso, formatSchedule, bookingRef, paymentChannelLabel, paymentErrorMessage,
} from '../../api/paymongo';

const POLL_EVERY_MS = 3000;
const POLL_LIMIT = 20; // ~1 minute

const HEAD = {
  checking: { icon: Loader2, spin: true, title: 'Confirming your payment…', text: 'This usually takes a few seconds. Please keep this page open.' },
  paid: { icon: CheckCircle2, title: 'Payment received', text: 'Thank you! Your booking is paid and confirmed.' },
  processing: { icon: Clock, title: 'Still confirming your payment', text: 'PayMongo hasn’t told us the result yet. If you approved it, it will show as paid shortly — you won’t be charged twice.' },
  partial: { icon: Clock, title: 'Part of your booking is paid', text: 'We received a payment, but part of this booking is still unpaid. You can settle the rest online or at the counter.' },
  error: { icon: AlertCircle, title: 'We couldn’t check this payment', text: '' },
};

const Row = ({ label, children }) => (
  <div className="flex items-start justify-between gap-4 py-2 text-xs">
    <span className="text-slate-500 flex-shrink-0">{label}</span>
    <span className="font-semibold text-slate-800 text-right break-words">{children}</span>
  </div>
);

export default function PaymentSuccess() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const apptId = params.get('appointment_id');

  const [state, setState] = useState(apptId ? 'checking' : 'error');
  const [details, setDetails] = useState(null);
  const [error, setError] = useState(apptId ? '' : 'This link is missing the booking reference.');
  const timer = useRef(null);
  const tries = useRef(0);
  const alive = useRef(false);

  const stop = () => { clearTimeout(timer.current); timer.current = null; };

  const poll = useCallback(async () => {
    stop();
    try {
      const data = await verifyPayment(apptId);
      if (!alive.current) return;
      setDetails(data);
      if (data.payment_status === 'paid') { setState('paid'); return; }
      tries.current += 1;
      if (tries.current >= POLL_LIMIT) {
        setState(data.payment_status === 'partially_paid' ? 'partial' : 'processing');
        return;
      }
      stop(); timer.current = setTimeout(poll, POLL_EVERY_MS);
    } catch (err) {
      if (!alive.current) return;
      const status = err?.response?.status;
      // Temporary network trouble: keep trying until the limit.
      if (!status || status >= 500) {
        tries.current += 1;
        if (tries.current < POLL_LIMIT) { stop(); timer.current = setTimeout(poll, POLL_EVERY_MS); return; }
      }
      setError(status === 404 || status === 403 ? 'We couldn’t find this booking on your account.' : paymentErrorMessage(err));
      setState('error');
    }
  }, [apptId]);

  useEffect(() => {
    if (!apptId) return undefined;
    alive.current = true;
    poll();
    return () => { alive.current = false; stop(); };
  }, [apptId, poll]);

  const checkAgain = () => {
    stop();
    tries.current = Math.max(0, POLL_LIMIT - 5); // a few more quick checks
    setState('checking');
    setError('');
    poll();
  };

  const head = HEAD[state];
  const HeadIcon = head.icon;
  const paid = state === 'paid';
  const services = details?.services || [];
  const ref = bookingRef(details?.appointment_id || apptId);

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f4f1ec] print:bg-white" style={{ fontFamily: "'Inter', sans-serif" }}>
      <motion.main
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-lg rounded-[1.75rem] overflow-hidden bg-white shadow-xl border border-slate-200/70 my-6 print:shadow-none"
      >
        <header className="px-7 pt-9 pb-7 text-center" style={{ background: 'linear-gradient(135deg,#062c22,#0f5040)' }}>
          <div
            className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 ${paid ? 'bg-[#bfa15f]' : 'bg-white/10 border border-white/20'}`}
            aria-hidden="true"
          >
            <HeadIcon className={`w-8 h-8 ${paid ? 'text-white' : 'text-[#e8cc8a]'} ${head.spin ? 'animate-spin' : ''}`} />
          </div>
          <h1 className="text-2xl font-black text-white" aria-live="polite">{head.title}</h1>
          <p className="text-emerald-100/80 text-sm mt-1.5 max-w-sm mx-auto">{state === 'error' ? error : head.text}</p>
        </header>

        <div className="px-6 sm:px-7 py-6 space-y-5">
          {details && state !== 'error' && (
            <section aria-label="Payment receipt" className="rounded-2xl border border-slate-200 p-4">
              <div className="flex items-center justify-between pb-2 mb-1 border-b border-slate-100">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{paid ? 'Receipt' : 'Booking'}</p>
                <p className="font-mono font-black text-emerald-900 text-sm">{ref}</p>
              </div>

              {services.length > 0 && (
                <ul className="divide-y divide-slate-100">
                  {services.map((s) => (
                    <li key={s.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                      <span className="min-w-0">
                        <span className="block font-bold text-slate-800 truncate">{s.name}</span>
                        <span className="text-[11px] text-slate-500">{s.duration} min{s.status === 'Cancelled' ? ' · cancelled' : ''}</span>
                      </span>
                      <span className="flex items-center gap-2 flex-shrink-0">
                        <span className="font-bold tabular-nums text-slate-800">{formatPeso(s.price)}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${s.payment_status === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>
                          {s.payment_status === 'paid' ? 'Paid' : s.status === 'Cancelled' ? '—' : 'Unpaid'}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-1 pt-1 border-t border-slate-100 divide-y divide-slate-50">
                {details.datetime && <Row label="Appointment">{formatSchedule(details.datetime)}</Row>}
                {details.amount_paid > 0 && <Row label="Amount paid"><span className="text-base font-black text-emerald-900 tabular-nums">{formatPeso(details.amount_paid)}</span></Row>}
                {details.amount_paid > 0 && details.payment_method && <Row label="Paid with">{paymentChannelLabel(details.payment_method)}</Row>}
                {details.paid_at && <Row label="Paid on">{new Date(details.paid_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}</Row>}
              </div>
            </section>
          )}

          {paid && (
            <ul className="space-y-2.5 text-xs text-slate-600">
              <li className="flex items-start gap-2.5"><Mail className="w-4 h-4 text-emerald-700 flex-shrink-0" /> PayMongo has emailed your official payment receipt.</li>
              <li className="flex items-start gap-2.5"><CalendarCheck className="w-4 h-4 text-emerald-700 flex-shrink-0" /> Please arrive 10 minutes early. Nothing more to pay at the counter.</li>
            </ul>
          )}

          {(state === 'processing' || state === 'partial') && (
            <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3 leading-relaxed">
              Your booking is safe either way. If the payment doesn’t show up within a few minutes, you can pay again from your dashboard
              (we close the old payment page first) or pay at the counter.
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 print:hidden">
            {(state === 'processing' || state === 'error') && apptId && (
              <button type="button" onClick={checkAgain} className="sm:flex-1 py-3 min-h-[46px] rounded-xl text-xs font-bold text-emerald-900 bg-white border border-slate-200 hover:bg-slate-50 flex items-center justify-center gap-2 cursor-pointer">
                <RefreshCw className="w-3.5 h-3.5" /> Check again
              </button>
            )}
            {paid && (
              <button type="button" onClick={() => window.print()} className="sm:flex-1 py-3 min-h-[46px] rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 flex items-center justify-center gap-2 cursor-pointer">
                <Printer className="w-3.5 h-3.5" /> Print receipt
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/client/dashboard')}
              disabled={state === 'checking'}
              className="sm:flex-[2] py-3 min-h-[46px] rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 shadow-md disabled:opacity-60 cursor-pointer hover:brightness-110"
              style={{ background: 'linear-gradient(135deg,#062c22,#0f5040)' }}
            >
              {state === 'checking' ? <><Loader2 className="w-4 h-4 animate-spin" /> Please wait…</> : <>Go to my bookings <ArrowRight className="w-4 h-4" /></>}
            </button>
          </div>
        </div>
      </motion.main>
    </div>
  );
}
