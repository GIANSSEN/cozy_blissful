import React, { useEffect, useState, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useCart } from '../../context/CartContext';
import LoadingSpinner from '../../components/LoadingSpinner';
import PaymentModal from '../../components/payment/PaymentModal';
import { formatSchedule } from '../../api/paymongo';
import RoleIdentityBadge from '../../components/profile/RoleIdentityBadge';
import ProfileMenu from '../../components/profile/ProfileMenu';
import ProfileModal from '../../components/profile/ProfileModal';
import ConfirmModal from '../../components/ui/ConfirmModal';
import API from '../../api/axios';
import {
  Calendar, Clock, CheckCircle, AlertCircle,
  LogOut, Plus, ChevronRight, ChevronLeft,
  Award, Gift, Send, UserCheck, Star, X,
  Zap, MessageSquare, Scissors, XCircle, RefreshCw,
  CalendarX, CalendarCheck, Ban, Info, ShieldCheck,
  CheckCircle2, Compass, Heart, MapPin,
  Banknote, Wallet, Receipt, User, Mail, Check,
  CheckCheck, ExternalLink, Sparkles,
  Home, Building2, Search,
} from 'lucide-react';
import { resolveServiceImage, serviceTheme } from '../../lib/serviceImage';
import useImageStatus from '../../lib/useImageStatus';
import {
  LIMITS, SALON_OPEN_MIN, SALON_CLOSE_MIN,
  normalizePhPhone, formatPhPhoneInput, validateDetails, validateSchedule, mapServerErrors,
} from '../../lib/bookingValidation';

// ─── LUXURY DESIGN SYSTEM TOKENS ─────────────────────────────────────────────
const B = {
  canvas: '#faf8f5',
  cardBg: '#ffffff',
  deep: '#062c22',
  green: '#0a3d30',
  mid: '#0f5040',
  gold: '#bfa15f',
  goldLight: '#e8cc8a',
  goldDark: '#8c7033',
  ink: '#0f172a',
  inkSoft: '#64748b',
  line: '#e2e8f0',
  goldBorder: 'rgba(191,161,95,0.22)',
  glowEmerald: 'rgba(10,61,48,0.3)',
};

// Luxury Card Container
// NOTE: static by default — no hover lift/border inside cards & modals.
// Hover affordance lives ONLY on truly interactive grid controls
// (service cards, date chips, slot buttons, filter buttons).
// Pass `interactive` only when the whole card itself is clickable.
const LuxuryCard = ({ children, className = '', style = {}, interactive = false, ...props }) => (
  <div
    className={`rounded-3xl bg-white border border-[rgba(191,161,95,0.22)] shadow-[0_8px_30px_rgba(6,44,34,0.05)] transition-all duration-200 ${interactive ? 'hover:shadow-[0_12px_36px_rgba(6,44,34,0.1)] hover:border-[rgba(191,161,95,0.45)] cursor-pointer' : 'cursor-default'} ${className}`}
    style={{ ...style }}
    {...props}
  >
    {children}
  </div>
);

// Luxury Primary Action Button
const LuxuryBtn = ({ children, onClick, disabled, className = '', type = 'button', variant = 'gold' }) => {
  const isGold = variant === 'gold';
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 py-3 px-6 font-extrabold rounded-2xl text-xs sm:text-sm transition-all duration-200 hover:brightness-110 active:scale-[0.985] disabled:opacity-50 disabled:cursor-not-allowed disabled:scale-100 cursor-pointer shadow-md ${className}`}
      style={
        isGold
          ? {
              background: 'linear-gradient(135deg, #bfa15f 0%, #e8cc8a 100%)',
              color: '#041e16',
              boxShadow: '0 4px 16px rgba(191,161,95,0.35)',
            }
          : {
              background: 'linear-gradient(135deg, #062c22 0%, #0a3d30 100%)',
              color: '#ffffff',
              boxShadow: '0 4px 16px rgba(6,44,34,0.3)',
            }
      }
    >
      {children}
    </button>
  );
};

const STEP_LABELS = ['Treatments', 'Date & Time', 'Your Details', 'Confirmation'];

// Status styling
const statusStyle = (status) => {
  switch (status) {
    case 'In Progress':
      return { bg: 'rgba(2,132,199,0.08)', color: '#0284c7', border: 'rgba(2,132,199,0.25)', icon: <Star className="w-3.5 h-3.5" /> };
    case 'Confirmed':
      return { bg: 'rgba(6,44,34,0.06)', color: '#062c22', border: 'rgba(6,44,34,0.2)', icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" /> };
    case 'Completed':
      return { bg: 'rgba(16,185,129,0.08)', color: '#047857', border: 'rgba(16,185,129,0.25)', icon: <CheckCheck className="w-3.5 h-3.5 text-emerald-600" /> };
    case 'Cancelled':
      return { bg: 'rgba(239,68,68,0.06)', color: '#b91c1c', border: 'rgba(239,68,68,0.2)', icon: <AlertCircle className="w-3.5 h-3.5 text-red-500" /> };
    default:
      return { bg: 'rgba(191,161,95,0.12)', color: '#8c7033', border: 'rgba(191,161,95,0.28)', icon: <Clock className="w-3.5 h-3.5 text-amber-600" /> };
  }
};

// ─── STEP INDICATOR ─────────────────────────────────────────────────────────
// Connectors stretch to fill the header so the tracker looks balanced at any
// modal width; labels collapse to the active step on narrow screens.
const StepIndicator = ({ step, onStepClick }) => (
  <ol className="flex items-start w-full max-w-2xl mx-auto" aria-label="Booking steps">
    {STEP_LABELS.map((label, i) => {
      const isActive = i === step;
      const isDone = i < step;
      const clickable = isDone && !!onStepClick;
      return (
        <li key={label} className={`flex items-start ${i < STEP_LABELS.length - 1 ? 'flex-1' : ''}`}>
          <div className="flex flex-col items-center gap-1.5 w-16 sm:w-24 flex-shrink-0">
            <button
              type="button"
              disabled={!clickable}
              onClick={() => onStepClick?.(i)}
              title={isDone ? `Back to ${label}` : label}
              aria-current={isActive ? 'step' : undefined}
              aria-label={`Step ${i + 1}: ${label}${isDone ? ' (completed — tap to edit)' : isActive ? ' (current)' : ''}`}
              className={`relative w-9 h-9 rounded-full flex items-center justify-center text-xs font-black transition-all duration-300 disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${clickable ? 'cursor-pointer hover:scale-105' : ''}`}
              style={{
                background: isDone
                  ? 'linear-gradient(135deg,#bfa15f,#e8cc8a)'
                  : isActive
                  ? 'linear-gradient(135deg,#062c22,#0a3d30)'
                  : '#f1f5f9',
                color: isDone ? '#041e16' : isActive ? '#fff' : '#94a3b8',
                boxShadow: isActive ? '0 0 0 4px rgba(191,161,95,0.22), 0 6px 14px rgba(6,44,34,0.22)' : 'none',
              }}
            >
              {isDone ? <Check className="w-4 h-4 stroke-[3]" /> : i + 1}
            </button>
            <span
              className={`text-[10px] sm:text-[11px] leading-tight text-center font-bold ${isActive ? 'block' : 'hidden sm:block'}`}
              style={{ color: isActive ? '#062c22' : isDone ? '#8c7033' : '#94a3b8' }}
            >
              {label}
            </span>
          </div>
          {i < STEP_LABELS.length - 1 && (
            <div aria-hidden="true" className="flex-1 h-[3px] mt-[17px] -mx-3 sm:-mx-5 rounded-full bg-slate-100 overflow-hidden">
              <motion.div
                className="h-full rounded-full"
                style={{ background: 'linear-gradient(90deg,#bfa15f,#e8cc8a)', originX: 0 }}
                initial={false}
                animate={{ scaleX: i < step ? 1 : 0 }}
                transition={{ duration: 0.4, ease: 'easeOut' }}
              />
            </div>
          )}
        </li>
      );
    })}
  </ol>
);

// ─── SERVICE PHOTO (with graceful fallback) ─────────────────────────────────
const ServiceImage = ({ service, className = '', rounded = 'rounded-2xl' }) => {
  const src = resolveServiceImage(service?.image);
  // Also detects images already in the cache, which never fire onLoad.
  const { ref: imgRef, src: imgSrc, status, onLoad, onError } = useImageStatus(src);
  const theme = serviceTheme(service?.category);

  return (
    <div
      className={`relative overflow-hidden ${rounded} ${className}`}
      style={{ background: `linear-gradient(135deg, ${theme.from} 0%, ${theme.to} 100%)` }}
    >
      {status !== 'error' && (
        <img
          src={imgSrc}
          alt={service?.name ? `${service.name} treatment` : 'Treatment'}
          loading="lazy"
          decoding="async"
          ref={imgRef}
          onLoad={onLoad}
          onError={onError}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${status === 'ok' ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
      {status === 'loading' && <div className="absolute inset-0 animate-pulse bg-white/10" aria-hidden="true" />}
      {status === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center text-3xl select-none" aria-hidden="true">
          <span className="drop-shadow">{theme.emoji}</span>
        </div>
      )}
    </div>
  );
};

const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;

// ─── STEP 1: SERVICE SELECTOR (Multi-Select, photo cards) ───────────────────
const ServiceCards = ({ services, selectedIds = [], onToggle, maxSelectable = LIMITS.maxServices }) => {
  const [activeCategory, setActiveCategory] = useState('All');
  const [query, setQuery] = useState('');

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(services.map((s) => s.category).filter(Boolean)))],
    [services]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return services.filter((s) => {
      if (activeCategory !== 'All' && s.category !== activeCategory) return false;
      if (!q) return true;
      return [s.name, s.category, s.description].some((f) => String(f || '').toLowerCase().includes(q));
    });
  }, [services, activeCategory, query]);

  const selected = selectedIds.map((id) => services.find((s) => s.id === id)).filter(Boolean);
  const totalDuration = selected.reduce((sum, s) => sum + (Number(s.duration) || 0), 0);
  const totalPrice = selected.reduce((sum, s) => sum + Number(s.price || 0), 0);
  const visitTooLong = totalDuration > SALON_CLOSE_MIN - SALON_OPEN_MIN;
  const atLimit = selectedIds.length >= maxSelectable;

  if (services.length === 0) {
    return (
      <div className="py-14 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50 space-y-2" role="status">
        <Sparkles className="w-7 h-7 text-slate-300 mx-auto" />
        <p className="text-sm font-bold text-slate-600">No treatments are open for booking right now</p>
        <p className="text-xs text-slate-400">Please check back later or contact the front desk.</p>
      </div>
    );
  }

  // "All" without a search → show the menu grouped by category (easier to scan).
  const grouped = activeCategory === 'All' && !query.trim();
  const sections = grouped
    ? categories.filter((c) => c !== 'All').map((cat) => ({ cat, items: filtered.filter((s) => s.category === cat) })).filter((g) => g.items.length)
    : [{ cat: null, items: filtered }];
  const uncategorised = grouped ? filtered.filter((s) => !s.category) : [];
  if (uncategorised.length) sections.push({ cat: 'Other treatments', items: uncategorised });

  const renderRow = (s) => {
    const isSelected = selectedIds.includes(s.id);
    const disabled = !isSelected && atLimit;
    return (
      <button
        key={s.id}
        type="button"
        onClick={() => onToggle(s.id)}
        disabled={disabled}
        aria-pressed={isSelected}
        aria-label={`${s.name}, ${s.duration} minutes, ${peso(s.price)}${isSelected ? ', added to your visit' : ''}`}
        className={`group w-full text-left flex items-stretch gap-3 sm:gap-4 p-2.5 sm:p-3 rounded-2xl border transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
          isSelected
            ? 'border-[#bfa15f] bg-[#fbf8f1] ring-1 ring-[#bfa15f]/50 shadow-sm'
            : disabled
            ? 'border-slate-200/80 bg-white opacity-50 cursor-not-allowed'
            : 'border-slate-200/80 bg-white hover:border-[#bfa15f]/60 hover:shadow-md cursor-pointer'
        }`}
      >
        <ServiceImage
          service={s}
          rounded="rounded-xl"
          className="w-20 h-20 sm:w-24 sm:h-24 flex-shrink-0 text-2xl [&_img]:transition-transform [&_img]:duration-500 group-hover:[&_img]:scale-105"
        />
        <div className="min-w-0 flex-1 flex flex-col justify-center gap-1">
          <p className="font-bold text-[13.5px] sm:text-sm text-slate-800 leading-snug line-clamp-2">{s.name}</p>
          {s.description && (
            <p className="text-[11.5px] text-slate-500 leading-relaxed line-clamp-2 sm:line-clamp-1">{s.description}</p>
          )}
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-semibold text-slate-500">
            <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {s.duration} mins</span>
            <span className="text-slate-300" aria-hidden="true">•</span>
            <span className="font-black text-emerald-900 tabular-nums">{peso(s.price)}</span>
          </p>
        </div>
        <span
          aria-hidden="true"
          className={`self-center flex-shrink-0 inline-flex items-center justify-center gap-1 h-9 min-w-[76px] px-3 rounded-full text-[11px] font-bold border transition-colors ${
            isSelected
              ? 'bg-[#062c22] border-[#062c22] text-[#e8cc8a]'
              : 'bg-white border-slate-200 text-slate-700 group-hover:border-[#bfa15f] group-hover:text-[#8c7033]'
          }`}
        >
          {isSelected ? <><Check className="w-3.5 h-3.5 stroke-[3]" /> Added</> : <><Plus className="w-3.5 h-3.5" /> Add</>}
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base sm:text-lg font-black text-slate-800" style={{ fontFamily: "'Playfair Display', serif" }}>
          What would you like to book?
        </h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Tap <strong className="text-slate-700">Add</strong> on one or more treatments. They&apos;re booked together in one visit.
        </p>
      </div>

      {/* Search + category filters */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            maxLength={40}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }}
            placeholder="Search treatments…"
            aria-label="Search treatments"
            className="w-full pl-10 pr-10 h-11 rounded-2xl text-sm text-slate-800 bg-slate-50 border border-slate-200 focus:border-[#bfa15f] focus:bg-white focus:ring-2 focus:ring-[#bfa15f]/20 outline-none transition [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {categories.length > 2 && (
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 no-scrollbar snap-x" role="tablist" aria-label="Treatment categories">
            {categories.map((cat) => {
              const isActive = activeCategory === cat;
              const count = cat === 'All' ? services.length : services.filter((s) => s.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveCategory(cat)}
                  className={`snap-start min-h-[40px] pointer-coarse:min-h-11 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                    isActive
                      ? 'bg-[#062c22] text-[#e8cc8a] shadow-sm ring-1 ring-[#bfa15f]/40'
                      : 'bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-slate-200/80'
                  }`}
                >
                  {cat !== 'All' && <span aria-hidden="true">{serviceTheme(cat).emoji}</span>}
                  <span>{cat === 'All' ? 'All treatments' : cat}</span>
                  <span className={`text-[10px] font-black px-1.5 rounded-md ${isActive ? 'bg-white/15' : 'bg-slate-100 text-slate-500'}`}>{count}</span>
                </button>
              );
            })}
          </div>
        )}

        {query.trim() && (
          <p className="text-[11px] font-semibold text-slate-500" aria-live="polite">
            {filtered.length} {filtered.length === 1 ? 'treatment' : 'treatments'} found
          </p>
        )}
      </div>

      {/* Treatment list */}
      {filtered.length === 0 ? (
        <div className="text-center py-10 text-slate-400 text-xs bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-2">
          <p>No treatments match{query ? ` “${query}”` : ' this category'}.</p>
          <button
            type="button"
            onClick={() => { setQuery(''); setActiveCategory('All'); }}
            className="text-xs font-bold text-emerald-800 underline underline-offset-2 cursor-pointer"
          >
            Show all treatments
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {sections.map(({ cat, items }) => (
            <section key={cat || 'results'} aria-label={cat || 'Treatments'}>
              {cat && (
                <h4 className="flex items-center gap-2 mb-2.5 text-[11px] font-black uppercase tracking-[0.14em] text-slate-500">
                  <span aria-hidden="true">{serviceTheme(cat).emoji}</span> {cat}
                  <span className="font-bold text-slate-400 normal-case tracking-normal">· {items.length}</span>
                </h4>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
                {items.map(renderRow)}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Selection summary */}
      {selected.length > 0 && (
        <div className="rounded-2xl p-3 sm:p-3.5 bg-[#062c22] border border-[#bfa15f]/30 space-y-2.5" aria-live="polite">
          <div className="flex flex-wrap gap-1.5">
            {selected.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1.5 pl-1 pr-1 py-1 rounded-xl bg-white/10 text-white text-[11px] font-bold border border-white/10 max-w-full">
                <ServiceImage service={s} rounded="rounded-lg" className="w-6 h-6 flex-shrink-0 text-xs" />
                <span className="truncate">{s.name}</span>
                <button
                  type="button"
                  onClick={() => onToggle(s.id)}
                  aria-label={`Remove ${s.name}`}
                  className="w-5 h-5 rounded-md flex items-center justify-center text-emerald-200 hover:text-white hover:bg-white/15 cursor-pointer flex-shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs font-bold">
            <span className="flex items-center gap-1.5 text-emerald-100">
              <Clock className="w-3.5 h-3.5" /> {totalDuration} mins total
            </span>
            <span className="text-[#e8cc8a] text-sm tabular-nums">{peso(totalPrice)}</span>
          </div>
          {visitTooLong && (
            <p className="text-[11px] font-semibold text-amber-200 flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
              This visit is longer than our 12-hour day. Remove a treatment to see available times.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

// ─── STEP 2: DATE & TIME PICKER ──────────────────────────────────────────────
const DateTimePicker = ({ selectedDate, onDateSelect, selectedTime, onTimeSelect, slots, loadingSlots, slotsError = '', onRetry }) => {
  const days = useMemo(() => {
    const out = [];
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    for (let i = 1; i <= 14; i += 1) {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      out.push(d);
    }
    return out;
  }, []);

  // Local YYYY-MM-DD key (avoids toISOString UTC day-shift in PH timezone)
  const dayKey = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const formatSlotLabel = (slot) => {
    if (typeof slot !== 'string' || !slot.includes(':')) return slot;
    const [h, m] = slot.split(':');
    const hour = parseInt(h, 10);
    if (Number.isNaN(hour)) return slot;
    const h12 = hour > 12 ? hour - 12 : hour === 0 ? 12 : hour;
    return `${h12}:${m} ${hour >= 12 ? 'PM' : 'AM'}`;
  };

  const categorizeSlot = (slot) => {
    const [h] = String(slot).split(':');
    const hr = parseInt(h, 10);
    if (Number.isNaN(hr)) return 'morning';
    if (hr < 12) return 'morning';
    if (hr < 17) return 'afternoon';
    return 'evening';
  };

  const allSlots = Array.isArray(slots?.all_slots) ? slots.all_slots : [];
  const availableList = Array.isArray(slots?.available_slots) && slots.available_slots.length > 0
    ? slots.available_slots
    : allSlots.filter((s) => !(slots?.booked_slots || []).includes(s));
  // Stringify deps so memo correctly updates when slot arrays change by reference
  const availableListKey = availableList.join(',');
  const bookedListKey = (slots?.booked_slots || []).join(',');
  const availableSet = useMemo(() => new Set(availableList), [availableListKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const bookedSet = useMemo(() => new Set(slots?.booked_slots || []), [bookedListKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const morningSlots = allSlots.filter((s) => categorizeSlot(s) === 'morning');
  const afternoonSlots = allSlots.filter((s) => categorizeSlot(s) === 'afternoon');
  const eveningSlots = allSlots.filter((s) => categorizeSlot(s) === 'evening');

  const selectedDateLabel = selectedDate
    ? new Date(`${selectedDate}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
    : '';

  const renderSlotGroup = (title, icon, groupSlots, countLabel) => {
    if (!groupSlots || groupSlots.length === 0) return null;
    const openCount = groupSlots.filter((s) => availableSet.has(s)).length;
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
            {icon} {title}
            {countLabel && <span className="text-[11px] font-semibold text-slate-400">· {countLabel}</span>}
          </p>
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${openCount > 0 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-400 border-slate-200'}`}>
            {openCount > 0 ? `${openCount} open` : 'Full'}
          </span>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2" role="group" aria-label={`${title} times`}>
          {groupSlots.map((slot) => {
            const isBooked = !availableSet.has(slot) || bookedSet.has(slot);
            const isSelected = selectedTime === slot;
            return (
              <button
                key={slot}
                type="button"
                disabled={isBooked}
                aria-pressed={isSelected}
                aria-label={`${formatSlotLabel(slot)}${isBooked ? ' (fully booked)' : isSelected ? ' (selected)' : ''}`}
                onClick={() => { if (!isBooked) onTimeSelect(slot); }}
                className={`min-h-[44px] py-2 px-2 rounded-xl text-[13px] font-bold transition-all text-center flex items-center justify-center gap-1 tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                  isBooked
                    ? 'bg-slate-50 text-slate-300 line-through cursor-not-allowed border border-slate-100'
                    : isSelected
                    ? 'bg-[#062c22] text-[#e8cc8a] border border-[#062c22] shadow-md shadow-emerald-950/20 cursor-pointer'
                    : 'bg-white text-slate-700 border border-slate-200 hover:border-[#bfa15f] hover:text-emerald-950 active:scale-[0.98] cursor-pointer'
                }`}
              >
                {isSelected && <Check className="w-3.5 h-3.5 flex-shrink-0" />}
                <span className="truncate">{formatSlotLabel(slot)}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const monthLabel = (() => {
    const first = days[0];
    const last = days[days.length - 1];
    const f = first.toLocaleDateString('en-US', { month: 'long' });
    const l = last.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    return f === last.toLocaleDateString('en-US', { month: 'long' }) ? l : `${f} – ${l}`;
  })();

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-1">
        <div>
          <h3 className="text-base sm:text-lg font-black text-slate-800" style={{ fontFamily: "'Playfair Display', serif" }}>
            Select Date &amp; Time
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">Open daily 9:00 AM – 9:00 PM · times shown in PH time</p>
        </div>
        <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
          <UserCheck className="w-3.5 h-3.5 text-emerald-700 flex-shrink-0" />
          A certified specialist is matched to you after booking.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] gap-5 lg:gap-7 items-start">
        {/* ── Date column ── */}
        <section aria-labelledby="dt-date-label" className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5 sm:p-4 lg:sticky lg:top-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <p id="dt-date-label" className="text-[11px] font-black text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-5 h-5 rounded-full bg-[#062c22] text-[#e8cc8a] text-[10px] flex items-center justify-center">1</span>
              Choose a date
            </p>
            <span className="text-[10px] font-bold text-slate-400">{monthLabel}</span>
          </div>
          {/* Mobile: one swipeable row · Desktop: a two-week calendar grid */}
          <div
            className="flex lg:grid lg:grid-cols-7 gap-2 lg:gap-1.5 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0 no-scrollbar snap-x snap-mandatory"
            role="group"
            aria-label="Available dates"
          >
            {days.map((d) => {
              const key = dayKey(d);
              const isSelected = selectedDate === key;
              const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
              const dayNum = d.getDate();
              const month = d.toLocaleDateString('en-US', { month: 'short' });
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onDateSelect(key)}
                  aria-pressed={isSelected}
                  aria-label={`${weekday} ${month} ${dayNum}${isSelected ? ' (selected)' : ''}`}
                  className={`snap-start flex-shrink-0 w-[3.75rem] lg:w-auto min-h-[64px] lg:min-h-[58px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all duration-200 cursor-pointer border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                    isSelected
                      ? 'border-[#062c22] bg-[#062c22] text-white shadow-md shadow-emerald-950/20'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-[#bfa15f] hover:-translate-y-0.5 active:translate-y-0'
                  }`}
                >
                  <span className={`text-[9px] font-bold uppercase ${isSelected ? 'text-emerald-200' : 'text-slate-400'}`}>{weekday}</span>
                  <span className={`text-base font-black leading-none ${isSelected ? 'text-[#e8cc8a]' : 'text-slate-800'}`}>{dayNum}</span>
                  <span className={`text-[9px] font-semibold lg:hidden ${isSelected ? 'text-emerald-200' : 'text-slate-400'}`}>{month}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 pt-3 border-t border-slate-200/80 text-[11px]" aria-live="polite">
            {selectedDate ? (
              <p className="font-bold text-emerald-900 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 flex-shrink-0" />
                {selectedDateLabel}{selectedTime ? ` · ${formatSlotLabel(selectedTime)}` : ''}
              </p>
            ) : (
              <p className="text-slate-400 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 flex-shrink-0" /> Bookings open for the next 14 days.
              </p>
            )}
          </div>
        </section>

        {/* ── Time column ── */}
        <section aria-labelledby="dt-time-label" className="min-w-0 space-y-4">
          <p id="dt-time-label" className="text-[11px] font-black text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
            <span className={`w-5 h-5 rounded-full text-[10px] flex items-center justify-center ${selectedDate ? 'bg-[#062c22] text-[#e8cc8a]' : 'bg-slate-200 text-slate-500'}`}>2</span>
            Choose a time
          </p>

          {!selectedDate ? (
            <div className="py-12 px-6 rounded-2xl text-center border border-dashed border-slate-200 bg-white" role="status">
              <Calendar className="w-7 h-7 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-600">Pick a date first</p>
              <p className="text-xs text-slate-400 mt-1">Real-time availability will appear here.</p>
            </div>
          ) : loadingSlots ? (
            <div role="status" aria-live="polite" className="space-y-3">
              <p className="flex items-center gap-2 text-xs text-slate-500">
                <span className="w-4 h-4 border-2 border-emerald-200 border-t-emerald-700 rounded-full animate-spin" />
                Checking real-time availability…
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2" aria-hidden="true">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="h-11 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            </div>
          ) : slotsError ? (
            <div className="py-5 px-4 rounded-2xl text-center bg-red-50 border border-red-200 space-y-2" role="alert">
              <p className="text-xs font-bold text-red-800 flex items-center justify-center gap-1.5">
                <AlertCircle className="w-4 h-4 flex-shrink-0" /> Couldn&apos;t load time slots
              </p>
              <p className="text-[11px] text-red-600 leading-relaxed">{slotsError}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#062c22] hover:bg-[#0a3d30] transition cursor-pointer min-h-[40px]"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Try Again
                </button>
              )}
            </div>
          ) : allSlots.length === 0 ? (
            <div className="py-8 px-4 rounded-2xl text-center bg-slate-50 border border-dashed border-slate-200 space-y-1.5" role="status">
              <CalendarX className="w-6 h-6 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-600">No slots available for this date</p>
              <p className="text-[11px] text-slate-400">The salon may be fully booked or closed. Please select another day.</p>
            </div>
          ) : availableList.length === 0 ? (
            <div className="py-8 px-4 rounded-2xl text-center bg-amber-50/60 border border-dashed border-amber-300 space-y-1.5" role="status">
              <Clock className="w-6 h-6 text-amber-500 mx-auto" />
              <p className="text-xs font-bold text-amber-900">Fully booked for {selectedDateLabel}</p>
              <p className="text-[11px] text-amber-700">All {allSlots.length} slots are taken. Please try another day.</p>
            </div>
          ) : (
            <div className="space-y-5" aria-live="polite">
              {renderSlotGroup('Morning', <Clock className="w-3.5 h-3.5 text-amber-500" />, morningSlots, '9 AM – 12 PM')}
              {renderSlotGroup('Afternoon', <Star className="w-3.5 h-3.5 text-emerald-600" />, afternoonSlots, '12 – 5 PM')}
              {renderSlotGroup('Evening', <Heart className="w-3.5 h-3.5 text-indigo-500" />, eveningSlots, '5 – 9 PM')}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

// ─── STEP 3: CLIENT DETAILS & BILLING ──────────────────────────────────────────
const PAYMENT_OPTIONS = [
  {
    id: 'cash',
    name: 'Cash on Visit',
    tag: 'Recommended',
    description: 'Pay cash over the counter after your session is completed',
    icon: Banknote,
  },
  {
    id: 'gcash',
    name: 'GCash / Maya QR',
    tag: 'Instant e-Wallet',
    description: 'Instant scan upon arrival or directly online at checkout',
    icon: Wallet,
  },
];

// Normalize any stored payment value to a canonical channel id
const normalizeClientMethod = (raw) => {
  const m = String(raw || '').toLowerCase().trim();
  if (['cash', 'counter', 'walkin', 'walk-in', 'cod', 'pay at counter', 'cash on visit'].includes(m)) return 'cash';
  if (['gcash', 'g-cash', 'gcash / maya qr'].includes(m)) return 'gcash';
  if (['maya', 'paymaya'].includes(m)) return 'maya';
  if (['qrph', 'qr_ph', 'qr', 'qrcode'].includes(m)) return 'qrph';
  if (['online', 'card', 'paymongo'].includes(m)) return 'online';
  return 'cash';
};

// Client-facing label for a payment channel
const clientMethodLabel = (raw) => {
  switch (normalizeClientMethod(raw)) {
    case 'gcash': return 'GCash';
    case 'maya': return 'Maya';
    case 'qrph': return 'QR Ph';
    case 'online': return 'Online Payment';
    default: return 'Cash on Visit';
  }
};

// Strip the internal "[Billing & Contact Info]" block before showing notes to clients
const clientDisplayNotes = (notes) => {
  if (!notes) return '';
  const marker = '[Billing & Contact Info]';
  const idx = String(notes).indexOf(marker);
  const visible = (idx >= 0 ? String(notes).slice(0, idx) : String(notes)).trim();
  return visible.length > 280 ? `${visible.slice(0, 280)}…` : visible;
};

// Safe date parsing — never render "Invalid Date" to the UI
const safeApptDate = (dt) => {
  if (!dt) return null;
  const d = new Date(dt);
  return Number.isNaN(d.getTime()) ? null : d;
};
const fmtApptDate = (dt, opts) => {
  const d = safeApptDate(dt);
  if (!d) return 'Date to be confirmed';
  return d.toLocaleDateString('en-US', opts || { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
};
const fmtApptTime = (dt) => {
  const d = safeApptDate(dt);
  if (!d) return 'Time to be confirmed';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
};
const fmtApptDateTime = (dt) => {
  const d = safeApptDate(dt);
  if (!d) return 'Schedule to be confirmed';
  return d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
};

const ReviewStep = ({
  services,
  date,
  time,
  notes,
  onNotesChange,
  clientName,
  onClientNameChange,
  clientEmail,
  clientPhone,
  onClientPhoneChange,
  clientAddress,
  onClientAddressChange,
  serviceType = 'walk_in',
  onServiceTypeChange,
  paymentMethod,
  onPaymentMethodChange,
  errors = {},
  onBlurField = () => {},
}) => {
  const fieldCls = (key, base) => `${base} ${errors[key]
    ? 'border-red-400 bg-red-50/40 focus:border-red-500 focus:ring-2 focus:ring-red-200'
    : 'border-slate-200 bg-slate-50 focus:border-[#bfa15f] focus:ring-2 focus:ring-[#bfa15f]/20'} focus:bg-white focus:outline-none transition shadow-xs`;
  const fieldError = (id) => (errors[id] ? (
    <p id={`bk-${id}-err`} className="mt-1 text-[11px] font-semibold text-red-600 flex items-start gap-1" role="alert">
      <AlertCircle className="w-3 h-3 flex-shrink-0 mt-0.5" /> {errors[id]}
    </p>
  ) : null);
  const [h, m] = (time || '12:00').split(':');
  const hour = parseInt(h, 10);
  const timeLabel = `${hour > 12 ? hour - 12 : hour === 0 ? 12 : hour}:${m} ${hour >= 12 ? 'PM' : 'AM'}`;
  const dateLabel = date
    ? new Date(date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    : 'Date not selected';

  const totalDuration = services.reduce((sum, s) => sum + (s.duration || 0), 0);
  const totalPrice = services.reduce((sum, s) => sum + Number(s.price || 0), 0);
  const formattedTotalPrice = `₱${totalPrice.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`;
  const primaryCategory = services[0]?.category || 'Treatment';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h3 className="text-base sm:text-lg font-black text-slate-800 flex items-center gap-2" style={{ fontFamily: "'Playfair Display', serif" }}>
            <Receipt className="w-5 h-5 text-emerald-800" />
            Review Your Visit
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            One visit · {services.length} treatment{services.length > 1 ? 's' : ''} · One schedule · One payment — check details, then confirm
          </p>
        </div>
        <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/80 flex items-center gap-1 shadow-xs self-start sm:self-auto">
          <ShieldCheck className="w-3 h-3 text-emerald-600" /> Verified Salon Checkout
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Client, Address, Payment & Notes (7 cols) */}
        <div className="lg:col-span-7 space-y-4">

          {/* ── SERVICE DELIVERY MODE SELECTOR (Walk-In vs Home Service) ── */}
          <div className="rounded-2xl p-4 sm:p-5 space-y-3 bg-white border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-xl bg-emerald-900/10 text-emerald-800 flex items-center justify-center">
                  {serviceType === 'home_service' ? <Home className="w-3.5 h-3.5 text-teal-700" /> : <Building2 className="w-3.5 h-3.5 text-emerald-800" />}
                </div>
                <div>
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">Service Delivery Mode</h4>
                  <p className="text-[10px] text-slate-400">Choose where you wish to receive your treatment</p>
                </div>
              </div>
              <span className={`text-[9px] font-black uppercase px-2.5 py-0.5 rounded-full border ${serviceType === 'home_service' ? 'bg-teal-50 text-teal-800 border-teal-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200'}`}>
                {serviceType === 'home_service' ? '🏠 Home Service' : '🏢 Walk-in / In-Spa'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onServiceTypeChange('walk_in')}
                aria-pressed={serviceType === 'walk_in'}
                className={`p-3.5 rounded-xl text-left transition-all relative border cursor-pointer flex flex-col justify-between ${
                  serviceType === 'walk_in'
                    ? 'border-[#bfa15f] bg-amber-50/30 shadow-xs ring-1 ring-[#bfa15f]'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${serviceType === 'walk_in' ? 'bg-[#062c22] text-[#e8cc8a]' : 'bg-slate-100 text-slate-600'}`}>
                      <Building2 className="w-4 h-4" />
                    </div>
                    {serviceType === 'walk_in' && (
                      <span className="w-4 h-4 rounded-full bg-emerald-700 text-white flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-black text-slate-900">Walk-in (Visit Salon)</p>
                  <p className="text-[10px] text-slate-500 mt-1 leading-snug">
                    Experience private therapy suites at our sanctuary with calming aromatherapy and herbal tea.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onServiceTypeChange('home_service')}
                aria-pressed={serviceType === 'home_service'}
                className={`p-3.5 rounded-xl text-left transition-all relative border cursor-pointer flex flex-col justify-between ${
                  serviceType === 'home_service'
                    ? 'border-[#bfa15f] bg-amber-50/30 shadow-xs ring-1 ring-[#bfa15f]'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${serviceType === 'home_service' ? 'bg-[#062c22] text-[#e8cc8a]' : 'bg-slate-100 text-slate-600'}`}>
                      <Home className="w-4 h-4" />
                    </div>
                    {serviceType === 'home_service' && (
                      <span className="w-4 h-4 rounded-full bg-emerald-700 text-white flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-black text-slate-900">Home Service</p>
                  <p className="text-[10px] text-slate-500 mt-1 leading-snug">
                    Licensed specialist travels to your home/residence with clean sanitized linens, oils, and equipment.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Client Information */}
          <div className="rounded-2xl p-4 sm:p-5 space-y-3.5 bg-white border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-xl bg-emerald-900/10 text-emerald-800 flex items-center justify-center">
                  <User className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">Client Contact Info</h4>
                  <p className="text-[10px] text-slate-400">For SMS reminders & appointment confirmation</p>
                </div>
              </div>
              <span className="text-[9px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                Required
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="bk-name" className="block text-[11px] font-bold text-slate-600 mb-1">
                  Full Name <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="bk-name"
                    type="text"
                    autoComplete="name"
                    maxLength={LIMITS.name}
                    value={clientName}
                    onChange={(e) => onClientNameChange(e.target.value)}
                    onBlur={() => onBlurField('name')}
                    aria-invalid={!!errors.name}
                    aria-describedby={errors.name ? 'bk-name-err' : undefined}
                    placeholder="e.g. Maria Santos"
                    className={fieldCls('name', 'w-full pl-8 pr-3 h-11 rounded-xl text-sm sm:text-xs text-slate-800 border')}
                  />
                </div>
                {fieldError('name')}
              </div>

              <div>
                <label htmlFor="bk-phone" className="block text-[11px] font-bold text-slate-600 mb-1">
                  Mobile Number <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1 text-[11px] font-bold text-slate-500 pointer-events-none">
                    <span aria-hidden="true">🇵🇭</span>
                  </div>
                  <input
                    id="bk-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={clientPhone}
                    onChange={(e) => onClientPhoneChange(formatPhPhoneInput(e.target.value))}
                    onBlur={() => onBlurField('phone')}
                    aria-invalid={!!errors.phone}
                    aria-describedby={errors.phone ? 'bk-phone-err' : undefined}
                    placeholder="0917 123 4567"
                    className={fieldCls('phone', 'w-full pl-9 pr-9 h-11 rounded-xl text-sm sm:text-xs text-slate-800 border font-medium tabular-nums')}
                  />
                  {normalizePhPhone(clientPhone) && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 absolute right-3 top-1/2 -translate-y-1/2" aria-label="Valid number" />
                  )}
                </div>
                {fieldError('phone')}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={clientEmail}
                  readOnly
                  disabled
                  className="w-full pl-8 pr-3 h-11 rounded-xl text-sm sm:text-xs text-slate-500 bg-slate-100 border border-slate-200/80 cursor-not-allowed truncate"
                />
              </div>
            </div>
          </div>

          {/* Location & Address Section — Dynamic based on Walk-In vs Home Service */}
          <div className={`rounded-2xl p-4 sm:p-5 space-y-3 bg-white border shadow-xs transition-all ${serviceType === 'home_service' ? 'border-teal-300 ring-1 ring-teal-200/50' : 'border-slate-200/80'}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className={`w-7 h-7 rounded-xl flex items-center justify-center ${serviceType === 'home_service' ? 'bg-teal-100 text-teal-800' : 'bg-emerald-900/10 text-emerald-800'}`}>
                  <MapPin className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                    {serviceType === 'home_service' ? 'Home Service Destination Address' : 'Address & Location Details'}
                  </h4>
                  <p className="text-[10px] text-slate-400">
                    {serviceType === 'home_service' ? 'Where our therapist will travel for your appointment' : 'Used for client records & billing'}
                  </p>
                </div>
              </div>
              <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${serviceType === 'home_service' ? 'text-teal-800 bg-teal-50 border-teal-200 font-black' : 'text-slate-500 bg-slate-100 border-slate-200'}`}>
                {serviceType === 'home_service' ? 'Required for Home Service *' : 'Optional for Walk-in'}
              </span>
            </div>

            {serviceType === 'walk_in' && (
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/70 flex items-start gap-2.5 text-[11px] text-emerald-900">
                <Building2 className="w-4 h-4 text-emerald-800 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Sanctuary Location: Cozy Blissful Spa &amp; Salon</p>
                  <p className="text-[10px] text-emerald-700 mt-0.5">2nd Flr, Sanctuary Building, Metro Manila. Please arrive 10 minutes before your slot.</p>
                </div>
              </div>
            )}

            <div>
              <label htmlFor="bk-address" className="block text-[11px] font-bold text-slate-600 mb-1">
                {serviceType === 'home_service' ? (
                  <>Complete Home / Residence Address <span className="text-red-500">*</span></>
                ) : (
                  'Complete Street / Barangay / City Address (Optional)'
                )}
              </label>
              <textarea
                id="bk-address"
                autoComplete="street-address"
                maxLength={LIMITS.address}
                value={clientAddress}
                onChange={(e) => onClientAddressChange(e.target.value)}
                onBlur={() => onBlurField('address')}
                aria-invalid={!!errors.address}
                aria-describedby={errors.address ? 'bk-address-err' : undefined}
                placeholder={serviceType === 'home_service' ? 'e.g. Unit 402, Tower 1, Greenwoods Village, Brgy. San Antonio, Pasig City' : 'e.g. Unit 402, Greenwoods Exec. Homes, Brgy. San Antonio, Pasig City'}
                rows={2}
                className={fieldCls('address', 'w-full px-3 py-2.5 rounded-xl text-sm sm:text-xs text-slate-800 border leading-relaxed resize-none')}
              />
              {fieldError('address')}
              {serviceType === 'home_service' && (
                <p className="text-[10px] text-teal-800 mt-1 flex items-center gap-1 font-semibold">
                  <CheckCircle2 className="w-3 h-3 text-teal-600" /> Specialist arrives 15 mins early with sanitised massage linens, oils &amp; equipment.
                </p>
              )}
            </div>
          </div>

          {/* Payment Method Selector */}
          <div className="rounded-2xl p-4 sm:p-5 space-y-3 bg-white border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-xl bg-emerald-900/10 text-emerald-800 flex items-center justify-center">
                  <Wallet className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider">Payment Method</h4>
                  <p className="text-[10px] text-slate-400">Choose how you prefer to settle your session</p>
                </div>
              </div>
              <span className="text-[9px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                Safe & Flexible
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              {PAYMENT_OPTIONS.map((opt) => {
                const isSelected = paymentMethod === opt.id;
                const IconComponent = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onPaymentMethodChange(opt.id)}
                    aria-pressed={isSelected}
                    className={`p-3 rounded-xl text-left transition-all relative border cursor-pointer flex flex-col justify-between ${
                      isSelected
                        ? 'border-[#bfa15f] bg-amber-50/25 shadow-xs ring-1 ring-[#bfa15f]'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <div className={`w-6 h-6 rounded-lg flex items-center justify-center ${isSelected ? 'bg-[#062c22] text-[#e8cc8a]' : 'bg-slate-100 text-slate-600'}`}>
                          <IconComponent className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded ${isSelected ? 'bg-[#062c22] text-[#e8cc8a]' : 'bg-slate-100 text-slate-500'}`}>
                            {opt.tag}
                          </span>
                          {isSelected && (
                            <span className="w-4 h-4 rounded-full bg-emerald-700 text-white flex items-center justify-center">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </span>
                          )}
                        </div>
                      </div>
                      <p className={`text-xs font-black ${isSelected ? 'text-slate-900' : 'text-slate-800'}`}>
                        {opt.name}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                        {opt.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Treatment Preferences */}
          <div className="rounded-2xl p-4 sm:p-5 space-y-2 bg-white border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="bk-notes" className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Special Requests <span className="normal-case font-semibold text-slate-400">(optional)</span>
              </label>
              <span className={`text-[10px] font-bold tabular-nums ${notes.length > LIMITS.notes * 0.9 ? 'text-amber-700' : 'text-slate-400'}`}>
                {notes.length}/{LIMITS.notes}
              </span>
            </div>
            <textarea
              id="bk-notes"
              maxLength={LIMITS.notes}
              value={notes}
              onChange={(e) => onNotesChange(e.target.value)}
              onBlur={() => onBlurField('notes')}
              aria-invalid={!!errors.notes}
              aria-describedby={errors.notes ? 'bk-notes-err' : undefined}
              placeholder="e.g. Desired pressure (light/medium/firm), focus on neck/shoulders, preferred scent (lavender/eucalyptus)..."
              rows={3}
              className={fieldCls('notes', 'w-full px-3.5 py-2.5 rounded-xl text-sm sm:text-xs text-slate-700 border resize-none leading-relaxed')}
            />
            {fieldError('notes')}
          </div>
        </div>

        {/* Right Column: Order Summary (5 cols, sticky) */}
        <div className="lg:col-span-5 space-y-4 lg:sticky lg:top-0">
          <div
            className="rounded-3xl p-5 space-y-4 text-white shadow-xl"
            style={{
              background: 'linear-gradient(135deg, #062c22 0%, #0a3d30 100%)',
              border: '1px solid rgba(191,161,95,0.3)',
            }}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-1.5 text-[10px] uppercase font-bold tracking-widest text-[#e8cc8a]">
                <Receipt className="w-3.5 h-3.5" /> Order Summary
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-emerald-200 border border-white/15">
                {primaryCategory}
              </span>
            </div>

            <div>
              {services.map((svc) => (
                <div key={svc.id} className="mb-3 pb-3 last:mb-0 last:pb-0 border-b border-white/10 flex items-center gap-3">
                  <ServiceImage service={svc} rounded="rounded-xl" className="w-12 h-12 sm:w-14 sm:h-14 flex-shrink-0 ring-1 ring-white/15 text-xl" />
                  <div className="min-w-0 flex-1">
                    <p className="text-white font-black text-base leading-snug truncate" style={{ fontFamily: "'Playfair Display', serif" }}>
                      {svc.name}
                    </p>
                    <p className="text-emerald-200/80 text-xs mt-0.5 flex items-center gap-1.5">
                      <Clock className="w-3 h-3" /> {svc.duration} mins
                    </p>
                  </div>
                  <span className="text-[#e8cc8a] text-xs font-bold tabular-nums whitespace-nowrap">{peso(svc.price)}</span>
                </div>
              ))}
            </div>

            {/* Schedule Info Box — label left, value right-aligned tabular */}
            <div className="bg-black/25 rounded-2xl p-3 space-y-2 border border-white/10">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 min-w-0">
                  <Calendar className="w-3.5 h-3.5 text-[#e8cc8a] flex-shrink-0" />
                  <span className="text-white/60 text-[10px] font-bold uppercase tracking-wider">Date</span>
                </span>
                <span className="text-white font-medium text-[11px] text-right tabular-nums truncate max-w-[60%]">{dateLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-[#e8cc8a] flex-shrink-0" />
                  <span className="text-white/60 text-[10px] font-bold uppercase tracking-wider">Time</span>
                </span>
                <span className="text-white font-semibold text-[11px] text-right tabular-nums whitespace-nowrap">{timeLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2">
                  <UserCheck className="w-3.5 h-3.5 text-[#e8cc8a] flex-shrink-0" />
                  <span className="text-white/60 text-[10px] font-bold uppercase tracking-wider">Specialist</span>
                </span>
                <span className="text-emerald-100 text-[11px] text-right">
                  <strong className="text-amber-200">Concierge Matching</strong>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2">
                  <Zap className="w-3.5 h-3.5 text-[#e8cc8a] flex-shrink-0" />
                  <span className="text-white/60 text-[10px] font-bold uppercase tracking-wider">Duration</span>
                </span>
                <span className="text-emerald-100 text-[11px] font-medium text-right tabular-nums whitespace-nowrap">{totalDuration} mins</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2">
                  {serviceType === 'home_service' ? <Home className="w-3.5 h-3.5 text-[#e8cc8a] flex-shrink-0" /> : <Building2 className="w-3.5 h-3.5 text-[#e8cc8a] flex-shrink-0" />}
                  <span className="text-white/60 text-[10px] font-bold uppercase tracking-wider">Service Mode</span>
                </span>
                <span className="text-[#e8cc8a] text-[11px] font-bold text-right">
                  {serviceType === 'home_service' ? 'Home Service' : 'Walk-in (Visit Salon)'}
                </span>
              </div>
            </div>

            {/* Itemized Price Breakdown — values right-aligned tabular */}
            <div className="space-y-2 pt-1 text-xs border-t border-white/10">
              <div className="flex items-center justify-between gap-3 text-emerald-100/80">
                <span>Treatment Subtotal ({services.length} items)</span>
                <span className="font-semibold text-white tabular-nums whitespace-nowrap text-right">{formattedTotalPrice}</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-emerald-100/80">
                <span>Salon Reservation Fee</span>
                <span className="font-bold text-[#e8cc8a] tabular-nums whitespace-nowrap text-right">₱0.00 (Complimentary)</span>
              </div>
              <div className="flex items-center justify-between gap-3 text-emerald-100/80">
                <span>Value Added Tax (VAT)</span>
                <span className="text-emerald-200 text-[10px] text-right">Included</span>
              </div>

              <div className="pt-2.5 border-t border-white/15 flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-xs uppercase tracking-wider font-bold text-emerald-200">Total Due</span>
                  <p className="text-[10px] text-emerald-300/70 font-medium">{paymentMethod === 'cash' ? 'To settle in cash upon visit' : 'To settle online or upon visit'}</p>
                </div>
                <div className="text-right flex-shrink-0">
                  <span className="text-2xl font-black text-[#e8cc8a] tracking-tight tabular-nums whitespace-nowrap">{formattedTotalPrice}</span>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px]">
              <span className="text-emerald-200/70 font-medium">Payment Mode:</span>
              <span className="bg-white/15 text-[#e8cc8a] font-bold px-2.5 py-0.5 rounded-full border border-white/20 text-[10px]">
                {PAYMENT_OPTIONS.find((p) => p.id === paymentMethod)?.name || 'Cash on Visit'}
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2.5 p-3.5 rounded-2xl text-xs text-slate-600 bg-amber-50/50 border border-amber-200/60 shadow-xs">
            <ShieldCheck className="w-4 h-4 text-emerald-800 flex-shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold text-slate-800 text-[11px]">Peace of Mind Guarantee</p>
                <p className="text-[10px] text-slate-500 leading-relaxed">
                  {paymentMethod === 'cash'
                    ? 'Pay in cash at the salon reception after your session — no online payment needed. Free schedule changes up to 2 hours before your appointment.'
                    : 'Pay online via GCash / Maya QR now, or at the salon reception on arrival. Free schedule changes up to 2 hours before your appointment.'}
                </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── STEP 4: CONFIRMATION ────────────────────────────────────────────────────
// Branches on the client's chosen payment channel:
//  • Cash on Visit  → primary CTA is "done / pay at counter", NO online push.
//  • Online channel → primary CTA is "pay online now", counter as fallback.
const ConfirmationStep = ({ booking, onDone, onPayOnline }) => {
  // Handle both single service (backward compat) and multiple services
  const services = booking?.services || (booking?.service ? [{ name: booking.service, duration: booking.service_duration, price: booking.service_price }] : []);
  const totalPrice = services.reduce((sum, s) => sum + Number(s.price || 0), 0);
  const formattedTotalPrice = totalPrice > 0 ? `₱${totalPrice.toLocaleString('en-PH', { minimumFractionDigits: 2 })}` : null;
  const method = normalizeClientMethod(booking?.payment_method);
  const methodName = clientMethodLabel(booking?.payment_method);
  const isCash = method === 'cash';

  return (
    <div className="text-center space-y-4 sm:space-y-5 py-3 sm:py-4 px-1">
      <motion.div
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 200, damping: 15 }}
        className="w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center mx-auto shadow-lg"
        style={{ background: 'linear-gradient(135deg,#062c22,#0a3d30)' }}
      >
        <CheckCircle2 className="w-7 h-7 sm:w-8 sm:h-8 text-[#e8cc8a]" />
      </motion.div>
      <div>
        <h3 className="text-lg sm:text-xl font-black text-slate-800" style={{ fontFamily: "'Playfair Display', serif" }}>
          Visit Request Received!
        </h3>
        <p className="text-xs text-slate-500 mt-1.5 max-w-sm mx-auto leading-relaxed px-2">
          {isCash ? (
            <>Your visit with {services.length} treatment{services.length > 1 ? 's' : ''} is registered under one booking reference. <strong className="text-emerald-900">No online payment needed</strong> — pay {formattedTotalPrice || 'in cash'} at the counter after your session.</>
          ) : (
            <>Your visit with {services.length} treatment{services.length > 1 ? 's' : ''} is booked. Pay {formattedTotalPrice || 'your total'} now with <strong className="text-emerald-900">{methodName}</strong> in about a minute — or pay at the counter on your visit. Your slot is kept either way.</>
          )}
        </p>
      </div>

      <div
        className="rounded-2xl p-4 sm:p-5 text-left space-y-2.5 w-full max-w-sm mx-auto shadow-xs bg-white border border-slate-200/80"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Booking Reference</p>
          <p className="text-sm font-black text-emerald-900 font-mono">#{String(booking?.id || 1).padStart(5, '0')}</p>
        </div>

        <div className="min-w-0">
          {services.map((svc, idx) => (
            <div key={svc.id || idx} className="mb-2 pb-2 border-b border-slate-100 last:border-0 last:pb-0 flex items-center gap-3">
              <ServiceImage service={svc} rounded="rounded-xl" className="w-11 h-11 flex-shrink-0 text-lg" />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-black text-slate-800 break-words min-w-0 flex-1">{svc.name}</p>
                  <span className="text-xs font-black text-emerald-900 whitespace-nowrap tabular-nums flex-shrink-0 text-right">{peso(svc.price)}</span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 tabular-nums">
                  <Clock className="w-3 h-3 flex-shrink-0" /> {svc.duration || booking?.service_duration} mins
                </p>
              </div>
            </div>
          ))}
          <p className="text-xs text-slate-500 mt-0.5 break-words tabular-nums">{formatSchedule(booking?.datetime) || booking?.datetime}</p>
        </div>

        {formattedTotalPrice && (
          <div className="flex items-center justify-between gap-2 text-xs pt-1">
            <span className="text-slate-500 font-semibold">Visit total:</span>
            <span className="font-black text-emerald-900 text-sm whitespace-nowrap">{formattedTotalPrice}</span>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-500 font-semibold flex-shrink-0">Service Delivery:</span>
          <span className="font-bold text-emerald-950 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-200 text-right flex items-center gap-1">
            {booking?.service_type === 'home_service' ? (
              <><Home className="w-3.5 h-3.5 text-teal-700" /> Home Service</>
            ) : (
              <><Building2 className="w-3.5 h-3.5 text-emerald-800" /> Walk-in (Visit Salon)</>
            )}
          </span>
        </div>

        {booking?.service_type === 'home_service' && booking?.client_address && (
          <div className="pt-2 border-t border-slate-100 flex items-start gap-1.5 text-[10px] text-teal-900 bg-teal-50/60 p-2 rounded-xl border border-teal-100">
            <MapPin className="w-3.5 h-3.5 text-teal-700 flex-shrink-0 mt-0.5" />
            <span className="leading-snug">Home Destination: <strong className="font-bold text-slate-800">{booking.client_address}</strong></span>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-500 font-semibold flex-shrink-0">Payment Mode:</span>
          <span className="font-bold text-emerald-900 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 text-right">
            {methodName}
          </span>
        </div>

        {isCash && (
          <div className="pt-2 border-t border-slate-100 flex items-start gap-1.5 text-[10px] font-semibold text-slate-600 leading-relaxed">
            <Banknote className="w-3.5 h-3.5 text-emerald-700 flex-shrink-0 mt-px" />
            <span>Cash on Visit — settle {formattedTotalPrice || 'your balance'} after your session. Please be ready 10 minutes early.</span>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex items-center gap-1.5 text-[10px] font-bold text-emerald-800">
          <UserCheck className="w-3.5 h-3.5 text-emerald-700 flex-shrink-0" />
          <span>{booking?.service_type === 'home_service' ? 'We’ll confirm your therapist before the visit' : 'Your therapist is assigned when we confirm the booking'}</span>
        </div>
      </div>

      <p className="text-xs text-slate-400 px-2">📧 A confirmation email has been dispatched to your account.</p>

      {/* Action Buttons — ordered by the client's chosen channel */}
      {isCash ? (
        <div className="space-y-2.5 w-full max-w-sm mx-auto pt-1">
          <motion.button
            type="button"
            onClick={onDone}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 sm:px-6 text-white font-extrabold rounded-2xl text-xs sm:text-sm cursor-pointer transition-all duration-200 shadow-md hover:brightness-110 min-h-[48px]"
            style={{
              background: 'linear-gradient(135deg, #062c22 0%, #0a3d30 100%)',
              boxShadow: '0 4px 16px rgba(6,44,34,0.35)',
            }}
          >
            <CheckCircle2 className="w-4 h-4 text-[#e8cc8a] flex-shrink-0" />
            <span className="text-center leading-snug">Done — I&apos;ll Pay {formattedTotalPrice || ''} at the Counter</span>
          </motion.button>

          <button
            type="button"
            onClick={() => onPayOnline?.(booking)}
            className="w-full text-[11px] font-semibold text-slate-400 hover:text-emerald-800 transition cursor-pointer py-2 min-h-[40px]"
          >
            Prefer to pay online instead? <span className="underline underline-offset-2">Pay with GCash / Maya</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2.5 w-full max-w-sm mx-auto pt-1">
          <motion.button
            type="button"
            onClick={() => onPayOnline?.(booking)}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 sm:px-6 text-[#041e16] font-extrabold rounded-2xl text-xs sm:text-sm cursor-pointer transition-all duration-200 shadow-md hover:brightness-110 min-h-[48px]"
            style={{
              background: 'linear-gradient(135deg, #bfa15f 0%, #e8cc8a 100%)',
              boxShadow: '0 4px 16px rgba(191,161,95,0.35)',
            }}
          >
            <Wallet className="w-4 h-4 text-[#041e16] flex-shrink-0" />
            <span className="text-center leading-snug">Pay {formattedTotalPrice || ''} now</span>
            <ChevronRight className="w-4 h-4 text-[#041e16]/80 flex-shrink-0" />
          </motion.button>

          <motion.button
            type="button"
            onClick={onDone}
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 sm:px-6 text-slate-700 font-bold rounded-2xl text-xs transition-all duration-200 cursor-pointer border border-slate-200 bg-white hover:bg-slate-50 min-h-[48px]"
          >
            <span className="text-center leading-snug">Pay later at the counter</span>
          </motion.button>
        </div>
      )}
    </div>
  );
};

// ─── CANCEL MODAL ────────────────────────────────────────────────────────────
const CancelModal = ({ booking, onClose, onSuccess }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Lock scroll while open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Escape to close
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !loading) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loading, onClose]);

  const handleCancel = async () => {
    setLoading(true);
    setError('');
    try {
      await API.post(`/booking/${booking.id}/cancel`);
      onSuccess('Appointment cancelled successfully.');
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Cancellation failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Use the safe parser so malformed datetimes never throw
  const fmtDate = (dt) => fmtApptDate(dt, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const fmtTime = (dt) => fmtApptTime(dt);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto no-scrollbar"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}
      onClick={(e) => e.target === e.currentTarget && !loading && onClose()}
    >
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 16 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.94, opacity: 0, y: 16 }}
        transition={{ type: 'spring', stiffness: 300, damping: 25 }}
        className="w-full max-w-md max-h-[90vh] flex flex-col rounded-[2rem] overflow-hidden shadow-2xl bg-white border border-slate-200"
      >
        <div className="px-6 py-5 flex-shrink-0 bg-gradient-to-r from-red-900 to-red-800 text-white">
          <div className="flex items-center justify-between mb-2">
            <div className="w-10 h-10 rounded-2xl flex items-center justify-center bg-white/15">
              <CalendarX className="w-5 h-5 text-red-200" />
            </div>
            <button type="button" onClick={onClose} className="w-8 h-8 rounded-xl flex items-center justify-center text-red-200 hover:text-white bg-white/10 transition cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <h2 id="cancel-modal-title" className="text-white font-black text-lg" style={{ fontFamily: "'Playfair Display', serif" }}>Cancel Appointment</h2>
          <p className="text-red-200/80 text-xs mt-0.5">This action will release your scheduled treatment slot</p>
        </div>

        <div className="p-6 space-y-4 flex-1 overflow-y-auto no-scrollbar">
          <div className="rounded-2xl p-4 space-y-2 bg-red-50/60 border border-red-200/60">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Session Details</p>
            <div className="flex items-start justify-between gap-3">
              <p className="font-black text-slate-800 text-sm min-w-0 flex-1">{booking.service}</p>
              <span className="font-mono text-[10px] font-bold text-slate-500 bg-white px-2 py-0.5 rounded-md border border-red-100 flex-shrink-0 tabular-nums">#{String(booking.id).padStart(5,'0')}</span>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
              <span className="flex items-center gap-2 min-w-0">
                <Calendar className="w-3.5 h-3.5 text-red-600 flex-shrink-0" />
                <span className="truncate">{fmtDate(booking.datetime)}</span>
              </span>
              <span className="flex items-center gap-2 flex-shrink-0 tabular-nums text-right">
                <Clock className="w-3.5 h-3.5 text-red-600 flex-shrink-0" />
                <span className="whitespace-nowrap">{fmtTime(booking.datetime)}</span>
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/70">
            <Info className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-slate-600 leading-relaxed">
              <span className="font-bold text-amber-800">Notice:</span> You can also reschedule for another date instead of cancelling your reservation.
            </p>
          </div>

          {error && (
            <div className="flex items-center gap-2 p-3 rounded-xl text-xs text-red-700 bg-red-50 border border-red-200">
              <AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex gap-3 flex-shrink-0">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-2xl text-xs font-bold text-slate-600 transition hover:bg-slate-200 cursor-pointer border border-slate-200 bg-white">
            Keep Booking
          </button>
          <button
            type="button"
            onClick={handleCancel}
            disabled={loading}
            className="flex-1 py-2.5 rounded-2xl text-xs font-black text-white bg-red-700 hover:bg-red-800 transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer shadow-md"
          >
            {loading ? <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Ban className="w-3.5 h-3.5" />}
            Confirm Cancellation
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};

// ─── RESCHEDULE MODAL ────────────────────────────────────────────────────────
const RescheduleModal = ({ booking, onClose, onSuccess }) => {
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  const [slots, setSlots] = useState({ available_slots: [], booked_slots: [], all_slots: [] });
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const todayStr = new Date().toISOString().split('T')[0];

  useEffect(() => {
    if (!selectedDate || !booking.service_id) return;
    setLoadingSlots(true);
    setSelectedTime('');
    API.get('/booking/available-slots', { params: { date: selectedDate, service_id: booking.service_id } })
      .then((r) => setSlots(r.data))
      .catch(() => setSlots({ available_slots: [], booked_slots: [], all_slots: [] }))
      .finally(() => setLoadingSlots(false));
  }, [selectedDate, booking.service_id]);

  // Escape to close (unless submitting)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !submitting) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [submitting, onClose]);

  const handleReschedule = async () => {
    if (!selectedDate || !selectedTime) { setError('Please select a new date and time.'); return; }
    // Client-side past guard (server re-validates): block past datetimes
    const picked = new Date(`${selectedDate}T${selectedTime}:00`);
    if (Number.isNaN(picked.getTime())) { setError('Invalid date or time selected.'); return; }
    if (picked <= new Date()) { setError('The new schedule must be in the future. Please pick another slot.'); return; }
    // Must differ from the current booking schedule
    const current = safeApptDate(booking.datetime);
    if (current && Math.abs(picked.getTime() - current.getTime()) < 60 * 1000) { setError('This is already your current schedule. Please pick a different slot.'); return; }
    setSubmitting(true);
    setError('');
    try {
      await API.post(`/booking/${booking.id}/reschedule`, {
        datetime: `${selectedDate}T${selectedTime}:00`,
      });
      onSuccess('Appointment rescheduled! Fresh reminder emails will be dispatched.');
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'Rescheduling failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const formatSlot = (slot) => {
    const [h, m] = slot.split(':');
    const hr = parseInt(h, 10);
    return `${hr > 12 ? hr - 12 : hr === 0 ? 12 : hr}:${m} ${hr >= 12 ? 'PM' : 'AM'}`;
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto no-scrollbar"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}
      onClick={(e) => e.target === e.currentTarget && !submitting && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-resched-title"
    >
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 16 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.94, opacity: 0, y: 16 }}
        transition={{ type: 'spring', stiffness: 300, damping: 25 }}
        className="w-full max-w-md my-auto max-h-[96dvh] sm:max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-[2rem] overflow-hidden shadow-2xl bg-white border border-slate-200"
      >
        <div className="px-5 sm:px-6 py-5 flex-shrink-0 bg-gradient-to-r from-[#062c22] to-[#0a3d30] text-white">
          <div className="flex items-center justify-between mb-2">
            <div className="w-10 h-10 rounded-2xl flex items-center justify-center bg-white/15">
              <CalendarCheck className="w-5 h-5 text-[#e8cc8a]" />
            </div>
            <button type="button" onClick={onClose} disabled={submitting} aria-label="Close reschedule dialog" className="w-9 h-9 rounded-xl flex items-center justify-center text-emerald-200 hover:text-white bg-white/10 transition cursor-pointer disabled:opacity-50">
              <X className="w-4 h-4" />
            </button>
          </div>
          <h2 id="client-resched-title" className="text-white font-black text-lg" style={{ fontFamily: "'Playfair Display', serif" }}>Reschedule Appointment</h2>
          <p className="text-emerald-200/80 text-xs mt-0.5 break-words">#{String(booking.id).padStart(5,'0')} — {booking.service}</p>
        </div>

        <div className="p-5 sm:p-6 space-y-4 flex-1 overflow-y-auto no-scrollbar">
          <div className="rounded-2xl p-3.5 space-y-1.5 bg-slate-50 border border-slate-200/80">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Current Schedule</p>
            <div className="flex items-center justify-between gap-3 text-xs text-slate-700 font-medium">
              <span className="flex items-center gap-1.5 min-w-0 flex-1">
                <Clock className="w-3.5 h-3.5 text-emerald-800 flex-shrink-0" />
                <span className="break-words">{fmtApptDateTime(booking.datetime)}</span>
              </span>
              <span className="font-mono text-[10px] font-bold text-slate-500 bg-white px-2 py-0.5 rounded-md border border-slate-200 flex-shrink-0 tabular-nums whitespace-nowrap">#{String(booking.id).padStart(5,'0')}</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="client-resched-date" className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-emerald-800" /> Pick New Date
            </label>
            <input
              id="client-resched-date"
              type="date"
              min={todayStr}
              value={selectedDate}
              onChange={(e) => { setSelectedDate(e.target.value); setError(''); }}
              className="w-full px-3.5 py-2.5 rounded-xl text-xs text-slate-800 bg-white border border-slate-200 focus:border-[#bfa15f] focus:outline-none shadow-xs min-h-[44px]"
            />
          </div>

          {selectedDate && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-800" /> Choose New Time
              </label>
              {loadingSlots ? (
                <div className="py-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2" role="status">
                  <span className="w-4 h-4 border-2 border-emerald-200 border-t-emerald-700 rounded-full animate-spin" />
                  Loading available slots…
                </div>
              ) : slots.available_slots.length === 0 ? (
                <div className="py-4 px-3 rounded-2xl text-center text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200">
                  No available slots on this date. Try a different day.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1" role="group" aria-label="Available time slots">
                  {slots.all_slots.map((slot) => {
                    const isAvailable = slots.available_slots.includes(slot);
                    const isSelected = selectedTime === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={!isAvailable}
                        aria-pressed={isSelected}
                        aria-label={`${formatSlot(slot)}${isAvailable ? '' : ' (unavailable)'}`}
                        onClick={() => { setSelectedTime(slot); setError(''); }}
                        className={`py-2.5 px-1 rounded-xl text-xs font-bold transition-all text-center min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                          isSelected
                            ? 'bg-[#062c22] text-[#e8cc8a] shadow-md ring-1 ring-[#bfa15f] cursor-pointer'
                            : isAvailable
                            ? 'bg-white text-slate-700 border border-slate-200 hover:border-[#bfa15f] hover:bg-slate-50 cursor-pointer'
                            : 'bg-slate-100 text-slate-300 line-through cursor-not-allowed border border-slate-200/50'
                        }`}
                      >
                        {formatSlot(slot)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2 p-3 rounded-xl text-xs text-red-700 bg-red-50 border border-red-200">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-px" /> <span className="break-words">{error}</span>
            </div>
          )}
        </div>

        <div className="px-5 sm:px-6 py-4 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row gap-2.5 sm:gap-3 flex-shrink-0" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
          <button type="button" onClick={onClose} disabled={submitting} className="flex-1 py-2.5 rounded-2xl text-xs font-bold text-slate-600 transition hover:bg-slate-200 cursor-pointer border border-slate-200 bg-white min-h-[44px] disabled:opacity-50">
            Cancel
          </button>
          <button
            type="button"
            onClick={handleReschedule}
            disabled={submitting || !selectedDate || !selectedTime}
            className="flex-1 py-2.5 px-4 rounded-2xl text-xs font-black text-white bg-[#062c22] hover:bg-[#0a3d30] transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50 disabled:scale-100 flex items-center justify-center gap-2 cursor-pointer shadow-md min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
          >
            {submitting ? <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin flex-shrink-0" /> : <RefreshCw className="w-3.5 h-3.5 text-[#e8cc8a] flex-shrink-0" />}
            <span className="text-center leading-snug">{submitting ? 'Rescheduling…' : 'Confirm Reschedule'}</span>
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};

// ─── BOOKING WIZARD MODAL ───────────────────────────────────────────────────
const BookingWizard = ({ data, onClose, onSuccess, onOpenPayment, initialDraft, initialCartItems }) => {
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [selectedServices, setSelectedServices] = useState([]);
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  const [notes, setNotes] = useState('');

  // Billing & Client Details
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  const [serviceType, setServiceType] = useState('walk_in');
  const [paymentMethod, setPaymentMethod] = useState('cash');

  const [slots, setSlots] = useState({ all_slots: [], booked_slots: [], available_slots: [] });
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [slotsFetchKey, setSlotsFetchKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState(null);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState({});
  const bodyRef = useRef(null);
  // Remembers a time chosen before slots loaded (e.g. restored from the cart draft)
  // so the slot refresh can keep it when it's still open instead of wiping it.
  const preferredTimeRef = useRef('');

  // Pre-fill selected services from cart items
  useEffect(() => {
    if (!data?.available_services || data.available_services.length === 0) return;
    if (selectedServices.length === 0 && initialCartItems && initialCartItems.length > 0) {
      const cartNames = new Set(
        initialCartItems.map((ci) => String(ci.name || '').trim().toLowerCase())
      );
      const matched = data.available_services.filter((svc) =>
        cartNames.has(String(svc.name || '').trim().toLowerCase())
      );
      if (matched.length > 0) {
        setSelectedServices(matched);
      }
    }
  }, [data?.available_services, initialCartItems, selectedServices.length]);

  // Pre-fill date, time, notes, phone, address, and serviceType from cart draft
  useEffect(() => {
    if (initialDraft?.form) {
      const f = initialDraft.form;
      if (f.date) setSelectedDate((prev) => prev || f.date);
      if (f.time) {
        preferredTimeRef.current = String(f.time).slice(0, 5);
        setSelectedTime((prev) => prev || preferredTimeRef.current);
      }
      if (f.notes) setNotes((prev) => prev || f.notes);
      if (f.name) setClientName((prev) => prev || f.name);
      if (f.phone) setClientPhone((prev) => prev || f.phone);
      if (f.address) setClientAddress((prev) => prev || f.address);
      if (f.serviceType) {
        setServiceType(f.serviceType === 'home' || f.serviceType === 'home_service' ? 'home_service' : 'walk_in');
      }
    }
  }, [initialDraft]);

  // Derived totals — MUST be declared before any effect that depends on them
  const totalDuration = useMemo(
    () => selectedServices.reduce((sum, s) => sum + (Number(s.duration) || 0), 0),
    [selectedServices]
  );
  const totalPrice = useMemo(
    () => selectedServices.reduce((sum, s) => sum + Number(s.price || 0), 0),
    [selectedServices]
  );
  const primaryServiceId = selectedServices[0]?.id ?? null;

  useEffect(() => {
    if (user) {
      if (user.name) setClientName((prev) => prev || user.name);
      if (user.email) setClientEmail((prev) => prev || user.email);
      if (user.phone) setClientPhone((prev) => prev || user.phone);
    }
    if (data) {
      if (data.client_name) setClientName((prev) => prev || data.client_name);
      if (data.client_email) setClientEmail((prev) => prev || data.client_email);
      if (data.client_phone) setClientPhone((prev) => prev || data.client_phone);
    }
  }, [user, data]);

  // Lock body scroll while the wizard is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Escape to close (steps 0-2 only)
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && step < 3 && !submitting) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, submitting, onClose]);

  // Fetch slots based on primary service (first selected) and combined duration
  useEffect(() => {
    if (!selectedDate || !primaryServiceId) return;
    let cancelled = false;
    const fetchSlots = async () => {
      setLoadingSlots(true);
      setSlotsError('');
      try {
        const params = { date: selectedDate, service_id: primaryServiceId };
        if (Number.isFinite(totalDuration) && totalDuration >= 15) {
          params.total_duration = Math.min(totalDuration, 480);
        }
        const r = await API.get('/booking/available-slots', { params });
        if (cancelled) return;
        const payload = r?.data ?? {};
        const available = Array.isArray(payload.available_slots) ? payload.available_slots : [];
        setSlots({
          all_slots: Array.isArray(payload.all_slots) ? payload.all_slots : [],
          booked_slots: Array.isArray(payload.booked_slots) ? payload.booked_slots : [],
          available_slots: available,
        });
        // Keep the client's pick if it is still open; otherwise clear it.
        setSelectedTime((prev) => {
          const want = prev || preferredTimeRef.current;
          preferredTimeRef.current = '';
          return want && available.includes(want) ? want : '';
        });
      } catch (err) {
        if (cancelled) return;
        const status = err?.response?.status;
        const serverMsg = err?.response?.data?.message;
        const fieldMsg = err?.response?.data?.errors
          ? Object.values(err.response.data.errors).flat().join(' ')
          : '';
        setSlots({ all_slots: [], booked_slots: [], available_slots: [] });
        setSelectedTime('');
        setSlotsError(
          serverMsg && status !== 500
            ? `${serverMsg}${fieldMsg ? ` ${fieldMsg}` : ''}`
            : 'Unable to reach the booking server. Check your connection and tap Try Again.'
        );
      } finally {
        if (!cancelled) setLoadingSlots(false);
      }
    };
    fetchSlots();
    return () => { cancelled = true; };
  }, [selectedDate, primaryServiceId, totalDuration, slotsFetchKey]);

  // ── Validation ────────────────────────────────────────────────────────────
  const detailErrors = useMemo(
    () => validateDetails({ name: clientName, phone: clientPhone, address: clientAddress, notes, serviceType }),
    [clientName, clientPhone, clientAddress, notes, serviceType]
  );
  // Show a field's error once it was touched (or after a submit attempt);
  // server-side errors always show until the field is edited again.
  const shownErrors = useMemo(() => {
    const out = {};
    Object.entries(detailErrors).forEach(([k, v]) => {
      if (touched[k] || submitAttempted) out[k] = v;
    });
    return { ...out, ...serverErrors };
  }, [detailErrors, touched, submitAttempted, serverErrors]);

  const editField = (key, setter) => (value) => {
    setter(value);
    setError('');
    if (serverErrors[key]) {
      setServerErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };
  const markTouched = (key) => setTouched((t) => (t[key] ? t : { ...t, [key]: true }));

  const visitTooLong = totalDuration > SALON_CLOSE_MIN - SALON_OPEN_MIN;
  const scheduleError = validateSchedule({ date: selectedDate, time: selectedTime, totalDuration });

  const canNext = () => {
    if (step === 0) return selectedServices.length > 0 && !visitTooLong;
    if (step === 1) return !scheduleError && !loadingSlots;
    return step === 2;
  };

  // Scroll the step body back to the top on every step change (mobile UX)
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  const goToStep = (target) => {
    if (submitting || step === 3 || target >= step) return;
    setError('');
    setStep(target);
  };
  const handleBack = () => goToStep(Math.max(0, step - 1));

  const focusFirstInvalid = (errs) => {
    const order = ['name', 'phone', 'address', 'notes'];
    const first = order.find((k) => errs[k]);
    if (!first) return;
    requestAnimationFrame(() => {
      const el = document.getElementById(`bk-${first}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus({ preventScroll: true });
    });
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitAttempted(true);
    setError('');

    if (selectedServices.length === 0) { setError('Please select at least one treatment.'); setStep(0); return; }
    if (scheduleError) { setError(scheduleError); setStep(1); return; }
    if (Object.keys(detailErrors).length > 0) {
      setError('Please fix the highlighted fields before confirming.');
      focusFirstInvalid(detailErrors);
      return;
    }
    if (!['cash', 'gcash', 'maya', 'qrph', 'online'].includes(paymentMethod)) { setError('Please choose a valid payment method.'); return; }

    setSubmitting(true);
    setServerErrors({});
    try {
      const res = await API.post('/booking/store', {
        service_ids: selectedServices.map((s) => s.id),
        primary_service_id: selectedServices[0].id,
        datetime: `${selectedDate}T${selectedTime}:00`,
        total_duration: totalDuration,
        notes: notes.trim(),
        client_name: clientName.trim().replace(/\s+/g, ' '),
        client_phone: normalizePhPhone(clientPhone),
        client_address: clientAddress.trim(),
        service_type: serviceType,
        payment_method: paymentMethod,
      });
      setConfirmedBooking(res.data.booking);
      try {
        localStorage.removeItem('cb_pending_booking_v1');
        localStorage.removeItem('cb_cart_v1');
      } catch { /* storage unavailable */ }
      setStep(3);
      onSuccess();
    } catch (err) {
      const status = err?.response?.status;
      const body = err?.response?.data || {};
      const errs = body.errors || {};
      const fieldErrs = mapServerErrors(errs);

      if (status === 429) {
        setError(body.message || 'You are booking too quickly. Please wait a moment and try again.');
      } else if (body.error_code === 'ACTIVE_BOOKINGS_LIMIT_REACHED') {
        setError(body.message);
      } else if (status >= 500) {
        setError('Something went wrong on our side and nothing was booked. Please try again in a moment.');
      } else if (!err?.response) {
        setError('No connection to the booking server. Check your internet and try again — nothing was booked.');
      } else if (errs.datetime) {
        // Slot was taken (or became invalid) while the client was filling in details:
        // send them back to pick a fresh time and refresh availability.
        setSelectedTime('');
        setSlotsFetchKey((k) => k + 1);
        setStep(1);
        setError(body.message || 'That time slot is no longer available. Please choose another time.');
      } else if (errs.service_ids || errs['service_ids.0']) {
        setStep(0);
        setError(body.message || 'One of your treatments is no longer available. Please review your selection.');
      } else if (Object.keys(fieldErrs).length > 0) {
        setServerErrors(fieldErrs);
        setError(body.message || 'Please fix the highlighted fields.');
        focusFirstInvalid(fieldErrs);
      } else {
        setError(body.message || 'Booking failed. Please check availability and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const stepHint = () => {
    if (step === 0 && visitTooLong) return 'This visit is too long for one day — remove a treatment.';
    if (step === 1 && !selectedDate) return 'Choose a date to view real-time availability.';
    if (step === 1 && !selectedTime) return loadingSlots ? 'Loading slots…' : 'Pick an open time slot to continue.';
    if (step === 2 && Object.keys(detailErrors).length > 0) return 'Fill in your name and a valid PH mobile number to confirm.';
    return '';
  };

  const validatedNext = () => {
    setError('');
    if (step === 0) {
      if (selectedServices.length === 0) { setError('Please select at least one treatment before continuing.'); return; }
      if (visitTooLong) { setError('This visit is longer than salon hours allow. Please remove a treatment.'); return; }
    }
    if (step === 1 && scheduleError) { setError(scheduleError); return; }
    setStep((s) => s + 1);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-wizard-title"
      aria-describedby="booking-wizard-step-desc"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 overflow-y-auto no-scrollbar"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(8px)' }}
      onClick={(e) => e.target === e.currentTarget && step < 3 && !submitting && onClose()}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 24 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0, y: 24 }}
        transition={{ type: 'spring', stiffness: 300, damping: 28 }}
        className={`w-full ${
          step === 3 ? 'max-w-xl sm:h-auto' : 'max-w-5xl sm:h-[min(880px,92dvh)]'
        } h-[100dvh] max-h-[100dvh] sm:max-h-[92dvh] my-auto flex flex-col rounded-t-3xl sm:rounded-[28px] overflow-hidden shadow-2xl shadow-black/30 bg-white border border-[rgba(191,161,95,0.3)] transition-[max-width] duration-300`}
      >
        {/* Fixed Header */}
        <div className="flex-shrink-0 px-4 sm:px-7 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-5 pb-4 border-b border-slate-100 bg-white">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div>
                <h2 id="booking-wizard-title" className="text-base sm:text-lg font-black text-slate-900 leading-tight" style={{ fontFamily: "'Playfair Display', serif" }}>
                  Book a Sanctuary Session
                </h2>
                <p id="booking-wizard-step-desc" className="text-[10px] sm:text-[11px] text-slate-400 font-semibold" aria-live="polite">
                  Step {step + 1} of {STEP_LABELS.length} • <span className="text-emerald-900 font-bold">{STEP_LABELS[step]}</span>
                </p>
              </div>
            </div>
            {step < 3 && (
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-full flex-shrink-0 flex items-center justify-center text-slate-400 hover:text-slate-700 bg-slate-100 hover:bg-slate-200 transition cursor-pointer focus-visible:outline-2 focus-visible:outline-emerald-700"
                title="Close"
                aria-label="Close booking"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <StepIndicator step={step} onStepClick={goToStep} />
        </div>

        {/* Scrollable Body */}
        <div ref={bodyRef} className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-7 py-5 no-scrollbar">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
            >
              {step === 0 && (
                <ServiceCards
                  services={data?.available_services || []}
                  selectedIds={selectedServices.map(s => s.id)}
                  onToggle={(id) => {
                    setError('');
                    setSelectedServices(prev => {
                      const exists = prev.find(s => s.id === id);
                      if (exists) return prev.filter(s => s.id !== id);
                      const svc = data?.available_services?.find(s => s.id === id);
                      return svc ? [...prev, svc] : prev;
                    });
                  }}
                />
              )}
              {step === 1 && (
                <DateTimePicker
                  selectedDate={selectedDate}
                  onDateSelect={(d) => { setSelectedDate(d); setError(''); }}
                  selectedTime={selectedTime}
                  onTimeSelect={(t) => { setSelectedTime(t); setError(''); }}
                  slots={slots}
                  loadingSlots={loadingSlots}
                  slotsError={slotsError}
                  onRetry={() => setSlotsFetchKey((k) => k + 1)}
                />
              )}
              {step === 2 && (
                <ReviewStep
                  services={selectedServices}
                  date={selectedDate}
                  time={selectedTime}
                  notes={notes}
                  onNotesChange={editField('notes', setNotes)}
                  clientName={clientName}
                  onClientNameChange={editField('name', setClientName)}
                  clientEmail={clientEmail}
                  clientPhone={clientPhone}
                  onClientPhoneChange={editField('phone', setClientPhone)}
                  clientAddress={clientAddress}
                  onClientAddressChange={editField('address', setClientAddress)}
                  serviceType={serviceType}
                  onServiceTypeChange={editField('address', setServiceType)}
                  paymentMethod={paymentMethod}
                  onPaymentMethodChange={setPaymentMethod}
                  errors={shownErrors}
                  onBlurField={markTouched}
                />
              )}
              {step === 3 && (
                <ConfirmationStep
                  booking={confirmedBooking}
                  onDone={onClose}
                  onPayOnline={(b) => {
                    onClose();
                    onOpenPayment?.(b);
                  }}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Fixed Footer */}
        {step < 3 && (
          <div className="flex-shrink-0 px-4 sm:px-7 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-100 bg-slate-50/90 backdrop-blur-sm">
            {submitting && (
              <div className="mb-2 text-[11px] text-slate-500 flex items-center gap-1.5" role="status" aria-live="polite">
                <span className="w-3.5 h-3.5 border-2 border-slate-300 border-t-emerald-700 rounded-full animate-spin flex-shrink-0" />
                Securing your booking — please wait…
              </div>
            )}
            {error && (
              <div className="mb-3 p-2.5 rounded-xl flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200" role="alert" aria-live="assertive">
                <AlertCircle className="w-4 h-4 flex-shrink-0 text-red-600 mt-px" />
                <span className="font-medium break-words">{error}</span>
              </div>
            )}
            {!error && stepHint() && (
              <p className="mb-2.5 text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 flex-shrink-0" /> {stepHint()}
              </p>
            )}

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-4">
              <button
                type="button"
                onClick={handleBack}
                disabled={step === 0 || submitting}
                aria-label="Go back to previous step"
                className={`${step === 0 ? 'max-sm:hidden sm:invisible' : ''} order-2 sm:order-1 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-slate-500 transition-all hover:text-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed border border-slate-200 bg-white min-h-[48px] sm:min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400`}
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Back
              </button>

              {/* Running visit summary — keeps context visible on every step */}
              <div className="order-1 sm:order-2 basis-full sm:basis-auto flex-1 min-w-0 flex items-center justify-between sm:justify-end gap-3 text-xs pb-1 sm:pb-0" aria-live="polite">
                {selectedServices.length > 0 ? (
                  <>
                    <span className="text-slate-500 truncate">
                      <strong className="text-slate-800">{selectedServices.length}</strong> treatment{selectedServices.length > 1 ? 's' : ''}
                      <span className="mx-1.5 text-slate-300">·</span>{totalDuration} mins
                    </span>
                    <span className="font-black text-emerald-900 tabular-nums whitespace-nowrap">{peso(totalPrice)}</span>
                  </>
                ) : (
                  <span className="text-slate-500 font-semibold">Add at least one treatment to continue</span>
                )}
              </div>

              {step < 2 ? (
                <LuxuryBtn onClick={validatedNext} disabled={!canNext()} className="order-3 flex-1 sm:flex-none min-h-[48px] sm:min-h-[44px]">
                  {loadingSlots && step === 1 ? (
                    <><span className="w-4 h-4 border-2 border-slate-900/30 border-t-slate-900 rounded-full animate-spin" /> Loading slots…</>
                  ) : (
                    <>Next Step <ChevronRight className="w-4 h-4" /></>
                  )}
                </LuxuryBtn>
              ) : (
                <LuxuryBtn onClick={handleSubmit} disabled={submitting} className="order-3 flex-1 sm:flex-none min-h-[48px] sm:min-h-[44px]">
                  {submitting ? (
                    <>
                      <span className="w-4 h-4 border-2 border-slate-900/30 border-t-slate-900 rounded-full animate-spin" />
                      Confirming Session…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#041e16] flex-shrink-0" />
                      <span className="text-center leading-snug">Confirm Visit • ₱{totalPrice.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
                    </>
                  )}
                </LuxuryBtn>
              )}
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
};

// ══════════════════════════════════════════════════════════════════════════════
// MAIN CLIENT DASHBOARD PORTAL
// ══════════════════════════════════════════════════════════════════════════════
const ClientDashboard = () => {
  const { user, logout, avatarUrl, setAvatar, updateProfile } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showWizard, setShowWizard] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [bookingFilter, setBookingFilter] = useState('all'); // 'all' | 'active' | 'completed' | 'cancelled'
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Recalled cart items & booking draft from landing page
  const { items: cartItems, clearCart } = useCart();
  const [pendingDraft, setPendingDraft] = useState(() => {
    try {
      const raw = localStorage.getItem('cb_pending_booking_v1');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const hasPendingCart = (cartItems && cartItems.length > 0) || (pendingDraft && pendingDraft.form);
  const cartSubtotal = useMemo(() => {
    return (cartItems || []).reduce(
      (sum, item) => sum + (Number(item.price) || 0) * (Number(item.qty) || 1),
      0
    );
  }, [cartItems]);

  const handleDismissPendingCart = () => {
    clearCart();
    try {
      localStorage.removeItem('cb_pending_booking_v1');
    } catch {}
    setPendingDraft(null);
    showToast('Saved cart dismissed.', 'info');
  };

  const showToast = (msg, type = 'success') => toast[type]?.(msg) ?? toast.success(msg);

  // Therapist chat messages
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState([
    { sender: 'therapist', text: 'Hello! I am preparing the treatment suite and essential aromatherapy oils for your session.' },
    { sender: 'client',    text: 'Thank you! Please prepare the Lavender & Eucalyptus oils if available.' },
    { sender: 'therapist', text: 'With pleasure! Organic Lavender oils are prepared. Looking forward to welcoming you!' },
  ]);

  const fetchDashboardData = () => {
    API.get('/booking/dashboard')
      .then((r) => setData(r.data))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchDashboardData(); }, []);

  // "Try paying again" from the PayMongo cancel page lands here with ?pay=<booking id>.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const payId = Number(searchParams.get('pay'));
    if (!payId) return;
    setPaymentTarget({ id: payId });
    const next = new URLSearchParams(searchParams);
    next.delete('pay');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') setProfileMenuOpen(false); };
    const onClick = () => setProfileMenuOpen(false);
    window.addEventListener('keydown', onKey);
    const t = setTimeout(() => document.addEventListener('mousedown', onClick), 0);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(t);
      document.removeEventListener('mousedown', onClick);
    };
  }, [profileMenuOpen]);

  const handleLogout = () => setLogoutOpen(true);

  const confirmLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      toast.info('Signed out. See you soon.');
      navigate('/login');
    } finally {
      setLoggingOut(false);
      setLogoutOpen(false);
    }
  };

  const handleSaveProfile = async (payload) => {
    const res = await updateProfile(payload);
    if (res?.ok === false) {
      toast.error(res.message || 'Could not save profile.');
      return res;
    }
    toast.success(res?.message || 'Profile updated.');
    setProfileOpen(false);
    return { ok: true };
  };

  const sendChatMessage = (e) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const msg = chatInput.trim();
    setChatMessages((prev) => [...prev, { sender: 'client', text: msg }]);
    setChatInput('');
    setTimeout(() => {
      setChatMessages((prev) => [...prev, { sender: 'therapist', text: 'Noted with pleasure! Everything is prepared for your calm. See you soon!' }]);
    }, 1200);
  };

  // Time-of-day greeting
  const greeting = useMemo(() => {
    const hr = new Date().getHours();
    if (hr < 12) return 'Good morning';
    if (hr < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  const completedCount = data?.bookings?.filter(b => b.status === 'Completed').length || 0;
  const activeCount = data?.bookings?.filter(b => b.status === 'Pending' || b.status === 'Confirmed' || b.status === 'In Progress').length || 0;
  const stamps = Math.min(completedCount + 3, 10);

  // Next upcoming active session
  const nextSession = useMemo(() => {
    if (!data?.bookings) return null;
    const activeOnes = data.bookings.filter(b => b.status === 'Confirmed' || b.status === 'In Progress' || b.status === 'Pending');
    return activeOnes[0] || null;
  }, [data]);

  const latestConfirmedBooking = data?.bookings?.find(b => (b.status === 'Confirmed' || b.status === 'In Progress') && b.therapist_name && b.therapist_name !== 'Awaiting Assignment');
  const assignedTherapistName = latestConfirmedBooking?.therapist_name || null;

  // Filtered bookings
  const filteredBookings = (data?.bookings || []).filter((b) => {
    if (bookingFilter === 'active') return b.status === 'Pending' || b.status === 'Confirmed' || b.status === 'In Progress';
    if (bookingFilter === 'completed') return b.status === 'Completed';
    if (bookingFilter === 'cancelled') return b.status === 'Cancelled';
    return true;
  });

  return (
    <div className="min-h-screen flex flex-col selection:bg-amber-200 selection:text-amber-900" style={{ background: B.canvas, fontFamily: "'Inter', sans-serif" }}>

      {/* ═══ LUXURY STICKY NAVBAR ══════════════════════════════════════════ */}
      <header
        className="sticky top-0 z-40 flex items-center justify-between px-4 sm:px-8 py-3 border-b border-black/[0.05]"
        style={{ background: 'rgba(250,248,245,0.92)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' }}
      >
        <div className="flex items-center space-x-3">
          <Link to="/" className="flex items-center space-x-3 group cursor-pointer focus-visible:outline-none" title="Visit Cozy Blissful Home">
            <div className="relative">
              <img
                src="/cb-logo.jpg"
                alt="Cozy Blissful Logo"
                className="w-10 h-10 rounded-2xl object-cover shadow-sm ring-1 ring-[#bfa15f]/40 group-hover:scale-105 transition-transform"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white bg-emerald-500" />
            </div>
            <div>
              <span className="font-bold text-slate-900 tracking-wide block text-sm leading-tight group-hover:text-amber-700 transition-colors" style={{ fontFamily: "'Playfair Display', serif" }}>
                Cozy Blissful
              </span>
              <span className="text-[10px] font-bold tracking-widest uppercase block" style={{ color: '#bfa15f' }}>
                Client Wellness Portal
              </span>
            </div>
          </Link>
        </div>

        <div className="flex items-center space-x-2.5 sm:space-x-4">
          <Link
            to="/"
            title="Return to Home Landing"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-white border border-transparent hover:border-slate-200 transition cursor-pointer hidden sm:flex items-center gap-1 text-xs font-bold"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Home</span>
          </Link>

          {/* Unified minimalist identity: role + avatar in ONE pill */}
          <div className="relative">
            <RoleIdentityBadge
              user={user}
              role="client"
              avatarUrl={avatarUrl}
              isDark={false}
              open={profileMenuOpen}
              onClick={() => setProfileMenuOpen((v) => !v)}
            />
            <ProfileMenu
              open={profileMenuOpen}
              onClose={() => setProfileMenuOpen(false)}
              user={user}
              role="client"
              avatarUrl={avatarUrl}
              isDark={false}
              ariaLabel="Client profile menu"
              fallbackName="Valued Guest"
              badgeText="✦ CB Club Member"
              items={[
                { id: 'profile', label: 'My Profile & Photo', icon: User, iconClass: 'text-emerald-700', onSelect: () => setProfileOpen(true) },
                { id: 'logout', label: 'Sign Out', icon: LogOut, danger: true, onSelect: () => handleLogout() },
              ]}
            />
          </div>
        </div>
      </header>

      {/* ═══ MAIN CONTENT ══════════════════════════════════════════════════ */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6 sm:space-y-8">

        {/* ── Welcome Banner with Next Upcoming Spotlight ────────────────── */}
        <div
          className="rounded-[2.2rem] p-6 sm:p-8 relative overflow-hidden text-white shadow-xl"
          style={{
            background: 'linear-gradient(140deg, #062c22 0%, #0a3d30 55%, #041e16 100%)',
            border: '1px solid rgba(191,161,95,0.3)',
          }}
        >
          <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-white/10 text-[#e8cc8a] border border-white/15">
                Client Sanctuary Lounge
              </span>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight" style={{ fontFamily: "'Playfair Display', serif" }}>
                {greeting}, {user?.name?.split(' ')[0] || 'Valued Guest'} ✨
              </h1>
              <p className="text-xs sm:text-sm text-emerald-100/80 leading-relaxed">
                Welcome to your calm. Review your appointment roster, message your licensed specialist, and enjoy member-exclusive wellness rates.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                id="book-treatment-main-btn"
                onClick={() => setShowWizard(true)}
                aria-haspopup="dialog"
                aria-label="Open booking wizard to book a treatment"
                className="px-6 py-3.5 rounded-2xl text-xs sm:text-sm font-black text-[#041e16] flex items-center justify-center gap-2 transition-all duration-200 hover:brightness-110 hover:scale-[1.03] active:scale-95 shadow-xl cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#bfa15f] min-h-[48px]"
                style={{ background: 'linear-gradient(135deg, #bfa15f 0%, #e8cc8a 100%)' }}
              >
                <Plus className="w-4 h-4 flex-shrink-0" /> Book a Treatment
              </button>
            </div>
          </div>

          {/* Ambient Glow */}
          <div className="absolute right-0 bottom-0 w-80 h-80 rounded-full blur-3xl opacity-20 pointer-events-none" style={{ background: '#bfa15f' }} />
        </div>

        {/* ── Recalled Treatments from Floating Cart ──────────────────── */}
        {hasPendingCart && cartItems && cartItems.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="p-5 sm:p-6 rounded-3xl border bg-gradient-to-br from-amber-50/95 via-white to-emerald-50/70 shadow-sm relative overflow-hidden"
            style={{ borderColor: 'rgba(191,161,95,0.45)' }}
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 relative z-10">
              <div className="space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse" />
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-900 bg-amber-200/60 px-2.5 py-0.5 rounded-full border border-amber-300">
                    Saved from Your Cart
                  </span>
                  <span className="text-xs font-bold text-slate-500">
                    {cartItems.length} treatment{cartItems.length !== 1 ? 's' : ''} ready to finalize
                  </span>
                </div>
                <h2 className="text-base sm:text-lg font-black text-slate-900 leading-snug">
                  Resume your reservation
                </h2>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {cartItems.map((item, idx) => (
                    <span
                      key={item.id || idx}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-white text-slate-800 border border-amber-200 shadow-2xs"
                    >
                      <Scissors className="w-3.5 h-3.5 text-amber-600" />
                      <span>{item.name}</span>
                      <span className="text-emerald-800 font-black">
                        ₱{Number(item.price).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                      </span>
                    </span>
                  ))}
                </div>
                {pendingDraft?.form?.date && (
                  <p className="text-xs text-slate-500 font-medium pt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>📅 Preferred schedule: <strong className="text-slate-800">{pendingDraft.form.date}</strong> at <strong className="text-slate-800">{pendingDraft.form.time || 'Salon hours'}</strong></span>
                    <span>• Total: <strong className="text-emerald-900 font-black">₱{cartSubtotal.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</strong></span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2.5 self-start md:self-center shrink-0">
                <button
                  type="button"
                  onClick={() => setShowWizard(true)}
                  className="px-5 py-3 min-h-[44px] rounded-2xl text-xs sm:text-sm font-black text-[#041e16] flex items-center justify-center gap-2 transition-all duration-200 hover:brightness-110 active:scale-95 shadow-md cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #bfa15f 0%, #e8cc8a 100%)' }}
                >
                  <Sparkles className="w-4 h-4 text-emerald-950" />
                  <span>Complete Booking Now</span>
                </button>
                <button
                  type="button"
                  onClick={handleDismissPendingCart}
                  className="p-3 min-h-[44px] rounded-2xl text-xs font-bold text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all cursor-pointer border border-slate-200/80 bg-white"
                  title="Clear saved cart"
                  aria-label="Clear saved cart"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="absolute right-0 top-0 w-64 h-64 rounded-full blur-3xl opacity-20 pointer-events-none" style={{ background: '#bfa15f' }} />
          </motion.div>
        )}

        {/* ── Spotlight: Next Upcoming Appointment (if active) ──────────── */}
        {nextSession && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="p-4 sm:p-5 rounded-3xl bg-white border border-[rgba(191,161,95,0.3)] shadow-[0_4px_20px_rgba(6,44,34,0.04)] flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 bg-[#062c22] text-[#e8cc8a]">
                <CalendarCheck className="w-6 h-6" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                    Next Upcoming Session
                  </span>
                  {nextSession.service_type === 'home_service' ? (
                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200 flex items-center gap-1">
                      <Home className="w-3 h-3 text-teal-700" /> Home Service
                    </span>
                  ) : (
                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-1">
                      <Building2 className="w-3 h-3 text-slate-600" /> Walk-in (Visit Salon)
                    </span>
                  )}
                  <span className="text-xs font-mono font-bold text-slate-400">
                    #{String(nextSession.id).padStart(5, '0')}
                  </span>
                </div>
                <h3 className="text-base font-black text-slate-800 mt-0.5">
                  {nextSession.service}
                </h3>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-0.5">
                  <span className="font-semibold text-slate-700 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-emerald-800 flex-shrink-0" />
                    {fmtApptDate(nextSession.datetime, { weekday: 'short', month: 'short', day: 'numeric' })}
                  </span>
                  <span aria-hidden="true">•</span>
                  <span className="font-semibold text-slate-700 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-emerald-800 flex-shrink-0" />
                    {fmtApptTime(nextSession.datetime)}
                  </span>
                  <span aria-hidden="true">•</span>
                  <span className="text-emerald-800 font-bold">
                    Specialist: {nextSession.therapist_name || 'Reception Matching'}
                  </span>
                </div>
                {nextSession.service_type === 'home_service' && nextSession.client_address && (
                  <p className="text-xs text-teal-900 font-semibold flex items-center gap-1.5 mt-1 bg-teal-50/70 px-2.5 py-1 rounded-xl border border-teal-100 w-fit">
                    <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                    <span>Destination: <strong className="font-bold text-slate-800">{nextSession.client_address}</strong></span>
                  </p>
                )}
                {nextSession.payment_status !== 'paid' && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900 bg-amber-100/80 px-2.5 py-0.5 rounded-full border border-amber-300 mt-1.5 w-fit">
                    {normalizeClientMethod(nextSession.payment_method) === 'cash' ? (
                      <><Banknote className="w-3 h-3 text-amber-700" /> Cash on Visit</>
                    ) : (
                      <><Wallet className="w-3 h-3 text-amber-700" /> {clientMethodLabel(nextSession.payment_method)}</>
                    )}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 w-full md:w-auto self-stretch md:self-center">
              {nextSession.payment_status !== 'paid' && normalizeClientMethod(nextSession.payment_method) !== 'cash' && (
                <button
                  type="button"
                  onClick={() => setPaymentTarget(nextSession)}
                  aria-label={`Pay ${clientMethodLabel(nextSession.payment_method)} online for booking ${String(nextSession.id).padStart(5, '0')}`}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-white bg-sky-700 hover:bg-sky-800 transition cursor-pointer flex items-center justify-center gap-1.5 shadow-sm min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                >
                  <Wallet className="w-3.5 h-3.5 flex-shrink-0" /> {nextSession.payment_status === 'awaiting_payment' ? 'Continue payment' : 'Pay Online'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setRescheduleTarget(nextSession)}
                aria-label={`Reschedule booking ${String(nextSession.id).padStart(5, '0')}`}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition cursor-pointer border border-slate-200 flex items-center justify-center gap-1.5 min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400"
              >
                <RefreshCw className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" /> Reschedule
              </button>
            </div>
          </motion.div>
        )}

        {/* ── 4-Stat Metric Strip (Interactive Filters) ────────────────────── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <button
            type="button"
            id="filter-active-btn"
            onClick={() => setBookingFilter('active')}
            aria-pressed={bookingFilter === 'active'}
            className={`p-4 rounded-3xl text-left transition-all duration-200 cursor-pointer border flex items-center gap-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
              bookingFilter === 'active'
                ? 'bg-emerald-950 text-white border-emerald-800 shadow-md ring-2 ring-emerald-600/50 scale-[1.02]'
                : 'bg-white text-slate-800 border-slate-200 hover:border-[#bfa15f] hover:shadow-md hover:scale-[1.02] shadow-xs'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
                bookingFilter === 'active' ? 'bg-white/15 text-[#e8cc8a]' : 'bg-emerald-50 text-emerald-800'
              }`}
            >
              <Calendar className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className={`text-[10px] font-bold uppercase tracking-wider ${bookingFilter === 'active' ? 'text-emerald-200' : 'text-slate-400'}`}>
                Active Bookings
              </p>
              <p className="text-base sm:text-lg font-black truncate">{activeCount} Sessions</p>
            </div>
          </button>

          <button
            type="button"
            id="filter-completed-btn"
            onClick={() => setBookingFilter('completed')}
            aria-pressed={bookingFilter === 'completed'}
            className={`p-4 rounded-3xl text-left transition-all duration-200 cursor-pointer border flex items-center gap-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
              bookingFilter === 'completed'
                ? 'bg-emerald-950 text-white border-emerald-800 shadow-md ring-2 ring-emerald-600/50 scale-[1.02]'
                : 'bg-white text-slate-800 border-slate-200 hover:border-[#bfa15f] hover:shadow-md hover:scale-[1.02] shadow-xs'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 transition-colors ${
                bookingFilter === 'completed' ? 'bg-white/15 text-[#e8cc8a]' : 'bg-emerald-50 text-emerald-800'
              }`}
            >
              <CheckCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className={`text-[10px] font-bold uppercase tracking-wider ${bookingFilter === 'completed' ? 'text-emerald-200' : 'text-slate-400'}`}>
                Completed
              </p>
              <p className="text-base sm:text-lg font-black truncate">{completedCount} Treatments</p>
            </div>
          </button>

          <LuxuryCard className="p-4 flex items-center gap-3.5 cursor-default">
            <div className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 bg-amber-50 text-amber-700">
              <Award className="w-5 h-5 text-amber-600" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Loyalty Club</p>
              <p className="text-base sm:text-lg font-black text-amber-800 truncate">{stamps} / 10 Stamps</p>
            </div>
          </LuxuryCard>

          <LuxuryCard className="p-4 flex items-center gap-3.5 cursor-default">
            <div className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 bg-slate-50 text-slate-600">
              <Star className="w-5 h-5 text-amber-500 fill-amber-400" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">VIP Tier</p>
              <p className="text-base sm:text-lg font-black text-slate-800 truncate">Gold Sanctuary</p>
            </div>
          </LuxuryCard>
        </div>

        {loading ? <LoadingSpinner /> : (
          <div className="grid lg:grid-cols-3 gap-6 sm:gap-8">

            {/* ── LEFT/MAIN COLUMN (2 Cols) ─────────────────────────────── */}
            <div className="lg:col-span-2 space-y-6">

              {/* ── Loyalty Passport Card ───────────────────────────────── */}
              <div
                className="p-6 sm:p-7 rounded-3xl relative overflow-hidden text-white shadow-xl"
                style={{
                  background: 'linear-gradient(135deg, #062c22 0%, #0a3d30 60%, #0f5040 100%)',
                  border: '1px solid rgba(191,161,95,0.3)',
                }}
              >
                <div className="absolute right-0 top-0 opacity-10 pointer-events-none transform translate-x-12 -translate-y-8">
                  <Award className="w-48 h-48 text-emerald-200" />
                </div>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-white font-bold text-base tracking-tight flex items-center gap-1.5" style={{ fontFamily: "'Playfair Display', serif" }}>
                      <Award className="w-4 h-4 text-[#e8cc8a]" /> Cozy Blissful Loyalty Passport
                    </h2>
                    <p className="text-[11px] text-emerald-100/75 mt-0.5">Collect 10 wellness stamps to redeem a complimentary 60-min Swedish Massage!</p>
                  </div>
                  <span className="text-[11px] font-bold text-[#e8cc8a] bg-white/10 px-3 py-1 rounded-full border border-white/15 shadow-xs">
                    {stamps} / 10 Stamps
                  </span>
                </div>

                <div className="grid grid-cols-5 sm:grid-cols-10 gap-2.5 my-4">
                  {[...Array(10)].map((_, i) => {
                    const isStamped = i < stamps;
                    return (
                      <div
                        key={i}
                        className="aspect-square rounded-2xl flex items-center justify-center transition-all duration-300"
                        style={{
                          background: isStamped ? 'linear-gradient(135deg,#bfa15f,#e8cc8a)' : 'rgba(255,255,255,0.06)',
                          boxShadow: isStamped ? '0 4px 12px rgba(191,161,95,0.35)' : 'none',
                          border: isStamped ? '1.5px solid rgba(255,255,255,0.4)' : '1px solid rgba(255,255,255,0.08)',
                        }}
                      >
                        {isStamped ? <span className="text-[#041e16] font-black text-xs">CB</span> : <span className="text-emerald-300/30 text-xs font-semibold">{i + 1}</span>}
                      </div>
                    );
                  })}
                </div>

                <p className="text-xs text-emerald-100/85 font-medium">
                  {stamps < 10
                    ? <span>💆 Complete <strong>{10 - stamps} more sessions</strong> to unlock your complimentary therapy!</span>
                    : <span className="text-[#e8cc8a] font-bold">🎉 Congratulations! You have a complimentary massage ready to redeem at front desk!</span>}
                </p>
              </div>

              {/* ── Active Rewards & Vouchers ───────────────────────────── */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Gift className="w-4 h-4 text-[#bfa15f]" /> Exclusive Member Perks &amp; Vouchers
                </h3>
                <div className="grid sm:grid-cols-2 gap-3.5">
                  {[
                    { code: 'CBWELCOME20', title: '20% Off Welcome Session', desc: 'Valid on your first appointment booking', exp: 'Ongoing' },
                    { code: 'MIDWEEK150',  title: '₱150 Off Midweek Calm',  desc: 'Applicable Wednesday & Thursday appointments', exp: 'Active' },
                  ].map((voucher) => (
                    <LuxuryCard key={voucher.code} className="p-4 flex flex-col justify-between transition-all">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-widest text-[#8c7033]">Voucher Code</span>
                          <span className="text-[9px] text-slate-400 font-semibold bg-slate-100 px-2 py-0.5 rounded-full">{voucher.exp}</span>
                        </div>
                        <p className="text-xs font-black text-slate-900 font-mono tracking-wider">{voucher.code}</p>
                        <p className="text-xs font-bold text-slate-800 mt-1">{voucher.title}</p>
                        <p className="text-[11px] text-slate-400">{voucher.desc}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(voucher.code);
                          showToast(`Promo code "${voucher.code}" copied to clipboard!`);
                        }}
                        className="w-full mt-3 py-1.5 rounded-xl text-[11px] font-bold text-emerald-950 transition hover:bg-amber-50 cursor-pointer border border-slate-200 bg-white"
                      >
                        Copy Promo Code
                      </button>
                    </LuxuryCard>
                  ))}
                </div>
              </div>

              {/* ── My Appointments & Workflow Tracker ─────────────────── */}
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-emerald-800" /> My Appointments &amp; Treatment History
                  </h3>

                  {/* Filter Tabs */}
                  <div role="tablist" aria-label="Filter appointments" className="flex flex-wrap items-center gap-1 bg-slate-200/60 p-1 rounded-2xl self-start sm:self-auto border border-slate-200 max-w-full">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'active', label: 'Upcoming' },
                      { id: 'completed', label: 'Completed' },
                      { id: 'cancelled', label: 'Cancelled' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={bookingFilter === tab.id}
                        onClick={() => setBookingFilter(tab.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer min-h-[36px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                          bookingFilter === tab.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredBookings.length === 0 ? (
                  <LuxuryCard className="p-8 text-center space-y-3">
                    <Scissors className="w-10 h-10 text-slate-300 mx-auto" />
                    <p className="font-bold text-slate-700 text-sm">No bookings found in this view</p>
                    <p className="text-xs text-slate-400">Schedule your relaxing therapy session with our certified specialists!</p>
                    <button
                      type="button"
                      onClick={() => setShowWizard(true)}
                      aria-label="Open booking wizard"
                      className="mt-2 px-6 py-2.5 rounded-2xl text-xs font-black text-[#041e16] transition hover:brightness-110 hover:scale-[1.03] active:scale-95 cursor-pointer shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#bfa15f] min-h-[44px]"
                      style={{ background: 'linear-gradient(135deg,#bfa15f,#e8cc8a)' }}
                    >
                      Book Treatment Now
                    </button>
                  </LuxuryCard>
                ) : (
                  <div className="space-y-4">
                    {filteredBookings.map((b, i) => {
                      const ss = statusStyle(b.status);
                      const canManage = b.status === 'Pending' || b.status === 'Confirmed';
                      const hasTherapist = b.therapist_name && b.therapist_name !== 'Awaiting Assignment';
                      const activeStep = b.status === 'Completed' ? 4 : b.status === 'In Progress' ? 3 : b.status === 'Confirmed' ? 2 : 1;

                      return (
                        <LuxuryCard key={b.id || i} className="p-5 sm:p-6 flex flex-col gap-4">
                          {/* Top Row: Info & Status */}
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3.5">
                            <div className="flex items-start gap-3.5">
                              <div
                                className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 mt-0.5"
                                style={{
                                  background: b.status === 'In Progress'
                                    ? 'rgba(2,132,199,0.1)'
                                    : b.status === 'Completed'
                                    ? 'rgba(16,185,129,0.1)'
                                    : b.status === 'Confirmed'
                                    ? 'rgba(6,44,34,0.08)'
                                    : b.status === 'Cancelled'
                                    ? 'rgba(239,68,68,0.08)'
                                    : 'rgba(191,161,95,0.12)',
                                }}
                              >
                                {b.status === 'Cancelled' ? (
                                  <Ban className="w-5 h-5 text-red-500" />
                                ) : b.status === 'In Progress' ? (
                                  <Star className="w-5 h-5 text-sky-600" />
                                ) : b.status === 'Completed' ? (
                                  <CheckCheck className="w-5 h-5 text-emerald-600" />
                                ) : b.status === 'Confirmed' ? (
                                  <UserCheck className="w-5 h-5 text-emerald-800" />
                                ) : (
                                  <Clock className="w-5 h-5 text-amber-600" />
                                )}
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    {b.services?.length > 1 ? (
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <p className="font-black text-slate-800 text-base leading-snug">Multi-Service Wellness Package</p>
                                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                                          {b.services.length} Services Bundle
                                        </span>
                                      </div>
                                    ) : (
                                      <p className="font-black text-slate-800 text-base leading-snug">{b.service}</p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 flex-shrink-0">
                                    <span className="font-mono text-[10px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md font-bold tabular-nums whitespace-nowrap">
                                      #{String(b.id).padStart(5, '0')}
                                    </span>
                                    {b.service_price && (
                                      <span className="text-[11px] font-black text-amber-900 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 tabular-nums whitespace-nowrap">
                                        ₱{Number(b.service_price).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Specialist Assignment */}
                                <div className="pt-0.5">
                                  {hasTherapist ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-900 bg-emerald-50 px-2.5 py-0.5 rounded-xl border border-emerald-200/60">
                                      <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                                      Assigned Specialist: <strong className="font-bold text-emerald-950">{b.therapist_name}</strong>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-900 bg-amber-50 px-2.5 py-0.5 rounded-xl border border-amber-200/60">
                                      <Clock className="w-3.5 h-3.5 text-amber-600" />
                                      Specialist: <span className="font-semibold">Awaiting Concierge Matching</span>
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-slate-500">
                                  <span className="flex items-center gap-1 text-slate-700 font-semibold">
                                    <Calendar className="w-3.5 h-3.5 text-emerald-800 flex-shrink-0" />
                                    {fmtApptDate(b.datetime)}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="flex items-center gap-1 text-slate-700 font-semibold">
                                    <Clock className="w-3.5 h-3.5 text-emerald-800 flex-shrink-0" />
                                    {fmtApptTime(b.datetime)}
                                  </span>
                                  {b.service_duration && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="flex items-center gap-1 text-amber-800 font-semibold">
                                        <Zap className="w-3 h-3 text-amber-600" /> {b.service_duration} min total
                                      </span>
                                    </>
                                  )}
                                </div>

                                {/* Itemized Treatment Breakdown for Multi-Service Bundle */}
                                {b.services?.length > 1 && (
                                  <div className="mt-2.5 p-3 sm:p-3.5 rounded-2xl bg-[#faf6ee] border border-[#bfa15f]/30 space-y-2">
                                    <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-[#8c7033]">
                                      <span className="flex items-center gap-1.5">
                                        <Scissors className="w-3.5 h-3.5 text-[#bfa15f]" /> Included Therapies & Services ({b.services.length})
                                      </span>
                                      <span>Total: {b.service_duration} min</span>
                                    </div>
                                    <div className="divide-y divide-[#bfa15f]/20">
                                      {b.services.map((svc, idx) => (
                                        <div key={svc.id || idx} className="py-1.5 flex items-center justify-between text-xs">
                                          <div className="flex items-center gap-2">
                                            <span className="w-1.5 h-1.5 rounded-full bg-[#bfa15f]"></span>
                                            <span className="font-bold text-slate-800">{svc.name}</span>
                                            <span className="text-[10px] text-slate-500">({svc.duration} min)</span>
                                          </div>
                                          <span className="font-black text-slate-800 tabular-nums">
                                            ₱{Number(svc.price).toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {clientDisplayNotes(b.notes) && <p className="text-[11px] text-slate-500 italic pt-0.5 break-words">📋 Notes: {clientDisplayNotes(b.notes)}</p>}
                              </div>
                            </div>

                            <span
                              className="text-[10px] font-black px-3 py-1 rounded-full flex items-center gap-1.5 self-start sm:self-auto border whitespace-nowrap uppercase tracking-wider shadow-xs"
                              style={{ background: ss.bg, color: ss.color, borderColor: ss.border }}
                            >
                              {ss.icon} {b.status}
                            </span>
                          </div>

                          {/* Payment Status Pill — always reflects the client's chosen channel */}
                          <div className="flex flex-wrap items-center gap-2 pt-0.5" role="status" aria-live="polite">
                            {b.payment_status === 'paid' ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100/80 px-3 py-1 rounded-full border border-emerald-300 max-w-full">
                                <CheckCircle className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                                <span className="break-words">Paid • ₱{Number(b.amount_paid || b.service_price || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })} via {clientMethodLabel(b.payment_method)}</span>
                              </span>
                            ) : b.payment_status === 'awaiting_payment' ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-800 bg-sky-100/80 px-3 py-1 rounded-full border border-sky-300 max-w-full">
                                <Clock className="w-3.5 h-3.5 text-sky-600 flex-shrink-0" /> Online payment started — not finished yet
                              </span>
                            ) : normalizeClientMethod(b.payment_method) === 'cash' ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900 bg-amber-100/80 px-3 py-1 rounded-full border border-amber-300 max-w-full">
                                <Banknote className="w-3.5 h-3.5 text-amber-700 flex-shrink-0" />
                                <span className="break-words">Unpaid • ₱{Number(b.service_price || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })} · Cash at Counter</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900 bg-amber-100/80 px-3 py-1 rounded-full border border-amber-300 max-w-full">
                                <Wallet className="w-3.5 h-3.5 text-amber-700 flex-shrink-0" />
                                <span className="break-words">Unpaid • ₱{Number(b.service_price || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })} · {clientMethodLabel(b.payment_method)} or Counter</span>
                              </span>
                            )}
                          </div>

                          {/* 4-Step Lifecycle Progress Tracker */}
                          {b.status !== 'Cancelled' ? (
                            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-slate-500 mb-2">
                                <span className="uppercase tracking-wider text-[9px] font-bold text-slate-400">Appointment Workflow</span>
                                <span className="font-bold text-emerald-900" role="status">
                                  {activeStep === 1 && 'Step 1 of 4: Booking Received'}
                                  {activeStep === 2 && 'Step 2 of 4: Specialist Assigned & Confirmed'}
                                  {activeStep === 3 && 'Step 3 of 4: Treatment In Progress'}
                                  {activeStep === 4 && 'Step 4 of 4: Treatment Completed'}
                                </span>
                              </div>
                              <ol aria-label={`Appointment progress: step ${activeStep} of 4`} className="grid grid-cols-4 gap-1.5 sm:gap-2 list-none m-0 p-0">
                                {[
                                  { num: 1, label: 'Requested', desc: 'Received by Desk' },
                                  { num: 2, label: 'Assigned', desc: hasTherapist ? String(b.therapist_name).split(' ')[0] : 'Reception Desk' },
                                  { num: 3, label: 'In Treatment', desc: 'Active Session' },
                                  { num: 4, label: 'Completed', desc: 'Service Concluded' },
                                ].map((st) => {
                                  const isCurrent = activeStep === st.num;
                                  const isPast = activeStep > st.num;
                                  return (
                                    <li key={st.num} aria-current={isCurrent ? 'step' : undefined} className="flex flex-col items-center text-center min-w-0">
                                      <div
                                        aria-hidden="true"
                                        className={`w-full h-1.5 rounded-full mb-1.5 transition-all ${
                                          isPast
                                            ? 'bg-emerald-600'
                                            : isCurrent
                                            ? st.num === 3 ? 'bg-sky-500 animate-pulse' : 'bg-emerald-800'
                                            : 'bg-slate-200'
                                        }`}
                                      />
                                      <span className={`text-[9px] sm:text-[10px] font-bold truncate w-full ${isCurrent ? (st.num === 3 ? 'text-sky-600' : 'text-emerald-900') : isPast ? 'text-emerald-800' : 'text-slate-400'}`}>
                                        {st.label}
                                      </span>
                                      <span className="text-[8px] text-slate-400 truncate w-full hidden sm:block">
                                        {st.desc}
                                      </span>
                                    </li>
                                  );
                                })}
                              </ol>
                            </div>
                          ) : (
                            <div className="p-3 rounded-2xl bg-red-50/60 border border-red-100 flex items-center gap-2 text-xs text-red-600">
                              <Ban className="w-4 h-4 flex-shrink-0" />
                              <span>This session was cancelled. You may book a fresh treatment anytime.</span>
                            </div>
                          )}

                          {/* Action Buttons — ordered by the client's chosen payment channel */}
                          {canManage && (
                            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 pt-3 border-t border-slate-100">
                              {b.payment_status !== 'paid' && normalizeClientMethod(b.payment_method) !== 'cash' && (
                                <button
                                  type="button"
                                  onClick={() => setPaymentTarget(b)}
                                  aria-label={`Pay ${clientMethodLabel(b.payment_method)} online for booking ${String(b.id).padStart(5, '0')}`}
                                  className="w-full sm:w-auto sm:flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl text-xs font-extrabold text-white bg-sky-700 hover:bg-sky-800 transition cursor-pointer shadow-xs min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                                >
                                  <Wallet className="w-3.5 h-3.5 flex-shrink-0" />
                                  <span className="text-center leading-snug">{b.payment_status === 'awaiting_payment' ? 'Continue payment' : `Pay online with ${clientMethodLabel(b.payment_method)}`} (₱{Number(b.service_price || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })})</span>
                                </button>
                              )}
                              {b.payment_status !== 'paid' && normalizeClientMethod(b.payment_method) === 'cash' && (
                                <div className="w-full sm:w-auto sm:flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl text-xs font-bold text-emerald-900 bg-emerald-50 border border-emerald-200 min-h-[44px]" role="note">
                                  <Banknote className="w-3.5 h-3.5 text-emerald-700 flex-shrink-0" />
                                  <span className="text-center leading-snug">Cash on Visit — pay at the counter</span>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => setRescheduleTarget(b)}
                                aria-label={`Reschedule booking ${String(b.id).padStart(5, '0')}`}
                                className="w-full sm:w-auto sm:flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition cursor-pointer border border-slate-200 min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400"
                              >
                                <RefreshCw className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" /> Reschedule
                              </button>
                              <button
                                type="button"
                                onClick={() => setCancelTarget(b)}
                                aria-label={`Cancel booking ${String(b.id).padStart(5, '0')}`}
                                className="w-full sm:w-auto sm:flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 transition cursor-pointer border border-red-200 min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400"
                              >
                                <XCircle className="w-3.5 h-3.5 flex-shrink-0" /> Cancel Appointment
                              </button>
                              {b.payment_status !== 'paid' && normalizeClientMethod(b.payment_method) === 'cash' && (
                                <button
                                  type="button"
                                  onClick={() => setPaymentTarget(b)}
                                  className="w-full text-[11px] font-semibold text-slate-400 hover:text-sky-700 transition cursor-pointer py-1.5 min-h-[36px]"
                                >
                                  Prefer GCash / Maya? <span className="underline underline-offset-2">Pay online instead</span>
                                </button>
                              )}
                            </div>
                          )}

                          {b.status === 'Completed' && (
                            <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                              <span className="text-xs text-slate-500 flex items-center gap-1">
                                <CheckCheck className="w-4 h-4 text-emerald-600" /> Completed and verified.
                              </span>
                              <button
                                type="button"
                                onClick={() => setShowWizard(true)}
                                aria-label="Book a new treatment"
                                className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-[#041e16] transition hover:brightness-110 hover:scale-[1.03] active:scale-95 cursor-pointer shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#bfa15f] min-h-[36px]"
                                style={{ background: 'linear-gradient(135deg,#bfa15f,#e8cc8a)' }}
                              >
                                Book Again
                              </button>
                            </div>
                          )}
                        </LuxuryCard>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* ── RIGHT COLUMN (1 Col) ──────────────────────────────────── */}
            <div className="space-y-6">

              {/* Assigned Specialist Card */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-emerald-800" /> My Assigned Specialist
                </h3>
                {assignedTherapistName ? (
                  <LuxuryCard className="p-6 flex flex-col items-center text-center space-y-4">
                    <div className="relative">
                      <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-[#bfa15f] shadow-md">
                        <img src="/therapist-hero.jpg" alt="Therapist" className="w-full h-full object-cover object-top" />
                      </div>
                      <div className="absolute bottom-0 right-0 w-4 h-4 bg-emerald-500 border-2 border-white rounded-full" />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-800 text-sm">{assignedTherapistName}</h4>
                      <p className="text-[10px] text-slate-400 font-semibold mt-0.5">Licensed Massage &amp; Bodywork Specialist</p>
                      <div className="flex justify-center items-center gap-1.5 mt-1.5">
                        <div className="flex gap-0.5">
                          {[...Array(5)].map((_, i) => (
                            <Star key={i} className="w-3 h-3 text-amber-400 fill-amber-400" />
                          ))}
                        </div>
                        <span className="text-[10px] font-bold text-slate-500">4.9 ★ (150+ reviews)</span>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-100 flex items-center gap-1">
                      ✦ Certified Cozy Blissful Expert
                    </span>
                  </LuxuryCard>
                ) : (
                  <LuxuryCard className="p-6 text-center space-y-3">
                    <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                      <UserCheck className="w-6 h-6" />
                    </div>
                    <p className="font-bold text-slate-700 text-sm">No Active Specialist Assigned</p>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Once reception confirms your booking and assigns your specialist, their verified profile will appear here.
                    </p>
                  </LuxuryCard>
                )}
              </div>

              {/* Specialist Connection Chat */}
              {assignedTherapistName && (
                <div className="space-y-3">
                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4 text-emerald-800" /> Specialist Connection Chat
                  </h3>
                  <LuxuryCard className="p-4 flex flex-col" style={{ height: '320px' }}>
                    <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 text-left no-scrollbar">
                      {chatMessages.map((msg, i) => {
                        const isClient = msg.sender === 'client';
                        return (
                          <div key={i} className={`flex flex-col ${isClient ? 'items-end' : 'items-start'}`}>
                            <div
                              className={`p-3 rounded-2xl text-[11px] leading-relaxed max-w-[85%] ${
                                isClient ? 'text-white' : 'text-slate-800 bg-slate-100'
                              }`}
                              style={
                                isClient
                                  ? {
                                      background: 'linear-gradient(135deg,#062c22,#0a3d30)',
                                      borderRadius: '16px 16px 2px 16px',
                                    }
                                  : {
                                      borderRadius: '16px 16px 16px 2px',
                                      border: '1px solid rgba(0,0,0,0.04)',
                                    }
                              }
                            >
                              {msg.text}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Quick Suggestions */}
                    <div className="flex gap-1.5 overflow-x-auto py-2 no-scrollbar text-[9px] font-bold text-slate-500">
                      {['Please prepare lavender oil', 'I will arrive 5 mins early', 'Focus on lower back'].map((quickText, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setChatInput(quickText)}
                          className="whitespace-nowrap px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200/80 transition cursor-pointer"
                        >
                          {quickText}
                        </button>
                      ))}
                    </div>

                    <form onSubmit={sendChatMessage} className="pt-2 border-t border-slate-100 flex gap-2">
                      <input
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={`Message ${assignedTherapistName.split(' ')[0]}...`}
                        className="flex-1 px-3 py-2 rounded-xl text-xs text-slate-800 bg-slate-50 border border-slate-200 placeholder-slate-400 outline-none focus:border-[#bfa15f]"
                      />
                      <button
                        type="submit"
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-[#041e16] bg-[#bfa15f] hover:brightness-110 transition-all cursor-pointer shadow-xs"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  </LuxuryCard>
                </div>
              )}

              {/* Salon Concierge Info */}
              <LuxuryCard className="p-5 space-y-3">
                <div className="flex items-center gap-2 text-slate-800 font-bold text-xs uppercase tracking-wider">
                  <Compass className="w-4 h-4 text-emerald-800" /> Salon Hours &amp; Concierge Desk
                </div>
                <div className="space-y-2 text-xs text-slate-600">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Daily Operating Hours:</span>
                    <span className="font-bold text-slate-800">9:00 AM – 9:00 PM</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Reception Concierge:</span>
                    <span className="font-bold text-emerald-800">7 Days a Week</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">On-Site Payment:</span>
                    <span className="font-bold text-slate-800">Cash, GCash, Maya, Card</span>
                  </div>
                </div>
                <div className="pt-2 border-t border-slate-100 flex items-center gap-2 text-[11px] text-slate-500">
                  <MapPin className="w-3.5 h-3.5 text-emerald-800 shrink-0" />
                  <span>Cozy Blissful Spa &amp; Salon Luxury Suite</span>
                </div>
              </LuxuryCard>

            </div>
          </div>
        )}
      </main>

      {/* ═══ BOOKING WIZARD MODAL ════════════════════════════════════════════ */}
      <AnimatePresence>
        {showWizard && (
          <BookingWizard
            data={data}
            initialDraft={pendingDraft}
            initialCartItems={cartItems}
            onClose={() => setShowWizard(false)}
            onSuccess={() => {
              fetchDashboardData();
              clearCart();
              try {
                localStorage.removeItem('cb_pending_booking_v1');
              } catch {}
              setPendingDraft(null);
              showToast('🎉 Booking registered! Reception desk is assigning your specialist.');
            }}
            onOpenPayment={(b) => setPaymentTarget(b)}
          />
        )}
      </AnimatePresence>

      {/* ═══ CANCEL MODAL ════════════════════════════════════════════════════ */}
      <AnimatePresence>
        {cancelTarget && (
          <CancelModal
            booking={cancelTarget}
            onClose={() => setCancelTarget(null)}
            onSuccess={(msg) => { fetchDashboardData(); showToast(msg, 'error'); }}
          />
        )}
      </AnimatePresence>

      {/* ═══ RESCHEDULE MODAL ═══════════════════════════════════════════════ */}
      <AnimatePresence>
        {rescheduleTarget && (
          <RescheduleModal
            booking={rescheduleTarget}
            onClose={() => setRescheduleTarget(null)}
            onSuccess={(msg) => { fetchDashboardData(); showToast(msg, 'success'); }}
          />
        )}
      </AnimatePresence>

      {/* ═══ PAYMENT MODAL (PayMongo) ════════════════════════════════════════ */}
      <AnimatePresence>
        {paymentTarget && (
          <PaymentModal
            appointment={paymentTarget}
            onClose={() => setPaymentTarget(null)}
            onPaid={() => {
              fetchDashboardData();
              showToast('This booking is already paid — nothing more to do.', 'success');
            }}
          />
        )}
      </AnimatePresence>

      {/* ═══ UNIFIED PROFILE + LOGOUT ══════════════════════════════════════ */}
      <ProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        user={user}
        role="client"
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
        message={`${user?.name || 'Guest'} — you will be signed out of the client portal.`}
        confirmLabel="Sign Out"
        tone="logout"
        busy={loggingOut}
        busyLabel="Signing out…"
      />

      {/* ═══ FOOTER ═════════════════════════════════════════════════════════ */}
      <footer className="mt-8 py-4 px-4 text-center text-xs text-slate-400 border-t border-slate-200/60 bg-white">
        <p>© {new Date().getFullYear()} Cozy Blissful Salon &amp; Spa • Luxury Sanctuary Specialist Experience</p>
      </footer>
    </div>
  );
};

export default ClientDashboard;
