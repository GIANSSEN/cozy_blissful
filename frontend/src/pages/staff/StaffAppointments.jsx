import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { CalendarCheck, Search, RefreshCw, Inbox, Clock, CalendarDays, History, AlertTriangle, X } from 'lucide-react';
import API from '../../api/axios';
import StaffLayout from './StaffLayout';
import { useToast } from '../../context/ToastContext';
import { Panel, BookingCard, BookingActionDialogs, Btn, apiError } from '../../components/staff/staffUi';

const TABS = [
  { id: 'attention', label: 'Needs action', icon: Inbox, empty: 'Nothing needs your attention right now.' },
  { id: 'today', label: 'Today', icon: Clock, empty: 'No bookings today.' },
  { id: 'upcoming', label: 'Upcoming', icon: CalendarDays, empty: 'No bookings from tomorrow onwards.' },
  { id: 'history', label: 'History', icon: History, empty: 'No past bookings yet.' },
];

const StaffAppointments = () => {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'attention';
  const { toast } = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [action, setAction] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const r = await API.get('/staff/appointments', { params: { filter: tab, q: debounced || undefined }, skipCache: true });
      setList(r.data.appointments || []);
      setError('');
    } catch (e) {
      const msg = apiError(e, 'Couldn’t load bookings.');
      setError(msg);
      if (manual) toastRef.current.error(msg);
    } finally {
      setRefreshing(false);
    }
  }, [tab, debounced]);

  useEffect(() => { setList(null); load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60000);
    return () => clearInterval(t);
  }, [load]);

  const done = (message, tone = 'success') => {
    setAction(null);
    (toast[tone] || toast.success)(message);
    load();
  };

  const current = TABS.find((t) => t.id === tab);

  return (
    <StaffLayout title="Bookings" subtitle={current.label} icon={CalendarCheck}>
      <div className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Booking lists">
            {TABS.map((t) => {
              const on = t.id === tab;
              return (
                <button
                  key={t.id} type="button" role="tab" aria-selected={on}
                  onClick={() => { setParams({ tab: t.id }); setQuery(''); }}
                  className={`flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold shrink-0 cursor-pointer transition ${on ? 'bg-[#062c22] text-white dark:bg-emerald-700' : 'bg-white dark:bg-white/5 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/10'}`}
                >
                  <t.icon className="w-3.5 h-3.5" /> {t.label}
                  {on && list && <span className="ml-0.5 text-[10px] px-1.5 rounded-full bg-white/20">{list.length}</span>}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex-1 lg:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search" value={query} maxLength={80} onChange={(e) => setQuery(e.target.value)}
                placeholder="Client, treatment, therapist or #ID" aria-label="Search bookings"
                className="w-full pl-9 pr-8 py-2.5 rounded-xl text-xs bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"><X className="w-3.5 h-3.5" /></button>}
            </div>
            <Btn tone="ghost" onClick={() => load(true)} busy={refreshing} aria-label="Refresh"><RefreshCw className="w-3.5 h-3.5" /></Btn>
          </div>
        </div>

        {error && !list && (
          <Panel className="p-6 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
            <p className="text-sm font-bold">{error}</p>
            <Btn onClick={() => load(true)}>Try again</Btn>
          </Panel>
        )}

        {!list && !error ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-36 rounded-3xl bg-white dark:bg-white/5 animate-pulse" />)}</div>
        ) : list && list.length === 0 ? (
          <Panel className="p-12 text-center">
            <CalendarCheck className="w-10 h-10 text-emerald-700/40 mx-auto mb-2" />
            <p className="text-sm font-bold">{debounced ? `Nothing matches “${debounced}”` : current.empty}</p>
            {debounced && <Btn tone="ghost" className="mt-3" onClick={() => setQuery('')}>Clear search</Btn>}
          </Panel>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {list?.map((b) => <BookingCard key={b.id} b={b} onAction={(type, booking) => setAction({ type, booking })} />)}
          </div>
        )}
      </div>

      <AnimatePresence>
        {action && <BookingActionDialogs action={action} onClose={() => setAction(null)} onDone={done} />}
      </AnimatePresence>
    </StaffLayout>
  );
};

export default StaffAppointments;
