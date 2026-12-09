import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard, RefreshCw, Inbox, CalendarCheck, Activity, Banknote, Users, ArrowRight, AlertTriangle, CheckCircle2,
} from 'lucide-react';
import API from '../../api/axios';
import StaffLayout from './StaffLayout';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  Panel, BookingCard, BookingActionDialogs, StatusPill, Btn, apiError, fmtTime, peso,
} from '../../components/staff/staffUi';

const Stat = ({ icon: Icon, label, value, hint, tone = 'text-emerald-800 dark:text-emerald-300', to }) => {
  const body = (
    <Panel className={`p-4 sm:p-5 h-full ${to ? 'hover:border-emerald-300 dark:hover:border-emerald-500/40 transition' : ''}`}>
      <div className="flex items-center justify-between">
        <span className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider">{label}</span>
        <Icon className={`w-4 h-4 ${tone}`} />
      </div>
      <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white mt-2 tabular-nums">{value}</p>
      <p className="text-[11px] text-slate-400 mt-0.5">{hint}</p>
    </Panel>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
};

const StaffDashboard = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [action, setAction] = useState(null);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const r = await API.get('/staff/dashboard', { skipCache: true });
      setData(r.data);
      setError('');
    } catch (e) {
      const msg = apiError(e, 'Couldn’t load the dashboard.');
      setError(msg);
      if (manual) toastRef.current.error(msg);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60000);
    return () => clearInterval(t);
  }, [load]);

  const done = (message, tone = 'success') => {
    setAction(null);
    (toast[tone] || toast.success)(message);
    load();
  };

  const s = data?.stats || {};
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const loading = !data && !error;

  return (
    <StaffLayout title="Dashboard" subtitle="Front desk overview" icon={LayoutDashboard}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-black text-slate-900 dark:text-white">{greeting}, {user?.name?.split(' ')[0] || 'there'}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })} · Here’s what needs you today.
            </p>
          </div>
          <Btn tone="ghost" onClick={() => load(true)} busy={refreshing}><RefreshCw className="w-3.5 h-3.5" /> Refresh</Btn>
        </div>

        {error && !data && (
          <Panel className="p-6 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
            <p className="text-sm font-bold">{error}</p>
            <Btn onClick={() => load(true)}>Try again</Btn>
          </Panel>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Stat icon={Inbox} label="New requests" value={loading ? '–' : s.requests ?? 0} hint="waiting for a therapist" tone="text-amber-600" to="/staff/appointments?tab=attention" />
          <Stat icon={Banknote} label="To settle" value={loading ? '–' : s.to_settle ?? 0} hint="finished, collect payment" tone="text-violet-600" to="/staff/appointments?tab=attention" />
          <Stat icon={CalendarCheck} label="Today" value={loading ? '–' : s.today_total ?? 0} hint={`${s.in_session ?? 0} in session · ${s.completed_today ?? 0} done`} to="/staff/appointments?tab=today" />
          <Stat icon={Activity} label="Collected today" value={loading ? '–' : peso(s.collected_today)} hint={`${s.on_duty_today ?? 0} of ${s.total_therapists ?? 0} therapists on duty`} />
        </div>

        <div className="grid lg:grid-cols-5 gap-6">
          <section className="lg:col-span-3 space-y-3" aria-labelledby="attn">
            <div className="flex items-center justify-between">
              <h3 id="attn" className="text-sm font-black text-slate-900 dark:text-white">Needs your action</h3>
              <Link to="/staff/appointments?tab=attention" className="text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:underline flex items-center gap-1">See all <ArrowRight className="w-3.5 h-3.5" /></Link>
            </div>
            {loading ? (
              <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="h-32 rounded-3xl bg-white dark:bg-white/5 animate-pulse" />)}</div>
            ) : (data?.attention?.length ?? 0) === 0 ? (
              <Panel className="p-8 text-center">
                <CheckCircle2 className="w-9 h-9 text-emerald-600 mx-auto mb-2" />
                <p className="text-sm font-bold">All caught up</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">No requests to approve and nothing to settle right now.</p>
              </Panel>
            ) : (
              <div className="space-y-3">
                {data.attention.slice(0, 6).map((b) => <BookingCard key={b.id} b={b} onAction={(type, booking) => setAction({ type, booking })} />)}
              </div>
            )}
          </section>

          <aside className="lg:col-span-2 space-y-6">
            <section className="space-y-3" aria-labelledby="today-h">
              <h3 id="today-h" className="text-sm font-black text-slate-900 dark:text-white">Today’s schedule</h3>
              <Panel className="divide-y divide-slate-100 dark:divide-white/10">
                {loading && <div className="h-24 animate-pulse" />}
                {!loading && (data?.today?.length ?? 0) === 0 && <p className="p-5 text-xs text-slate-500 dark:text-slate-400">No bookings today.</p>}
                {data?.today?.map((b) => (
                  <div key={b.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="w-16 text-xs font-black tabular-nums text-slate-900 dark:text-white">{fmtTime(b.starts_at)}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-bold truncate">{b.client?.name}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">{b.therapist?.name || 'No therapist'} · {b.service}</span>
                    </span>
                    <StatusPill status={b.status} />
                  </div>
                ))}
              </Panel>
            </section>

            <section className="space-y-3" aria-labelledby="team-h">
              <div className="flex items-center justify-between">
                <h3 id="team-h" className="text-sm font-black text-slate-900 dark:text-white">Therapists today</h3>
                <Link to="/staff/therapists" className="text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:underline flex items-center gap-1"><Users className="w-3.5 h-3.5" /> Duty roster</Link>
              </div>
              <Panel className="divide-y divide-slate-100 dark:divide-white/10">
                {!loading && (data?.therapists?.length ?? 0) === 0 && <p className="p-5 text-xs text-slate-500">No therapist accounts yet.</p>}
                {data?.therapists?.map((t) => (
                  <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                    <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${t.in_session ? 'bg-sky-500' : t.on_duty_today ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-bold truncate">{t.name}</span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {!t.active ? 'Account inactive' : t.in_session ? `In session with ${t.in_session.client} until ${t.in_session.until}` : t.on_duty_today ? `On duty · ${t.today_sessions} booking${t.today_sessions === 1 ? '' : 's'}` : 'Off today'}
                      </span>
                    </span>
                  </div>
                ))}
              </Panel>
            </section>
          </aside>
        </div>
      </div>

      <AnimatePresence>
        {action && <BookingActionDialogs action={action} onClose={() => setAction(null)} onDone={done} />}
      </AnimatePresence>
    </StaffLayout>
  );
};

export default StaffDashboard;
