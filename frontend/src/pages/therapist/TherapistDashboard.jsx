import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import API from '../../api/axios';
import {
  Briefcase, Clock, MapPin, Calendar, CheckCircle2, LogOut, RefreshCw, Search, X,
  Copy, User, Phone, Play, Flag, Home, Building2, Wallet, AlertTriangle, Loader2,
  CalendarCheck, Hourglass, ListChecks, Navigation, StickyNote, Ban,
} from 'lucide-react';
import RoleIdentityBadge from '../../components/profile/RoleIdentityBadge';
import ProfileMenu from '../../components/profile/ProfileMenu';
import ProfileModal from '../../components/profile/ProfileModal';
import ConfirmModal from '../../components/ui/ConfirmModal';

// ─── Helpers ─────────────────────────────────────────────────────────────────

const B = { deep: '#062c22', green: '#0a3d30', mid: '#0f5c47', gold: '#bfa15f', goldLight: '#e8cc8a', goldDark: '#8c7033' };

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Accepts ISO or "Y-m-d H:i:s" (Safari cannot parse the latter). */
const toDate = (v) => {
  if (!v) return null;
  const d = new Date(typeof v === 'string' && !v.includes('T') ? v.replace(' ', 'T') : v);
  return Number.isNaN(d.getTime()) ? null : d;
};

const fmtTime = (v) => toDate(v)?.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }) ?? '—';
const fmtDay = (v) => toDate(v)?.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' }) ?? '—';
const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ref = (id) => `#${String(id || 0).padStart(5, '0')}`;

const relative = (target, now) => {
  const mins = Math.round((target - now) / 60000);
  if (Math.abs(mins) < 1) return 'now';
  const abs = Math.abs(mins);
  const text = abs < 60 ? `${abs} min` : abs < 1440 ? `${Math.floor(abs / 60)} h ${abs % 60 ? `${abs % 60} min` : ''}`.trim() : `${Math.round(abs / 1440)} day${Math.round(abs / 1440) > 1 ? 's' : ''}`;
  return mins > 0 ? `in ${text}` : `${text} ago`;
};

const ACTIVE = ['Pending', 'Confirmed', 'In Progress'];

const STATUS_STYLE = {
  Pending: { label: 'Awaiting confirmation', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  Confirmed: { label: 'Confirmed', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  'In Progress': { label: 'In session', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  'Completed by Therapist': { label: 'Waiting for sign-off', cls: 'bg-violet-50 text-violet-800 border-violet-200' },
  Completed: { label: 'Completed', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const Card = ({ className = '', children, ...rest }) => (
  <div className={`rounded-3xl bg-white border border-[#efe9df] shadow-[0_4px_20px_rgba(15,23,42,0.04)] ${className}`} {...rest}>{children}</div>
);

const SectionTitle = ({ icon: Icon, title, hint, right }) => (
  <div className="flex items-end justify-between gap-3">
    <div className="flex items-center gap-2.5 min-w-0">
      <span className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#062c22]/[0.07] text-emerald-900 flex-shrink-0"><Icon className="w-4 h-4" /></span>
      <div className="min-w-0">
        <h2 className="text-base font-black text-slate-900 tracking-tight">{title}</h2>
        {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
      </div>
    </div>
    {right}
  </div>
);

// ─── Session card ────────────────────────────────────────────────────────────

const PaymentBadge = ({ s }) => {
  if (s.payment_status === 'paid') {
    return <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200"><CheckCircle2 className="w-3 h-3" /> Paid</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-900 border border-amber-200">
      <Wallet className="w-3 h-3" /> {s.payment_status === 'partially_paid' ? 'Part paid · ' : ''}Collect {peso(s.amount_due)}
    </span>
  );
};

const SessionCard = ({ s, now, onStart, onFinish, onCopy }) => {
  const start = toDate(s.starts_at || s.datetime);
  const startFrom = toDate(s.start_available_at);
  const canStart = ['Pending', 'Confirmed'].includes(s.status) && startFrom && now >= startFrom;
  const isHome = s.service_type === 'home_service';
  const st = STATUS_STYLE[s.status] || { label: s.status, cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  const live = s.status === 'In Progress';
  const mapUrl = isHome && s.client_address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.client_address)}` : null;

  return (
    <Card className={`overflow-hidden ${live ? 'ring-2 ring-sky-300' : ''}`}>
      <div className="flex">
        {/* Time rail */}
        <div className={`w-20 sm:w-24 flex-shrink-0 flex flex-col items-center justify-center py-4 text-center ${live ? 'bg-sky-600 text-white' : 'bg-[#062c22] text-white'}`}>
          <span className="text-[10px] font-bold uppercase tracking-wider opacity-70">{fmtDay(start).split(',')[0]}</span>
          <span className="text-base sm:text-lg font-black leading-tight">{fmtTime(start)}</span>
          <span className="text-[10px] opacity-70 mt-0.5">{s.duration} min</span>
        </div>

        <div className="flex-1 min-w-0 p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-black text-slate-900 text-sm sm:text-base leading-snug break-words">
                {s.services?.length > 1 ? `${s.services.length} treatments` : s.service}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">{fmtDay(start)} · {ref(s.id)}</p>
            </div>
            <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap flex items-center gap-1 ${st.cls}`}>
              {live && <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />}{st.label}
            </span>
          </div>

          {s.services?.length > 1 && (
            <ul className="text-xs text-slate-700 space-y-1">
              {s.services.map((sv) => (
                <li key={sv.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">• {sv.name}</span>
                  <span className="text-[11px] text-slate-400 whitespace-nowrap">{sv.duration} min</span>
                </li>
              ))}
            </ul>
          )}

          <div className="grid sm:grid-cols-2 gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <User className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
              <span className="font-bold text-slate-800 truncate">{s.client_name}</span>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              {isHome ? <Home className="w-3.5 h-3.5 text-teal-600 flex-shrink-0" /> : <Building2 className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />}
              <span className="text-slate-600 truncate" title={s.client_address || undefined}>{isHome ? (s.client_address || 'Home service') : 'At the salon'}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PaymentBadge s={s} />
            {s.client_phone && (
              <>
                <a href={`tel:${s.client_phone}`} className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-white text-emerald-800 border border-slate-200 hover:border-emerald-600">
                  <Phone className="w-3 h-3" /> {s.client_phone}
                </a>
                <button type="button" onClick={() => onCopy(s.client_phone)} aria-label="Copy client phone" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer">
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            {mapUrl && (
              <a href={mapUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100">
                <Navigation className="w-3 h-3" /> Directions
              </a>
            )}
          </div>

          {s.notes && (
            <p className="text-[11px] text-amber-950 bg-amber-50/70 border border-amber-200/60 rounded-xl px-3 py-2 flex items-start gap-1.5">
              <StickyNote className="w-3.5 h-3.5 flex-shrink-0 mt-px text-amber-700" /> <span className="break-words">{s.notes}</span>
            </p>
          )}

          {/* Action */}
          {['Pending', 'Confirmed'].includes(s.status) && (
            <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className={`text-[11px] font-semibold ${s.is_overdue ? 'text-red-600' : 'text-slate-500'}`}>
                {s.is_overdue
                  ? 'Scheduled time has passed — start it if the client is here, or tell the front desk.'
                  : canStart ? `Starts ${relative(start, now)} · client arrived?` : `You can start from ${fmtTime(startFrom)}`}
              </span>
              <button
                type="button"
                onClick={() => onStart(s)}
                disabled={!canStart}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-xl text-xs font-extrabold text-white bg-sky-600 hover:bg-sky-700 disabled:bg-slate-200 disabled:text-slate-500 transition flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
              >
                <Play className="w-4 h-4" /> Start session
              </button>
            </div>
          )}
          {live && (
            <div className="pt-3 border-t border-sky-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-sky-800">Started · expected to end around {fmtTime(s.ends_at)}</span>
              <button
                type="button"
                onClick={() => onFinish(s)}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-xl text-xs font-extrabold text-white transition flex items-center justify-center gap-2 cursor-pointer hover:brightness-110"
                style={{ background: `linear-gradient(135deg, ${B.deep}, ${B.mid})` }}
              >
                <Flag className="w-4 h-4" /> Finish session
              </button>
            </div>
          )}
          {s.status === 'Completed by Therapist' && (
            <p className="pt-3 border-t border-slate-100 text-[11px] text-violet-800 font-semibold flex items-center gap-1.5">
              <Hourglass className="w-3.5 h-3.5" /> Sent to the front desk. They will close it after checking payment.
            </p>
          )}
        </div>
      </div>
    </Card>
  );
};

// ─── Page ────────────────────────────────────────────────────────────────────

const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'signoff', label: 'Waiting sign-off' },
  { id: 'history', label: 'History' },
];

const TherapistDashboard = () => {
  const { user, logout, avatarUrl, setAvatar, updateProfile } = useAuth();
  const { toast } = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const [tab, setTab] = useState(null);
  const [query, setQuery] = useState('');
  const [pendingDates, setPendingDates] = useState({});
  const [bulkBusy, setBulkBusy] = useState(false);
  const [action, setAction] = useState(null); // { type: 'start'|'finish'|'claim', item }
  const [actionBusy, setActionBusy] = useState(false);

  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setRefreshing(true);
    try {
      const res = await API.get('/therapist/dashboard');
      setData(res.data);
      setLoadError('');
    } catch (err) {
      const msg = err?.response?.data?.message || 'We couldn’t load your schedule. Check your connection.';
      setLoadError(msg);
      if (!silent) toastRef.current.error(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { load({ silent: true }); }, [load]);

  // Keep the clock and the data fresh while the tab is visible.
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 30000);
    const sync = setInterval(() => { if (document.visibilityState === 'visible') load({ silent: true }); }, 60000);
    const onVisible = () => { if (document.visibilityState === 'visible') { setNow(new Date()); load({ silent: true }); } };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(tick); clearInterval(sync); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  useEffect(() => {
    if (!profileMenuOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setProfileMenuOpen(false); };
    const onClick = () => setProfileMenuOpen(false);
    window.addEventListener('keydown', onKey);
    const t = setTimeout(() => document.addEventListener('mousedown', onClick), 0);
    return () => { window.removeEventListener('keydown', onKey); clearTimeout(t); document.removeEventListener('mousedown', onClick); };
  }, [profileMenuOpen]);

  const todayStr = ymd(now);
  const availabilities = useMemo(() => data?.availabilities || [], [data]);
  const isOnDutyToday = availabilities.includes(todayStr);
  const sessions = useMemo(() => data?.appointments || [], [data]);
  const jobs = useMemo(() => data?.available_jobs || [], [data]);
  const stats = data?.therapist_stats || {};

  const buckets = useMemo(() => {
    const byTime = (a, b) => (toDate(a.starts_at)?.getTime() ?? 0) - (toDate(b.starts_at)?.getTime() ?? 0);
    const day = (s) => (s.datetime || '').slice(0, 10);
    return {
      today: sessions.filter((s) => day(s) === todayStr && s.status !== 'Completed').sort(byTime),
      upcoming: sessions.filter((s) => ACTIVE.includes(s.status) && day(s) >= todayStr).sort(byTime),
      signoff: sessions.filter((s) => s.status === 'Completed by Therapist').sort(byTime).reverse(),
      history: sessions.filter((s) => s.status === 'Completed' || (ACTIVE.includes(s.status) && day(s) < todayStr)).sort(byTime).reverse(),
    };
  }, [sessions, todayStr]);

  const activeTab = tab || (buckets.today.length ? 'today' : 'upcoming');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = buckets[activeTab] || [];
    if (!q) return list;
    return list.filter((s) =>
      s.client_name?.toLowerCase().includes(q)
      || s.service?.toLowerCase().includes(q)
      || s.appointment_ids?.some((id) => ref(id).includes(q) || String(id) === q.replace('#', '')));
  }, [buckets, activeTab, query]);

  const inSession = sessions.find((s) => s.status === 'In Progress');
  const nextUp = inSession || buckets.upcoming.find((s) => ['Pending', 'Confirmed'].includes(s.status));

  // Days that still have sessions — they can't be switched off.
  const bookedDays = useMemo(() => {
    const set = new Set();
    sessions.forEach((s) => { if (ACTIVE.includes(s.status)) set.add((s.datetime || '').slice(0, 10)); });
    return set;
  }, [sessions]);

  const next14 = useMemo(() => Array.from({ length: 14 }, (_, i) => {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + i);
    return d;
  }), [todayStr]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Actions ────────────────────────────────────────────────────────────────

  const toggleDay = async (dateStr) => {
    if (pendingDates[dateStr]) return;
    const turningOff = availabilities.includes(dateStr);
    if (turningOff && bookedDays.has(dateStr)) {
      toast.warning('You have sessions that day. Ask the front desk to reassign them before taking the day off.');
      return;
    }
    setPendingDates((p) => ({ ...p, [dateStr]: true }));
    try {
      const res = await API.post('/therapist/availability/toggle', { date: dateStr });
      toast[res.data.available ? 'success' : 'info'](res.data.message);
      await load({ silent: true });
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update that day.');
    } finally {
      setPendingDates((p) => { const n = { ...p }; delete n[dateStr]; return n; });
    }
  };

  const setWeek = async (available) => {
    setBulkBusy(true);
    try {
      const dates = next14.slice(0, 7).map(ymd);
      const res = await API.post('/therapist/availability/bulk', { dates, available });
      toast[res.data.skipped?.length ? 'warning' : 'success'](res.data.message);
      await load({ silent: true });
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update your week.');
    } finally {
      setBulkBusy(false);
    }
  };

  const runAction = async () => {
    if (!action || actionBusy) return;
    setActionBusy(true);
    const { type, item } = action;
    try {
      const res = type === 'claim'
        ? await API.post(`/therapist/appointments/${item.id}/claim`)
        : await API.post(`/therapist/appointments/${item.id}/status`, { status: type === 'start' ? 'In Progress' : 'Completed by Therapist' });
      toast[type === 'finish' ? 'sparkle' : 'success'](res.data?.message || 'Done.');
      setAction(null);
      if (type === 'claim') setTab('upcoming');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'That didn’t go through. Please try again.');
      setAction(null);
    } finally {
      setActionBusy(false);
      load({ silent: true });
    }
  };

  const copyPhone = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.info('Phone number copied.');
    } catch {
      toast.error('Could not copy — please copy it manually.');
    }
  };

  const handleSaveProfile = async (payload) => {
    const res = await updateProfile(payload);
    if (res?.ok === false) {
      toast.error(res.message || 'Please check the highlighted fields.');
      return res;
    }
    toast.success(res?.message || 'Profile updated.');
    setProfileOpen(false);
    load({ silent: true });
    return { ok: true };
  };

  const confirmLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      toast.info('Signed out.');
    } finally {
      setLoggingOut(false);
      navigate('/login');
    }
  };

  const profileUser = {
    ...(user || {}),
    phone: data?.therapist_profile?.phone ?? user?.phone ?? '',
    specialty: data?.therapist_profile?.specialty ?? user?.specialty ?? '',
    notes: data?.therapist_profile?.notes ?? user?.notes ?? '',
  };

  const greeting = now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen flex flex-col bg-[#faf8f5] text-slate-800" style={{ fontFamily: "'Inter', sans-serif" }}>
      <header className="sticky top-0 z-40 flex items-center justify-between px-4 sm:px-8 py-3 border-b border-[#062c22]/10 bg-white/90 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <div className="relative">
            <img src="/cb-logo.jpg" alt="Cozy Blissful" className="w-10 h-10 rounded-2xl object-cover border border-emerald-950/10" />
            <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${isOnDutyToday ? 'bg-emerald-500' : 'bg-slate-400'}`} title={isOnDutyToday ? 'On duty today' : 'Off duty today'} />
          </div>
          <div>
            <p className="font-black text-slate-900 text-base leading-tight">Cozy Blissful</p>
            <p className="text-[11px] text-slate-500 font-medium">Therapist workspace</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => load()}
            disabled={refreshing}
            aria-label="Refresh"
            title="Refresh"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:text-emerald-800 border border-slate-200 bg-white cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <div className="relative">
            <RoleIdentityBadge user={user} role="therapist" avatarUrl={avatarUrl} isDark={false} open={profileMenuOpen} onClick={() => setProfileMenuOpen((v) => !v)} />
            <ProfileMenu
              open={profileMenuOpen}
              onClose={() => setProfileMenuOpen(false)}
              user={user}
              role="therapist"
              avatarUrl={avatarUrl}
              isDark={false}
              ariaLabel="Therapist profile menu"
              fallbackName="Therapist"
              badgeText="Therapist"
              items={[
                { id: 'profile', label: 'My profile', icon: User, iconClass: 'text-emerald-700', onSelect: () => setProfileOpen(true) },
                { id: 'logout', label: 'Sign out', icon: LogOut, danger: true, onSelect: () => setLogoutOpen(true) },
              ]}
            />
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Hero */}
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-3xl p-6 sm:p-7 text-white grid lg:grid-cols-5 gap-5"
          style={{ background: `linear-gradient(135deg, ${B.deep} 0%, ${B.green} 60%, ${B.mid} 100%)` }}
        >
          <div className="lg:col-span-3 space-y-3">
            <p className="text-[11px] font-bold text-emerald-200/80 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" /> {now.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
            </p>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">{greeting}, {user?.name?.split(' ')[0] || 'there'}</h1>
            <div className="flex flex-wrap items-center gap-3">
              <span className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold ${isOnDutyToday ? 'bg-emerald-400/20 text-emerald-100' : 'bg-white/10 text-white/80'}`}>
                <span className={`w-2 h-2 rounded-full ${isOnDutyToday ? 'bg-emerald-400' : 'bg-slate-300'}`} />
                {isOnDutyToday ? 'You are on duty today' : 'You are off duty today'}
              </span>
              <button
                type="button"
                onClick={() => toggleDay(todayStr)}
                disabled={!!pendingDates[todayStr] || loading}
                className="px-4 py-2 min-h-[38px] rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
                style={isOnDutyToday ? { background: 'rgba(255,255,255,0.95)', color: B.deep } : { background: `linear-gradient(135deg, ${B.goldLight}, ${B.gold})`, color: B.deep }}
              >
                {pendingDates[todayStr] && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isOnDutyToday ? 'Take today off' : 'Go on duty today'}
              </button>
            </div>
          </div>

          {/* Next up */}
          <div className="lg:col-span-2 rounded-2xl bg-white/10 border border-white/15 p-4">
            <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-200/80">{inSession ? 'In session now' : 'Next up'}</p>
            {nextUp ? (
              <div className="mt-2 space-y-1.5">
                <p className="font-black text-lg leading-tight">{nextUp.client_name}</p>
                <p className="text-xs text-emerald-100/90 truncate">{nextUp.service}</p>
                <p className="text-xs text-emerald-100/80 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" /> {fmtDay(nextUp.starts_at)} · {fmtTime(nextUp.starts_at)}
                  {!inSession && <span className="text-[#e8cc8a] font-bold">({relative(toDate(nextUp.starts_at), now)})</span>}
                </p>
                <button
                  type="button"
                  onClick={() => { setTab(nextUp.datetime?.slice(0, 10) === todayStr ? 'today' : 'upcoming'); document.getElementById('sessions')?.scrollIntoView({ behavior: 'smooth' }); }}
                  className="mt-1 text-[11px] font-bold text-[#e8cc8a] hover:underline cursor-pointer"
                >
                  View session →
                </button>
              </div>
            ) : (
              <p className="mt-2 text-sm text-emerald-100/80">{loading ? 'Loading…' : 'No upcoming sessions. Check open jobs on the right.'}</p>
            )}
          </div>
        </motion.section>

        {loadError && !data && !loading && (
          <Card className="p-6 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
            <p className="text-sm font-bold text-slate-800">{loadError}</p>
            <button type="button" onClick={() => load()} className="px-4 py-2 rounded-xl text-xs font-bold text-emerald-900 bg-emerald-50 border border-emerald-200 cursor-pointer">Try again</button>
          </Card>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {[
            { icon: CalendarCheck, label: 'Today', value: stats.today_sessions ?? 0, sub: 'sessions left today' },
            { icon: ListChecks, label: 'Upcoming', value: stats.my_appointments ?? 0, sub: 'active bookings' },
            { icon: Hourglass, label: 'Waiting sign-off', value: stats.awaiting_signoff ?? 0, sub: 'finished, not closed yet' },
            { icon: Clock, label: 'Hours logged', value: `${stats.hours_worked ?? 0} h`, sub: `${stats.completed_sessions ?? 0} sessions finished` },
          ].map((m) => (
            <Card key={m.label} className="p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider">{m.label}</span>
                <m.icon className="w-4 h-4 text-emerald-800" />
              </div>
              {loading ? <div className="h-8 w-16 mt-3 rounded-lg bg-slate-100 animate-pulse" /> : <p className="text-2xl sm:text-3xl font-black text-slate-900 mt-2">{m.value}</p>}
              <p className="text-[11px] text-slate-400 mt-0.5">{m.sub}</p>
            </Card>
          ))}
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          {/* Sessions */}
          <section id="sessions" className="lg:col-span-7 space-y-4 scroll-mt-24">
            <SectionTitle
              icon={Calendar}
              title="My sessions"
              hint="Start a session when the client is with you, finish it when you’re done."
              right={(
                <div className="relative w-40 sm:w-56">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Client, service, #ID"
                    aria-label="Search sessions"
                    maxLength={60}
                    className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-white border border-slate-200 focus:outline-none focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700"
                  />
                </div>
              )}
            />

            <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Session filters">
              {TABS.map((t) => {
                const on = activeTab === t.id;
                const count = buckets[t.id]?.length ?? 0;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setTab(t.id)}
                    className={`px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer transition ${on ? 'bg-emerald-900 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}
                  >
                    {t.label}
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${on ? 'bg-white/20' : 'bg-slate-100 text-slate-500'}`}>{count}</span>
                  </button>
                );
              })}
            </div>

            {loading ? (
              <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="h-40 rounded-3xl bg-white border border-slate-100 animate-pulse" />)}</div>
            ) : visible.length === 0 ? (
              <Card className="p-10 text-center space-y-2">
                <CalendarCheck className="w-10 h-10 text-emerald-800/40 mx-auto" />
                <p className="font-bold text-slate-800 text-sm">
                  {query ? `Nothing matches “${query}”` : activeTab === 'today' ? 'No sessions today' : activeTab === 'signoff' ? 'Nothing waiting for sign-off' : activeTab === 'history' ? 'No past sessions yet' : 'No upcoming sessions'}
                </p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  {query ? 'Try a different name or booking number.' : 'Mark the days you can work, then claim open jobs — they’ll appear here.'}
                </p>
                {query && <button type="button" onClick={() => setQuery('')} className="mt-1 px-4 py-2 rounded-xl text-xs font-bold text-emerald-800 bg-emerald-50 cursor-pointer">Clear search</button>}
              </Card>
            ) : (
              <div className="space-y-3">
                {visible.map((s) => (
                  <SessionCard
                    key={s.id}
                    s={s}
                    now={now}
                    onStart={(item) => setAction({ type: 'start', item })}
                    onFinish={(item) => setAction({ type: 'finish', item })}
                    onCopy={copyPhone}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Right column */}
          <aside className="lg:col-span-5 space-y-6">
            {/* Duty calendar */}
            <section className="space-y-3">
              <SectionTitle icon={CalendarCheck} title="My working days" hint="Tap a day to switch it on or off. Jobs only show for days you’re on." />
              <Card className="p-4 sm:p-5 space-y-4">
                <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                  {next14.map((d) => {
                    const ds = ymd(d);
                    const on = availabilities.includes(ds);
                    const booked = bookedDays.has(ds);
                    const pending = !!pendingDates[ds];
                    return (
                      <button
                        key={ds}
                        type="button"
                        onClick={() => toggleDay(ds)}
                        disabled={pending || loading}
                        aria-pressed={on}
                        aria-label={`${d.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })}: ${on ? 'on duty' : 'off'}${booked ? ', has sessions' : ''}`}
                        title={booked && on ? 'You have sessions this day' : undefined}
                        className={`relative py-2 rounded-2xl flex flex-col items-center transition cursor-pointer disabled:cursor-wait ${on ? 'text-white shadow-md' : 'bg-slate-50 text-slate-500 border border-slate-200 hover:border-emerald-300'} ${ds === todayStr ? 'ring-2 ring-[#bfa15f] ring-offset-1' : ''}`}
                        style={on ? { background: `linear-gradient(135deg, ${B.deep}, ${B.mid})` } : undefined}
                      >
                        <span className="text-[9px] font-black uppercase opacity-75">{d.toLocaleDateString('en-PH', { weekday: 'short' }).slice(0, 2)}</span>
                        <span className="text-sm font-black">{pending ? <Loader2 className="w-3.5 h-3.5 animate-spin my-0.5" /> : d.getDate()}</span>
                        <span className={`w-1.5 h-1.5 rounded-full mt-0.5 ${booked ? (on ? 'bg-[#e8cc8a]' : 'bg-amber-500') : 'bg-transparent'}`} />
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="flex items-center gap-3">
                    <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded" style={{ background: B.deep }} /> Working</span>
                    <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" /> Has sessions</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setWeek(true)} disabled={bulkBusy || loading} className="px-2.5 py-1.5 rounded-lg font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer">Work next 7 days</button>
                    <button type="button" onClick={() => setWeek(false)} disabled={bulkBusy || loading} className="px-2.5 py-1.5 rounded-lg font-bold text-slate-600 bg-slate-100 border border-slate-200 hover:bg-slate-200 disabled:opacity-50 cursor-pointer">Clear</button>
                  </span>
                </div>
              </Card>
            </section>

            {/* Open jobs */}
            <section className="space-y-3">
              <SectionTitle
                icon={Briefcase}
                title="Open jobs"
                hint="Bookings with no therapist yet, on your working days."
                right={jobs.length > 0 && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">{jobs.length}</span>}
              />
              {loading ? (
                <div className="h-32 rounded-3xl bg-white border border-slate-100 animate-pulse" />
              ) : jobs.length === 0 ? (
                <Card className="p-6 text-center space-y-1">
                  <p className="text-xs font-bold text-slate-700">No open jobs right now</p>
                  <p className="text-[11px] text-slate-500">{availabilities.some((d) => d >= todayStr) ? 'New bookings on your working days will show up here.' : 'Switch on at least one working day to see jobs.'}</p>
                </Card>
              ) : (
                <div className="space-y-3">
                  {jobs.map((job) => (
                    <Card key={job.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-extrabold text-slate-900 text-sm leading-snug break-words">{job.title}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">{job.client_name} · {job.duration} min</p>
                        </div>
                        <span className="text-[11px] font-bold px-2 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">{peso(job.price)}</span>
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600">
                        <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-slate-400" /> {fmtDay(job.starts_at)} · {fmtTime(job.starts_at)}</span>
                        <span className="flex items-center gap-1 min-w-0"><MapPin className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" /> <span className="truncate">{job.location}</span></span>
                      </div>
                      {job.description && <p className="text-[11px] text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100 break-words">“{job.description}”</p>}
                      {job.conflict ? (
                        <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex items-center gap-1.5">
                          <Ban className="w-3.5 h-3.5" /> {job.conflict} — you can’t take both.
                        </p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setAction({ type: 'claim', item: job })}
                          className="w-full py-2.5 min-h-[44px] rounded-xl text-xs font-extrabold text-white flex items-center justify-center gap-1.5 cursor-pointer hover:brightness-110"
                          style={{ background: `linear-gradient(135deg, ${B.deep}, ${B.mid})` }}
                        >
                          <Briefcase className="w-3.5 h-3.5" /> Take this job
                        </button>
                      )}
                    </Card>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      </main>

      {/* Action confirmation */}
      <AnimatePresence>
        {action && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-950/60 backdrop-blur-sm"
            onMouseDown={(e) => { if (e.target === e.currentTarget && !actionBusy) setAction(null); }}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="action-title"
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 24, opacity: 0 }}
              className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl space-y-4 relative"
            >
              <button type="button" onClick={() => !actionBusy && setAction(null)} aria-label="Close" className="absolute right-4 top-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button>
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${action.type === 'start' ? 'bg-sky-100 text-sky-700' : action.type === 'finish' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                {action.type === 'start' ? <Play className="w-6 h-6" /> : action.type === 'finish' ? <Flag className="w-6 h-6" /> : <Briefcase className="w-6 h-6" />}
              </div>
              <div>
                <h3 id="action-title" className="text-lg font-black text-slate-900">
                  {action.type === 'start' ? 'Start this session?' : action.type === 'finish' ? 'Finish this session?' : 'Take this job?'}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {action.type === 'start' && 'Only start when the client is with you. The front desk will see it as in session.'}
                  {action.type === 'finish' && 'The front desk will check payment and close the booking.'}
                  {action.type === 'claim' && 'The booking will be confirmed and added to your schedule. The client is notified.'}
                </p>
              </div>
              <dl className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between gap-3"><dt className="text-slate-500">Client</dt><dd className="font-bold text-slate-800 text-right">{action.item.client_name}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-500">Treatment</dt><dd className="font-semibold text-slate-800 text-right">{action.item.service || action.item.title}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-500">When</dt><dd className="font-semibold text-slate-800 text-right">{fmtDay(action.item.starts_at)} · {fmtTime(action.item.starts_at)} ({action.item.duration} min)</dd></div>
                {action.type === 'claim' && <div className="flex justify-between gap-3"><dt className="text-slate-500">Where</dt><dd className="font-semibold text-slate-800 text-right">{action.item.location}</dd></div>}
              </dl>
              {action.type === 'finish' && action.item.payment_status !== 'paid' && (
                <p className="text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex items-start gap-1.5">
                  <Wallet className="w-3.5 h-3.5 flex-shrink-0 mt-px" /> The client still owes {peso(action.item.amount_due)}. Please walk them to the front desk to pay.
                </p>
              )}
              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button type="button" onClick={() => setAction(null)} disabled={actionBusy} className="sm:flex-1 py-3 min-h-[44px] rounded-xl text-xs font-bold text-slate-600 border border-slate-200 hover:bg-slate-50 cursor-pointer disabled:opacity-50">Not yet</button>
                <button
                  type="button"
                  onClick={runAction}
                  disabled={actionBusy}
                  className={`sm:flex-[2] py-3 min-h-[44px] rounded-xl text-xs font-extrabold text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 ${action.type === 'start' ? 'bg-sky-600 hover:bg-sky-700' : 'bg-emerald-900 hover:bg-emerald-950'}`}
                >
                  {actionBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {action.type === 'start' ? 'Yes, start session' : action.type === 'finish' ? 'Yes, finish session' : 'Yes, take this job'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        user={profileUser}
        role="therapist"
        avatarUrl={avatarUrl}
        onAvatarChange={setAvatar}
        onSave={handleSaveProfile}
        isDark={false}
      />
      <ConfirmModal
        open={logoutOpen}
        onClose={() => !loggingOut && setLogoutOpen(false)}
        onConfirm={confirmLogout}
        title="Sign out?"
        message={`${user?.name || 'Therapist'} — end your session on this device?`}
        confirmLabel="Sign out"
        tone="logout"
        busy={loggingOut}
        busyLabel="Signing out…"
      />

      <footer className="py-6 px-4 text-center border-t border-slate-200/60 text-xs text-slate-400">
        © {now.getFullYear()} Cozy Blissful Spa &amp; Salon · Therapist workspace
      </footer>
    </div>
  );
};

export default TherapistDashboard;
