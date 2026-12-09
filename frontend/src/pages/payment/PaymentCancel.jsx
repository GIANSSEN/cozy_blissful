import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Loader2, CircleSlash, ArrowRight, RefreshCw, Banknote, ShieldCheck, AlertCircle } from 'lucide-react';
import { cancelCheckout, formatPeso, formatSchedule, bookingRef, paymentErrorMessage } from '../../api/paymongo';

/**
 * PayMongo sends the client here when they back out of the checkout.
 * We close that checkout on the server (so the old link can't be paid later),
 * keep the booking, and offer two clear options: try again or pay at the counter.
 */
export default function PaymentCancel() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const apptId = params.get('appointment_id');

  const [state, setState] = useState(apptId ? 'closing' : 'error'); // closing | ready | error
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState(apptId ? '' : 'This link is missing the booking reference.');
  const ran = useRef(false);

  useEffect(() => {
    if (!apptId || ran.current) return;
    ran.current = true;
    cancelCheckout(apptId)
      .then((data) => {
        // The client may have approved the payment just before pressing "back".
        if (data?.payment_status === 'paid') {
          navigate(`/payment/success?appointment_id=${apptId}`, { replace: true });
          return;
        }
        setSummary(data);
        setState('ready');
      })
      .catch((err) => {
        setError(paymentErrorMessage(err, 'We couldn’t update your booking, but no payment was taken.'));
        setState('error');
      });
  }, [apptId, navigate]);

  const firstItem = summary?.items?.find((i) => i.payable) || summary?.items?.[0];

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f4f1ec]" style={{ fontFamily: "'Inter', sans-serif" }}>
      <motion.main
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-[1.75rem] overflow-hidden bg-white shadow-xl border border-slate-200/70"
      >
        <header className="px-7 pt-9 pb-7 text-center bg-white border-b border-slate-100">
          <div className="w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 bg-amber-50 border border-amber-200" aria-hidden="true">
            {state === 'closing'
              ? <Loader2 className="w-8 h-8 text-amber-600 animate-spin" />
              : <CircleSlash className="w-8 h-8 text-amber-600" />}
          </div>
          <h1 className="text-2xl font-black text-slate-900">Payment not completed</h1>
          <p className="text-slate-500 text-sm mt-1.5">
            {state === 'closing' ? 'Updating your booking…' : 'No money was taken. Your booking is still reserved.'}
          </p>
        </header>

        <div className="px-6 sm:px-7 py-6 space-y-4">
          {state === 'error' && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-2xl border bg-red-50 border-red-200 text-xs text-red-800" role="alert">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" /> <span>{error}</span>
            </div>
          )}

          {state === 'ready' && summary && (
            <section className="rounded-2xl border border-slate-200 p-4 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Booking</span>
                <span className="font-mono font-black text-emerald-900 text-sm">{bookingRef(summary.appointment_id)}</span>
              </div>
              {firstItem?.datetime && (
                <div className="flex justify-between gap-3"><span className="text-slate-500">Appointment</span><span className="font-semibold text-slate-800 text-right">{formatSchedule(firstItem.datetime)}</span></div>
              )}
              <div className="flex justify-between gap-3"><span className="text-slate-500">Still to pay</span><span className="font-black text-slate-900 tabular-nums">{formatPeso(summary.amount_due)}</span></div>
            </section>
          )}

          <div className="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-4 text-xs text-emerald-950 space-y-1.5">
            <p className="font-bold flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-emerald-700" /> What you can do now</p>
            <ul className="list-disc pl-5 space-y-1 text-emerald-900/80">
              <li>Try again with GCash, Maya or QR Ph — it only takes a minute.</li>
              <li>Or simply pay in cash at the front desk on your visit.</li>
            </ul>
          </div>

          <div className="flex flex-col gap-2.5 pt-1">
            {summary?.can_pay_online && (
              <button
                type="button"
                onClick={() => navigate(`/client/dashboard?pay=${summary.appointment_id}`)}
                className="w-full py-3 min-h-[46px] rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 shadow-md cursor-pointer hover:brightness-110"
                style={{ background: 'linear-gradient(135deg,#062c22,#0f5040)' }}
              >
                <RefreshCw className="w-4 h-4" /> Try paying again
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/client/dashboard')}
              disabled={state === 'closing'}
              className="w-full py-3 min-h-[46px] rounded-xl text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Banknote className="w-4 h-4 text-emerald-700" /> I’ll pay at the counter <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </motion.main>
    </div>
  );
}
