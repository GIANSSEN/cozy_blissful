import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Users, RefreshCw, Loader2, AlertTriangle, Search, Lock } from 'lucide-react';
import API from '../../api/axios';
import StaffLayout from './StaffLayout';
import { useToast } from '../../context/ToastContext';
import { Panel, Btn, apiError, ymd } from '../../components/staff/staffUi';

const DAYS = 14;

/**
 * Duty roster: therapists × next 14 days. Tap a cell to put a therapist on or
 * off duty. Days with bookings can't be switched off (reassign first).
 */
const StaffTherapists = () => {
  const { toast } = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [therapists, setTherapists] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState({});
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');

  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + i);
    return d;
  }), []);
  const today = ymd(days[0]);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const r = await API.get('/staff/therapists', { params: { days: DAYS }, skipCache: true });
      setTherapists(r.data.therapists || []);
      setError('');
    } catch (e) {
      const msg = apiError(e, 'Couldn’t load the roster.');
      setError(msg);
      if (manual) toastRef.current.error(msg);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const toggle = async (t, date) => {
    const key = `${t.id}|${date}`;
    if (pending[key]) return;
    const on = t.availabilities.includes(date);
    if (on && t.booked_days?.[date]) {
      toast.warning(`${t.name} has ${t.booked_days[date]} booking${t.booked_days[date] > 1 ? 's' : ''} that day. Reassign ${t.booked_days[date] > 1 ? 'them' : 'it'} first.`);
      return;
    }
    if (!on && !t.active) {
      toast.warning(`${t.name}'s account is inactive.`);
      return;
    }
    setPending((p) => ({ ...p, [key]: true }));
    // Optimistic update; rolled back on error.
    const flip = (list, add) => (add ? [...list, date] : list.filter((d) => d !== date));
    setTherapists((list) => list.map((x) => (x.id === t.id ? { ...x, availabilities: flip(x.availabilities, !on) } : x)));
    try {
      const r = await API.post('/staff/availability/toggle', { therapist_id: t.id, date, available: !on });
      toast[r.data.available ? 'success' : 'info'](r.data.message);
    } catch (e) {
      setTherapists((list) => list.map((x) => (x.id === t.id ? { ...x, availabilities: flip(x.availabilities, on) } : x)));
      toast.error(apiError(e, 'Couldn’t update duty.'));
    } finally {
      setPending((p) => { const n = { ...p }; delete n[key]; return n; });
    }
  };

  const shown = (therapists || []).filter((t) => !query.trim() || t.name.toLowerCase().includes(query.trim().toLowerCase()));
  const onDutyCount = (date) => (therapists || []).filter((t) => t.availabilities.includes(date)).length;

  return (
    <StaffLayout title="Availability Calendar" subtitle="Duty roster · who works which day" icon={Users}>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
            Tap a day to put a therapist on or off duty. Clients can only be assigned to therapists who are on duty.
            Days with <span className="font-bold text-amber-700 dark:text-amber-300">bookings</span> are locked on — reassign those bookings first.
          </p>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={60} placeholder="Find therapist" aria-label="Find therapist"
                className="pl-9 pr-3 py-2.5 rounded-xl text-xs bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-emerald-600 w-44" />
            </div>
            <Btn tone="ghost" onClick={() => load(true)} busy={refreshing} aria-label="Refresh"><RefreshCw className="w-3.5 h-3.5" /></Btn>
          </div>
        </div>

        {error && !therapists && (
          <Panel className="p-6 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
            <p className="text-sm font-bold">{error}</p>
            <Btn onClick={() => load(true)}>Try again</Btn>
          </Panel>
        )}

        {!therapists && !error && <div className="h-72 rounded-3xl bg-white dark:bg-white/5 animate-pulse" />}

        {therapists && (
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <caption className="sr-only">Therapist duty for the next {DAYS} days</caption>
                <thead>
                  <tr className="bg-slate-50 dark:bg-white/5">
                    <th scope="col" className="sticky left-0 z-10 bg-slate-50 dark:bg-[#1a2232] text-left px-4 py-3 font-black min-w-[170px]">Therapist</th>
                    {days.map((d) => {
                      const ds = ymd(d);
                      return (
                        <th key={ds} scope="col" className={`px-1 py-2 text-center font-bold min-w-[52px] ${ds === today ? 'text-emerald-800 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}`}>
                          <span className="block text-[10px] uppercase">{d.toLocaleDateString('en-PH', { weekday: 'short' })}</span>
                          <span className="block text-sm font-black">{d.getDate()}</span>
                          <span className="block text-[9px] font-semibold opacity-70">{onDutyCount(ds)} on</span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                  {shown.length === 0 && (
                    <tr><td colSpan={DAYS + 1} className="p-8 text-center text-slate-500">{therapists.length ? 'No therapist matches that name.' : 'No therapist accounts yet. Ask an admin to add one.'}</td></tr>
                  )}
                  {shown.map((t) => (
                    <tr key={t.id}>
                      <th scope="row" className="sticky left-0 z-10 bg-white dark:bg-[#151c28] text-left px-4 py-3 font-normal">
                        <span className="block text-xs font-bold text-slate-900 dark:text-white truncate max-w-[160px]">{t.name}</span>
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[160px]">{t.active ? t.specialty : 'Inactive account'}</span>
                      </th>
                      {days.map((d) => {
                        const ds = ymd(d);
                        const on = t.availabilities.includes(ds);
                        const booked = t.booked_days?.[ds] || 0;
                        const busy = !!pending[`${t.id}|${ds}`];
                        const label = `${t.name}, ${d.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })}: ${on ? 'on duty' : 'off'}${booked ? `, ${booked} booking${booked > 1 ? 's' : ''}` : ''}`;
                        return (
                          <td key={ds} className="p-1 text-center">
                            <button
                              type="button" onClick={() => toggle(t, ds)} disabled={busy} aria-pressed={on} aria-label={label} title={label}
                              className={`relative w-11 h-11 rounded-xl inline-flex items-center justify-center font-black transition cursor-pointer disabled:cursor-wait ${on ? 'bg-[#062c22] text-white hover:bg-[#0a3d30] dark:bg-emerald-700' : 'bg-slate-100 dark:bg-white/5 text-slate-400 hover:bg-emerald-50 dark:hover:bg-white/10'} ${!t.active && !on ? 'opacity-40' : ''}`}
                            >
                              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : on ? (booked ? booked : '✓') : '–'}
                              {on && booked > 0 && <Lock className="absolute top-1 right-1 w-2.5 h-2.5 text-[#e8cc8a]" />}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap gap-4 px-4 py-3 border-t border-slate-100 dark:border-white/10 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5"><span className="w-4 h-4 rounded bg-[#062c22] text-white text-[9px] flex items-center justify-center">✓</span> On duty</span>
              <span className="flex items-center gap-1.5"><span className="w-4 h-4 rounded bg-[#062c22] text-white text-[9px] flex items-center justify-center">2</span> On duty · number of bookings (locked)</span>
              <span className="flex items-center gap-1.5"><span className="w-4 h-4 rounded bg-slate-100 dark:bg-white/10 text-[9px] flex items-center justify-center">–</span> Off</span>
            </div>
          </Panel>
        )}
      </div>
    </StaffLayout>
  );
};

export default StaffTherapists;
