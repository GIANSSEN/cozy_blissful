import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import AdminLayout from './AdminLayout';
import API from '../../api/axios';
import { resolveServiceImage, serviceTheme } from '../../lib/serviceImage';
import useImageStatus from '../../lib/useImageStatus';
import {
  Plus, Pencil, Trash2, X, Search, Clock, ShoppingBag, CheckCircle, AlertCircle,
  Gift, Eye, LayoutGrid, List, RefreshCw, Loader2, Pause, Play, CalendarDays,
  ImagePlus, Link2, Upload, ClipboardList,
} from 'lucide-react';
import { FEATURES } from '../../config/features';
import ComingSoon from '../../components/nav/ComingSoon';

/* ─── Constants (mirror AdminController::serviceRules / OfferController) ── */
const BASE_CATEGORIES = ['Massage Therapy', 'Spa & Facial', 'Nail Care', 'Beauty & Wellness'];
const NEW_CATEGORY = '__new__';
const SVC = { nameMin: 3, nameMax: 120, categoryMax: 60, priceMax: 1000000, durMin: 5, durMax: 720, imageMax: 2048, descMax: 1000 };
const OFFER = { nameMin: 3, nameMax: 120, descMin: 10, descMax: 500, discMin: 1, discMax: 90, minServices: 2, maxServices: 10 };
const IMAGE_LINK_RE = /^(https?:\/\/|\/|storage\/)/i;
const WEB_LINK_RE = /^https?:\/\/[^\s]+$/i;
// Mirrors ImageUploadController: JPG/PNG/WebP, ≤ 4 MB, ≥ 300×200 px.
const PHOTO = { maxBytes: 4 * 1024 * 1024, minW: 300, minH: 200, types: ['image/jpeg', 'image/png', 'image/webp'] };

const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmtDate = (ymd) => {
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
};
const firstErrors = (errs = {}) =>
  Object.fromEntries(Object.entries(errs).map(([k, v]) => [k.replace(/\.\d+$/, ''), Array.isArray(v) ? v[0] : String(v)]));

const normalizeService = (s) => ({
  ...s,
  name: s.name ?? '',
  category: s.category ?? '',
  price: Number(s.price ?? 0),
  duration: Number(s.duration ?? 0),
  image: s.image ?? '',
  description: s.description ?? '',
  status: s.status === 'inactive' ? 'inactive' : 'active',
});

/* ─── Small UI pieces ────────────────────────────────────────────────── */
const inputCls = (err) =>
  `w-full rounded-xl border bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:outline-none focus-visible:outline-none transition
   focus:ring-4 ${err ? 'border-red-500 focus:ring-red-500/15' : 'border-slate-300 dark:border-slate-700 focus:border-emerald-600 focus:ring-emerald-600/15'}`;
const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900';

const Field = ({ id, label, required, hint, error, children }) => (
  <div className="space-y-1.5">
    <div className="flex items-baseline justify-between gap-2">
      <label htmlFor={id} className="text-xs font-bold text-slate-700 dark:text-slate-300">
        {label}{required && <span className="text-red-500"> *</span>}
      </label>
      {hint && <span className="text-[11px] text-slate-500 dark:text-slate-400">{hint}</span>}
    </div>
    {children}
    {error && (
      <p id={`${id}-error`} role="alert" className="flex items-start gap-1 text-xs font-semibold text-red-600 dark:text-red-400">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{error}
      </p>
    )}
  </div>
);

const Switch = ({ checked, onChange, label, desc, disabled }) => (
  <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
    className={`flex w-full items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60 disabled:opacity-60 ${focusRing}`}>
    <span>
      <span className="block text-sm font-bold text-slate-800 dark:text-slate-100">{label}</span>
      {desc && <span className="block text-xs text-slate-500 dark:text-slate-400">{desc}</span>}
    </span>
    <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
    </span>
  </button>
);

const StatusBadge = ({ state }) => {
  const map = {
    active: ['Active', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'],
    inactive: ['Inactive', 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'],
    paused: ['Paused', 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'],
    scheduled: ['Starts soon', 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300'],
    expired: ['Expired', 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'],
  };
  const [label, cls] = map[state] || map.inactive;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${cls}`}>{label}</span>;
};

const CategoryChip = ({ category }) => (
  <span className="inline-block rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
    {category}
  </span>
);

const Btn = ({ tone = 'ghost', className = '', children, ...props }) => {
  const tones = {
    primary: 'bg-emerald-700 text-white hover:bg-emerald-800 shadow-sm',
    ghost: 'border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800',
    danger: 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10',
    solidDanger: 'bg-red-600 text-white hover:bg-red-700',
  };
  return (
    <button type="button" className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-bold transition disabled:opacity-50 disabled:cursor-not-allowed ${focusRing} ${tones[tone]} ${className}`} {...props}>
      {children}
    </button>
  );
};

const ServicePhoto = ({ src, category, alt = '', className = '' }) => {
  const url = resolveServiceImage(src);
  const { ref, src: imgSrc, status, onLoad, onError } = useImageStatus(url);
  const theme = serviceTheme(category);
  return (
    <div className={`relative overflow-hidden ${className}`} style={{ background: `linear-gradient(135deg, ${theme.from}, ${theme.to})` }}>
      {status !== 'error' && (
        <img ref={ref} src={imgSrc} alt={alt} loading="lazy" decoding="async" onLoad={onLoad} onError={onError}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${status === 'ok' ? 'opacity-100' : 'opacity-0'}`} />
      )}
      {status === 'error' && <div className="absolute inset-0 flex items-center justify-center select-none" aria-hidden="true">{theme.emoji}</div>}
    </div>
  );
};

/** Width/height of a local file, plus an object URL for the preview (caller revokes it). */
const readPhoto = (file) => new Promise((resolve) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight, url });
  img.onerror = () => resolve({ w: 0, h: 0, url });
  img.src = url;
});

/**
 * Upload a photo (click, drag & drop) or paste a web link.
 * The file is checked here first (type, size, dimensions) and again on the server.
 * `value` is what gets saved: "/storage/…" for uploads, or the pasted https:// link.
 */
const PhotoPicker = ({ id, value, onChange, folder, category, error, onUploadingChange }) => {
  const fileRef = useRef(null);
  const alive = useRef(true);
  const [preview, setPreview] = useState(null);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState('');
  const [dragging, setDragging] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => {
    onUploadingChange?.(uploading);
    // Closed mid-upload: never leave the parent form stuck in "uploading".
    return () => { if (uploading) onUploadingChange?.(false); };
  }, [uploading, onUploadingChange]);

  const upload = async (file) => {
    if (!file || uploading) return;
    setProblem('');
    if (!PHOTO.types.includes(file.type)) { setProblem('Use a JPG, PNG or WebP photo.'); return; }
    if (file.size > PHOTO.maxBytes) { setProblem(`This photo is ${(file.size / 1048576).toFixed(1)} MB. The limit is 4 MB.`); return; }
    const { w, h, url } = await readPhoto(file);
    if (!w || w < PHOTO.minW || h < PHOTO.minH) {
      URL.revokeObjectURL(url);
      setProblem(!w ? 'This file could not be opened as a photo.' : `This photo is ${w}×${h} px. Use at least ${PHOTO.minW}×${PHOTO.minH} px so it looks sharp.`);
      return;
    }
    setPreview(url);
    setProgress(0);
    setUploading(true);
    const body = new FormData();
    body.append('image', file);
    body.append('folder', folder);
    try {
      const res = await API.post('/admin/uploads/image', body, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000,
        onUploadProgress: (e) => { if (e.total) setProgress(Math.round((e.loaded / e.total) * 100)); },
      });
      if (alive.current) { onChange(res.data.url); setLinkOpen(false); }
    } catch (err) {
      if (!alive.current) return;
      const errs = err.response?.data?.errors || {};
      setProblem(errs.image?.[0] || errs.folder?.[0] || err.response?.data?.message
        || (err.response ? 'The photo could not be uploaded. Please try again.' : 'No connection — the photo was not uploaded.'));
    } finally {
      if (alive.current) { setUploading(false); setPreview(null); }
    }
  };

  const applyLink = () => {
    const v = link.trim();
    if (!WEB_LINK_RE.test(v)) { setProblem('Paste a full link that starts with https://'); return; }
    if (v.length > SVC.imageMax) { setProblem('That link is too long.'); return; }
    setProblem('');
    onChange(v);
    setLink('');
    setLinkOpen(false);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    upload(e.dataTransfer.files?.[0]);
  };
  const shown = preview || value;
  const message = problem || error;

  return (
    <div className="space-y-2"
      onDragOver={(e) => { e.preventDefault(); if (!uploading) setDragging(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
      onDrop={onDrop}>
      <input ref={fileRef} type="file" accept={PHOTO.types.join(',')} className="hidden" tabIndex={-1}
        onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />

      {shown ? (
        <div className={`relative overflow-hidden rounded-2xl border ${dragging ? 'border-emerald-500 ring-4 ring-emerald-500/20' : 'border-slate-200 dark:border-slate-700'}`}>
          <ServicePhoto src={shown} category={category} alt="Selected photo" className="aspect-[16/9] w-full text-4xl" />
          {uploading ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/55 text-white" role="status" aria-live="polite">
              <Loader2 className="h-6 w-6 animate-spin" />
              <span className="text-sm font-bold">Uploading… {progress}%</span>
              <span className="h-1.5 w-40 overflow-hidden rounded-full bg-white/25"><span className="block h-full rounded-full bg-white transition-all" style={{ width: `${progress}%` }} /></span>
            </div>
          ) : (
            <div className="absolute inset-x-0 bottom-0 flex justify-end gap-2 bg-gradient-to-t from-black/65 to-transparent p-3 pt-10">
              <button type="button" onClick={() => fileRef.current?.click()}
                className={`inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-1.5 text-xs font-bold text-slate-800 shadow hover:bg-white ${focusRing}`}>
                <Upload className="h-3.5 w-3.5" /> Replace
              </button>
              <button type="button" onClick={() => { setProblem(''); onChange(''); }}
                className={`inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-1.5 text-xs font-bold text-red-600 shadow hover:bg-white ${focusRing}`}>
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
          )}
        </div>
      ) : (
        <button id={id} type="button" onClick={() => fileRef.current?.click()} aria-describedby={message ? `${id}-error` : undefined}
          className={`flex w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition ${focusRing} ${dragging
            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/10'
            : message ? 'border-red-400 bg-red-50/40 dark:bg-red-500/5' : 'border-slate-300 bg-slate-50 hover:border-emerald-500 hover:bg-emerald-50/50 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:bg-emerald-500/5'}`}>
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-300"><ImagePlus className="h-5 w-5" /></span>
          <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{dragging ? 'Drop the photo here' : 'Click to upload a photo'}</span>
          <span className="text-xs text-slate-500 dark:text-slate-400">or drag it here · JPG, PNG or WebP · up to 4 MB</span>
        </button>
      )}

      {message && (
        <p id={`${id}-error`} role="alert" className="flex items-start gap-1 text-xs font-semibold text-red-600 dark:text-red-400">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{message}
        </p>
      )}

      {!shown && !uploading && (linkOpen ? (
        <div className="flex gap-2">
          <input type="url" inputMode="url" aria-label="Photo link" className={inputCls(false)} value={link} autoFocus maxLength={SVC.imageMax}
            placeholder="https://example.com/photo.jpg" onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLink(); } if (e.key === 'Escape') { e.stopPropagation(); setLinkOpen(false); } }} />
          <Btn tone="primary" onClick={applyLink} disabled={!link.trim()}>Use</Btn>
          <Btn onClick={() => { setLinkOpen(false); setLink(''); setProblem(''); }} aria-label="Cancel link">Cancel</Btn>
        </div>
      ) : (
        <button type="button" onClick={() => setLinkOpen(true)}
          className={`inline-flex items-center gap-1 rounded-md text-xs font-bold text-emerald-700 hover:underline dark:text-emerald-300 ${focusRing}`}>
          <Link2 className="h-3.5 w-3.5" /> Use a photo link instead
        </button>
      ))}
    </div>
  );
};

/**
 * One modal layout for every dialog: fixed header, ONE scrolling body, fixed footer.
 * Escape / backdrop close unless busy.
 */
const Modal = ({ title, subtitle, icon: Icon, onClose, busy = false, size = 'md', footer, children, labelId }) => {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape' && !busy) closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [busy]);
  const width = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' }[size];
  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/70 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <motion.div role="dialog" aria-modal="true" aria-labelledby={labelId}
        initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 40 }} transition={{ duration: 0.18 }}
        className={`flex max-h-[92dvh] w-full ${width} flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl dark:bg-slate-900 sm:rounded-3xl`}>
        {title && (
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-3">
              {Icon && <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"><Icon className="h-5 w-5" /></span>}
              <div className="min-w-0">
                <h2 id={labelId} className="truncate text-base font-black text-slate-900 dark:text-white">{title}</h2>
                {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
              </div>
            </div>
            <button type="button" onClick={onClose} disabled={busy} aria-label="Close"
              className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"><X className="h-5 w-5" /></button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/40">{footer}</div>}
      </motion.div>
    </div>
  );
};

const ConfirmDelete = ({ title, message, confirmLabel = 'Delete', busy, onConfirm, onClose }) => (
  <Modal size="sm" title={title} icon={Trash2} onClose={onClose} busy={busy} labelId="confirm-delete-title"
    footer={<>
      <Btn onClick={onClose} disabled={busy} className="flex-1">Cancel</Btn>
      <Btn tone="solidDanger" onClick={onConfirm} disabled={busy} className="flex-1">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}{busy ? 'Deleting…' : confirmLabel}
      </Btn>
    </>}>
    <p className="px-5 py-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{message}</p>
  </Modal>
);

const useToast = () => {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const show = useCallback((msg, type = 'success', ms = 3200) => {
    clearTimeout(timer.current);
    setToast({ msg, type });
    timer.current = setTimeout(() => setToast(null), ms);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const node = (
    <AnimatePresence>
      {toast && (
        <motion.div role="status" initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }}
          className={`fixed left-1/2 top-5 z-[130] flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold text-white shadow-2xl ${toast.type === 'error' ? 'bg-red-700' : 'bg-emerald-800'}`}>
          {toast.type === 'error' ? <AlertCircle className="h-4 w-4 shrink-0" /> : <CheckCircle className="h-4 w-4 shrink-0" />}
          <span>{toast.msg}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
  return [show, node];
};

/* ════════════════════════════════════════════════════════════════════
   SERVICES
════════════════════════════════════════════════════════════════════ */
const EMPTY_SERVICE = { name: '', category: 'Massage Therapy', newCategory: '', price: '', duration: '60', image: '', description: '', status: 'active' };

const ServicesTab = ({ onCountChange }) => {
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [filterCat, setFilterCat] = useState('All');
  const [filterStatus, setFilterStatus] = useState('All');
  const [viewMode, setViewMode] = useState('grid');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_SERVICE);
  const [initialForm, setInitialForm] = useState(EMPTY_SERVICE);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  const [viewItem, setViewItem] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [showToast, toastNode] = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await API.get('/admin/services');
      const list = Array.isArray(res.data) ? res.data : (res.data?.services || []);
      setServices(list.map(normalizeService));
    } catch (err) {
      setLoadError(err.response?.data?.message || 'The services could not be loaded. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!loading && !loadError) onCountChange?.(services.length); }, [services.length, loading, loadError, onCountChange]);

  const categoryOptions = useMemo(() => {
    const extra = services.map(s => s.category).filter(c => c && !BASE_CATEGORIES.includes(c));
    return [...BASE_CATEGORIES, ...Array.from(new Set(extra)).sort()];
  }, [services]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return services.filter(s =>
      (filterCat === 'All' || s.category === filterCat)
      && (filterStatus === 'All' || s.status === filterStatus)
      && (!q || s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)));
  }, [services, search, filterCat, filterStatus]);

  const stats = useMemo(() => {
    const total = services.length;
    const active = services.filter(s => s.status === 'active').length;
    const avg = (key) => (total ? Math.round(services.reduce((a, s) => a + s[key], 0) / total) : 0);
    return { total, active, avgPrice: avg('price'), avgDuration: avg('duration') };
  }, [services]);

  /* form */
  const openAdd = () => { setForm(EMPTY_SERVICE); setInitialForm(EMPTY_SERVICE); setErrors({}); setEditingId(null); setFormOpen(true); };
  const openEdit = (svc) => {
    const f = { ...EMPTY_SERVICE, ...svc, newCategory: '', price: String(svc.price), duration: String(svc.duration), image: svc.image || '', description: svc.description || '' };
    setForm(f); setInitialForm(f); setErrors({}); setEditingId(svc.id); setFormOpen(true);
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
  const closeForm = () => {
    if (saving) return;
    if ((dirty || photoBusy) && !window.confirm('Discard your unsaved changes?')) return;
    setFormOpen(false);
  };
  const setField = (key, value) => {
    setForm(f => ({ ...f, [key]: value }));
    setErrors(e => (e[key] || (key === 'newCategory' && e.category) ? { ...e, [key]: undefined, ...(key === 'newCategory' ? { category: undefined } : {}) } : e));
  };
  const categoryValue = form.category === NEW_CATEGORY ? form.newCategory.trim() : form.category;

  const validate = () => {
    const e = {};
    const name = form.name.trim();
    if (!name) e.name = 'Enter the service name.';
    else if (name.length < SVC.nameMin) e.name = `Use at least ${SVC.nameMin} characters.`;
    else if (name.length > SVC.nameMax) e.name = `Use at most ${SVC.nameMax} characters.`;
    else if (services.some(s => s.id !== editingId && s.name.trim().toLowerCase() === name.toLowerCase())) e.name = 'A service with this name already exists.';

    if (!categoryValue) e.category = form.category === NEW_CATEGORY ? 'Type the new category name.' : 'Choose a category.';
    else if (categoryValue.length > SVC.categoryMax) e.category = `Use at most ${SVC.categoryMax} characters.`;

    const price = Number(form.price);
    if (String(form.price).trim() === '' || Number.isNaN(price)) e.price = 'Enter the price.';
    else if (price < 0 || price > SVC.priceMax) e.price = 'The price must be between ₱0 and ₱1,000,000.';
    else if (!/^\d+(\.\d{1,2})?$/.test(String(form.price).trim())) e.price = 'Use at most 2 decimal places.';

    const duration = Number(form.duration);
    if (String(form.duration).trim() === '' || !Number.isInteger(duration)) e.duration = 'Enter whole minutes.';
    else if (duration < SVC.durMin || duration > SVC.durMax) e.duration = `Between ${SVC.durMin} and ${SVC.durMax} minutes.`;

    const image = form.image.trim();
    if (image.length > SVC.imageMax) e.image = `The link is too long (max ${SVC.imageMax} characters).`;
    else if (image && !IMAGE_LINK_RE.test(image)) e.image = 'Upload a photo or paste a link that starts with https://.';

    const desc = form.description.trim();
    if (!desc) e.description = 'Describe the treatment for clients.';
    else if (desc.length > SVC.descMax) e.description = `Use at most ${SVC.descMax} characters.`;
    return e;
  };

  const payloadOf = (f, category) => ({
    name: f.name.trim().replace(/\s+/g, ' '),
    category,
    price: Number(f.price),
    duration: Number(f.duration),
    image: f.image.trim() || null,
    description: f.description.trim(),
    status: f.status,
  });

  const save = async () => {
    if (saving || photoBusy) return;
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      document.getElementById(`svc-${Object.keys(e)[0]}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      const payload = payloadOf(form, categoryValue);
      const res = editingId ? await API.put(`/admin/services/${editingId}`, payload) : await API.post('/admin/services', payload);
      const saved = normalizeService(res.data?.service || { ...payload, id: editingId });
      setServices(prev => (editingId ? prev.map(s => (s.id === editingId ? saved : s)) : [saved, ...prev]));
      setViewItem(v => (v && v.id === saved.id ? saved : v));
      showToast(editingId ? `“${saved.name}” updated.` : `“${saved.name}” added to the catalog.`);
      setFormOpen(false);
    } catch (err) {
      if (err.response?.status === 422) {
        setErrors(firstErrors(err.response.data?.errors));
        showToast(err.response.data?.message || 'Please fix the highlighted fields.', 'error');
      } else {
        showToast(err.response?.data?.message || 'The service could not be saved. Please try again.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (svc, status) => {
    if (toggling) return;
    setToggling(true);
    try {
      const res = await API.put(`/admin/services/${svc.id}`, payloadOf({ ...svc, price: String(svc.price), duration: String(svc.duration), status }, svc.category));
      const saved = normalizeService(res.data?.service || { ...svc, status });
      setServices(prev => prev.map(s => (s.id === svc.id ? saved : s)));
      setViewItem(v => (v && v.id === svc.id ? saved : v));
      showToast(status === 'active' ? `“${svc.name}” can be booked again.` : `“${svc.name}” is hidden from new bookings.`);
    } catch (err) {
      const first = Object.values(firstErrors(err.response?.data?.errors))[0];
      showToast(first || err.response?.data?.message || 'The status could not be changed.', 'error');
    } finally {
      setToggling(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await API.delete(`/admin/services/${deleteTarget.id}`);
      if (res.data?.deactivated) {
        const updated = normalizeService(res.data.service || { ...deleteTarget, status: 'inactive' });
        setServices(prev => prev.map(s => (s.id === deleteTarget.id ? updated : s)));
        showToast('It has bookings, so it was set to Inactive instead of deleted.', 'success', 5000);
      } else {
        setServices(prev => prev.filter(s => s.id !== deleteTarget.id));
        showToast(`“${deleteTarget.name}” deleted.`);
      }
      setDeleteTarget(null);
      setViewItem(null);
    } catch (err) {
      showToast(err.response?.data?.message || 'The service could not be deleted. Please try again.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      {toastNode}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Services', stats.total, 'in the catalog'],
          ['Bookable', stats.active, `${stats.total - stats.active} inactive`],
          ['Average price', peso(stats.avgPrice), 'per treatment'],
          ['Average length', `${stats.avgDuration} min`, 'per treatment'],
        ].map(([label, value, sub]) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">{label}</p>
            <p className="mt-1 text-xl font-black text-slate-900 dark:text-white">{loading ? '…' : value}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{sub}</p>
          </div>
        ))}
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search services…"
              aria-label="Search services" className={`${inputCls(false)} pl-10`} />
          </div>
          <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} aria-label="Filter by status" className={`${inputCls(false)} sm:w-40`}>
            <option value="All">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <div className="flex items-center gap-2">
            <div className="flex rounded-xl border border-slate-200 p-1 dark:border-slate-700" role="group" aria-label="View">
              {[['grid', LayoutGrid, 'Cards'], ['table', List, 'Table']].map(([mode, Icon, label]) => (
                <button key={mode} type="button" onClick={() => setViewMode(mode)} aria-pressed={viewMode === mode} title={label}
                  className={`rounded-lg p-2 ${viewMode === mode ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'text-slate-500'}`}>
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
            <button type="button" onClick={load} disabled={loading} title="Refresh" aria-label="Refresh"
              className="rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <Btn tone="primary" onClick={openAdd} disabled={loading || !!loadError}><Plus className="h-4 w-4" /> Add service</Btn>
          </div>
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filter by category">
          {['All', ...categoryOptions].map(cat => (
            <button key={cat} type="button" onClick={() => setFilterCat(cat)} aria-pressed={filterCat === cat}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition ${filterCat === cat
                ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}`}>
              {cat === 'All' ? 'All categories' : cat}
            </button>
          ))}
        </div>
      </div>

      {loading && services.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-72 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />)}
        </div>
      ) : loadError ? (
        <div role="alert" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <AlertCircle className="mx-auto h-10 w-10 text-red-500" />
          <p className="font-bold text-slate-900 dark:text-white">Services could not be loaded</p>
          <p className="text-sm text-slate-500">{loadError}</p>
          <Btn tone="primary" onClick={load}><RefreshCw className="h-4 w-4" /> Try again</Btn>
        </div>
      ) : filtered.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <ShoppingBag className="mx-auto h-10 w-10 text-slate-300" />
          <p className="font-bold text-slate-900 dark:text-white">{services.length ? 'No service matches your filters' : 'No services yet'}</p>
          {services.length > 0
            ? <Btn onClick={() => { setSearch(''); setFilterCat('All'); setFilterStatus('All'); }}>Clear filters</Btn>
            : <Btn tone="primary" onClick={openAdd}><Plus className="h-4 w-4" /> Add the first service</Btn>}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map(svc => (
            <article key={svc.id} className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <button type="button" onClick={() => setViewItem(svc)} className="text-left" aria-label={`View ${svc.name}`}>
                <ServicePhoto src={svc.image} category={svc.category} alt="" className={`h-36 w-full text-3xl ${svc.status === 'inactive' ? 'grayscale opacity-70' : ''}`} />
              </button>
              <div className="flex flex-1 flex-col p-4">
                <div className="flex items-center justify-between gap-2">
                  <CategoryChip category={svc.category} />
                  <StatusBadge state={svc.status} />
                </div>
                <h3 className="mt-2 font-extrabold text-slate-900 dark:text-white">{svc.name}</h3>
                <p className="mt-1 line-clamp-2 flex-1 text-sm text-slate-500 dark:text-slate-400">{svc.description}</p>
                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                  <span className="flex items-center gap-1 text-sm text-slate-500"><Clock className="h-4 w-4" />{svc.duration} min</span>
                  <span className="text-lg font-black text-amber-700 dark:text-amber-400">{peso(svc.price)}</span>
                </div>
                <div className="mt-3 flex gap-2">
                  <Btn onClick={() => setViewItem(svc)} className="flex-1 !py-2"><Eye className="h-4 w-4" /> View</Btn>
                  <Btn onClick={() => openEdit(svc)} className="flex-1 !py-2"><Pencil className="h-4 w-4" /> Edit</Btn>
                  <Btn tone="danger" onClick={() => setDeleteTarget(svc)} aria-label={`Delete ${svc.name}`} className="!px-3 !py-2"><Trash2 className="h-4 w-4" /></Btn>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-bold text-slate-500 dark:bg-slate-950/40 dark:text-slate-400">
              <tr><th className="px-4 py-3">Service</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Length</th><th className="px-4 py-3">Price</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map(svc => (
                <tr key={svc.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <ServicePhoto src={svc.image} category={svc.category} className={`h-11 w-11 shrink-0 rounded-xl text-lg ${svc.status === 'inactive' ? 'grayscale opacity-70' : ''}`} />
                      <span className="font-bold text-slate-900 dark:text-white">{svc.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3"><CategoryChip category={svc.category} /></td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{svc.duration} min</td>
                  <td className="px-4 py-3 font-black text-amber-700 dark:text-amber-400">{peso(svc.price)}</td>
                  <td className="px-4 py-3"><StatusBadge state={svc.status} /></td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button type="button" onClick={() => setViewItem(svc)} aria-label={`View ${svc.name}`} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"><Eye className="h-4 w-4" /></button>
                      <button type="button" onClick={() => openEdit(svc)} aria-label={`Edit ${svc.name}`} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"><Pencil className="h-4 w-4" /></button>
                      <button type="button" onClick={() => setDeleteTarget(svc)} aria-label={`Delete ${svc.name}`} className="rounded-lg p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Service details ── */}
      <AnimatePresence>
        {viewItem && (
          <Modal size="md" onClose={() => setViewItem(null)} labelId="svc-view-title"
            footer={<>
              <Btn tone="danger" onClick={() => setDeleteTarget(viewItem)}><Trash2 className="h-4 w-4" /> Delete</Btn>
              <div className="flex-1" />
              <Btn onClick={() => setViewItem(null)}>Close</Btn>
              <Btn tone="primary" onClick={() => { const s = viewItem; setViewItem(null); openEdit(s); }}><Pencil className="h-4 w-4" /> Edit</Btn>
            </>}>
            <div className="relative">
              <ServicePhoto src={viewItem.image} category={viewItem.category} alt={viewItem.name} className="h-44 w-full text-5xl sm:h-52" />
              <button type="button" onClick={() => setViewItem(null)} aria-label="Close"
                className="absolute right-3 top-3 rounded-full bg-black/50 p-2 text-white backdrop-blur hover:bg-black/70"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-center gap-2"><CategoryChip category={viewItem.category} /><StatusBadge state={viewItem.status} /></div>
              <h2 id="svc-view-title" className="text-xl font-black text-slate-900 dark:text-white">{viewItem.name}</h2>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/60">
                  <p className="text-xs font-bold text-slate-500">Price</p>
                  <p className="text-lg font-black text-amber-700 dark:text-amber-400">{peso(viewItem.price)}</p>
                </div>
                <div className="rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/60">
                  <p className="text-xs font-bold text-slate-500">Length</p>
                  <p className="text-lg font-black text-slate-900 dark:text-white">{viewItem.duration} minutes</p>
                </div>
              </div>
              <div>
                <p className="mb-1 text-xs font-bold text-slate-500">What clients see</p>
                <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-slate-300">{viewItem.description}</p>
              </div>
              <Switch checked={viewItem.status === 'active'} disabled={toggling}
                onChange={(on) => setStatus(viewItem, on ? 'active' : 'inactive')}
                label={viewItem.status === 'active' ? 'Bookable' : 'Hidden from booking'}
                desc={viewItem.status === 'active' ? 'Clients can book this service.' : 'Clients cannot book it. Existing bookings are not affected.'} />
            </div>
          </Modal>
        )}
      </AnimatePresence>

      {/* ── Add / edit service ── */}
      <AnimatePresence>
        {formOpen && (
          <Modal size="md" icon={ShoppingBag} labelId="svc-form-title" busy={saving} onClose={closeForm}
            title={editingId ? 'Edit service' : 'Add a service'}
            subtitle={editingId ? 'Changes apply to new bookings.' : 'It appears in the booking catalog when it is bookable.'}
            footer={<>
              <p className="min-w-0 flex-1 text-xs text-slate-500 dark:text-slate-400">
                {photoBusy ? 'Wait for the photo to finish uploading.' : <><span className="text-red-500">*</span> Required</>}
              </p>
              <Btn onClick={closeForm} disabled={saving}>Cancel</Btn>
              <Btn tone="primary" onClick={save} disabled={saving || photoBusy || (editingId && !dirty)}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}{saving ? 'Saving…' : editingId ? 'Save changes' : 'Add service'}
              </Btn>
            </>}>
            <form className="space-y-5 p-5" onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
              <Field id="svc-image" label="Photo" hint="Optional — shown on the booking page">
                <PhotoPicker id="svc-image" folder="services" value={form.image} category={categoryValue} error={errors.image}
                  onChange={(url) => setField('image', url)} onUploadingChange={setPhotoBusy} />
              </Field>

              <Field id="svc-name" label="Service name" required error={errors.name} hint={`${form.name.trim().length}/${SVC.nameMax}`}>
                <input id="svc-name" className={inputCls(errors.name)} value={form.name} maxLength={SVC.nameMax} autoFocus
                  placeholder="e.g. Hot Stone Massage" onChange={e => setField('name', e.target.value)} aria-invalid={!!errors.name} />
              </Field>

              <Field id="svc-category" label="Category" required error={errors.category}>
                <select id="svc-category" className={inputCls(errors.category)} value={form.category} onChange={e => setField('category', e.target.value)}>
                  {(categoryOptions.includes(form.category) || form.category === NEW_CATEGORY ? categoryOptions : [...categoryOptions, form.category]).map(c => <option key={c} value={c}>{c}</option>)}
                  <option value={NEW_CATEGORY}>+ New category…</option>
                </select>
                {form.category === NEW_CATEGORY && (
                  <input aria-label="New category name" className={`${inputCls(errors.category)} mt-2`} value={form.newCategory} maxLength={SVC.categoryMax}
                    placeholder="e.g. Hair Care" onChange={e => setField('newCategory', e.target.value)} autoFocus />
                )}
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field id="svc-price" label="Price" required error={errors.price}>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-500">₱</span>
                    <input id="svc-price" className={`${inputCls(errors.price)} pl-8`} inputMode="decimal" value={form.price} placeholder="750"
                      onChange={e => setField('price', e.target.value.replace(/[^\d.]/g, ''))} aria-invalid={!!errors.price} />
                  </div>
                </Field>
                <Field id="svc-duration" label="Length" required error={errors.duration} hint="minutes">
                  <input id="svc-duration" className={inputCls(errors.duration)} inputMode="numeric" value={form.duration} placeholder="60"
                    onChange={e => setField('duration', e.target.value.replace(/\D/g, ''))} aria-invalid={!!errors.duration} />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {[30, 45, 60, 90, 120].map(m => (
                      <button key={m} type="button" onClick={() => setField('duration', String(m))} aria-pressed={form.duration === String(m)} aria-label={`${m} minutes`}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${focusRing} ${form.duration === String(m) ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}`}>{m}</button>
                    ))}
                  </div>
                </Field>
              </div>

              <Field id="svc-description" label="Description" required error={errors.description} hint={`${form.description.length}/${SVC.descMax}`}>
                <textarea id="svc-description" rows={4} className={`${inputCls(errors.description)} resize-y`} value={form.description} maxLength={SVC.descMax}
                  placeholder="What the treatment includes and how it helps — clients read this when booking."
                  onChange={e => setField('description', e.target.value)} aria-invalid={!!errors.description} />
              </Field>

              <Switch checked={form.status === 'active'} onChange={(on) => setField('status', on ? 'active' : 'inactive')}
                label="Bookable" desc={form.status === 'active' ? 'Clients can book this service.' : 'Hidden from clients until you turn it on.'} />
            </form>
          </Modal>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleteTarget && (
          <ConfirmDelete title={`Delete “${deleteTarget.name}”?`} busy={deleting} onConfirm={remove} onClose={() => !deleting && setDeleteTarget(null)}
            message="If this service already has bookings it is set to Inactive instead, so booking history and receipts stay complete. Otherwise it is removed permanently." />
        )}
      </AnimatePresence>
    </div>
  );
};

/* ════════════════════════════════════════════════════════════════════
   OFFERS (bundles) — saved on the server
════════════════════════════════════════════════════════════════════ */
const EMPTY_OFFER = { name: '', description: '', image: '', service_ids: [], discount_percent: '10', valid_from: '', valid_to: '', status: 'active' };

const OffersTab = ({ onCountChange }) => {
  const [offers, setOffers] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [filterState, setFilterState] = useState('All');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_OFFER);
  const [initialForm, setInitialForm] = useState(EMPTY_OFFER);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [svcSearch, setSvcSearch] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [showToast, toastNode] = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [o, s] = await Promise.all([API.get('/admin/offers'), API.get('/admin/services')]);
      setOffers(o.data?.offers || []);
      const list = Array.isArray(s.data) ? s.data : (s.data?.services || []);
      setCatalog(list.map(normalizeService));
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Offers could not be loaded. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!loading && !loadError) onCountChange?.(offers.length); }, [offers.length, loading, loadError, onCountChange]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return offers.filter(o => (filterState === 'All' || o.state === filterState)
      && (!q || o.name.toLowerCase().includes(q) || o.description.toLowerCase().includes(q) || o.services.some(s => s.name.toLowerCase().includes(q))));
  }, [offers, search, filterState]);

  /* form helpers */
  // Services already in the offer being edited stay listed even if they were made inactive since.
  const originalIds = useMemo(() => new Set(editingId ? initialForm.service_ids : []), [editingId, initialForm.service_ids]);
  const selectable = useMemo(() => {
    const q = svcSearch.toLowerCase().trim();
    return catalog
      .filter(s => s.status === 'active' || form.service_ids.includes(s.id) || originalIds.has(s.id))
      .filter(s => !q || s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q))
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }, [catalog, svcSearch, form.service_ids, originalIds]);

  const chosen = useMemo(() => catalog.filter(s => form.service_ids.includes(s.id)), [catalog, form.service_ids]);
  const original = chosen.reduce((a, s) => a + s.price, 0);
  const disc = Number(form.discount_percent);
  const discOk = Number.isInteger(disc) && disc >= OFFER.discMin && disc <= OFFER.discMax;
  const bundle = discOk ? Math.round(original * (100 - disc)) / 100 : null;
  const totalMinutes = chosen.reduce((a, s) => a + s.duration, 0);

  const setField = (key, value) => {
    setForm(f => ({ ...f, [key]: value }));
    setErrors(e => (e[key] ? { ...e, [key]: undefined } : e));
  };
  const toggleService = (id) => setField('service_ids', form.service_ids.includes(id) ? form.service_ids.filter(x => x !== id) : [...form.service_ids, id]);

  const openAdd = () => {
    const f = { ...EMPTY_OFFER, valid_from: todayStr() };
    setForm(f); setInitialForm(f); setErrors({}); setEditingId(null); setSvcSearch(''); setFormOpen(true);
  };
  const openEdit = (o) => {
    const f = { name: o.name, description: o.description, image: o.image || '', service_ids: o.services.map(s => s.id), discount_percent: String(o.discount_percent), valid_from: o.valid_from, valid_to: o.valid_to, status: o.status };
    setForm(f); setInitialForm(f); setErrors({}); setEditingId(o.id); setSvcSearch(''); setFormOpen(true);
  };
  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
  const closeForm = () => {
    if (saving) return;
    if ((dirty || photoBusy) && !window.confirm('Discard your unsaved changes?')) return;
    setFormOpen(false);
  };

  const validate = () => {
    const e = {};
    const name = form.name.trim();
    if (!name) e.name = 'Enter the offer name.';
    else if (name.length < OFFER.nameMin || name.length > OFFER.nameMax) e.name = `Use ${OFFER.nameMin}–${OFFER.nameMax} characters.`;
    else if (offers.some(o => o.id !== editingId && o.name.toLowerCase() === name.toLowerCase())) e.name = 'An offer with this name already exists.';
    const desc = form.description.trim();
    if (desc.length < OFFER.descMin) e.description = `Describe the offer in at least ${OFFER.descMin} characters.`;
    else if (desc.length > OFFER.descMax) e.description = `Use at most ${OFFER.descMax} characters.`;
    if (form.image && !IMAGE_LINK_RE.test(form.image)) e.image = 'Upload a photo or paste a link that starts with https://.';
    if (form.service_ids.length < OFFER.minServices) e.service_ids = 'Choose at least 2 services.';
    else if (form.service_ids.length > OFFER.maxServices) e.service_ids = 'Choose at most 10 services.';
    if (!discOk) e.discount_percent = `Enter a whole number from ${OFFER.discMin} to ${OFFER.discMax}.`;
    const today = todayStr();
    if (!form.valid_from) e.valid_from = 'Choose the start date.';
    else if (!editingId && form.valid_from < today) e.valid_from = 'The start date cannot be in the past.';
    if (!form.valid_to) e.valid_to = 'Choose the end date.';
    else if (form.valid_to < today) e.valid_to = 'The end date cannot be in the past.';
    else if (form.valid_from && form.valid_to < form.valid_from) e.valid_to = 'The end date must be on or after the start date.';
    return e;
  };

  const save = async () => {
    if (saving || photoBusy) return;
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      document.getElementById(`offer-${Object.keys(e)[0]}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      const payload = { ...form, name: form.name.trim().replace(/\s+/g, ' '), description: form.description.trim(), image: form.image || null, discount_percent: disc };
      const res = editingId ? await API.put(`/admin/offers/${editingId}`, payload) : await API.post('/admin/offers', payload);
      const saved = res.data.offer;
      setOffers(prev => (editingId ? prev.map(o => (o.id === editingId ? saved : o)) : [saved, ...prev]));
      showToast(res.data.message || 'Offer saved.');
      setFormOpen(false);
    } catch (err) {
      if (err.response?.status === 422) {
        setErrors(firstErrors(err.response.data?.errors));
        showToast(err.response.data?.message || 'Please fix the highlighted fields.', 'error');
      } else {
        showToast(err.response?.data?.message || 'The offer could not be saved. Please try again.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (o) => {
    if (busyId) return;
    setBusyId(o.id);
    try {
      const res = await API.post(`/admin/offers/${o.id}/toggle-status`);
      setOffers(prev => prev.map(x => (x.id === o.id ? res.data.offer : x)));
      showToast(res.data.message);
    } catch (err) {
      showToast(err.response?.data?.message || 'The offer could not be updated.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await API.delete(`/admin/offers/${deleteTarget.id}`);
      setOffers(prev => prev.filter(o => o.id !== deleteTarget.id));
      showToast(res.data?.message || 'Offer deleted.');
      setDeleteTarget(null);
    } catch (err) {
      showToast(err.response?.data?.message || 'The offer could not be deleted.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      {toastNode}

      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search offers or included services…"
            aria-label="Search offers" className={`${inputCls(false)} pl-10`} />
        </div>
        <select value={filterState} onChange={e => setFilterState(e.target.value)} aria-label="Filter offers" className={`${inputCls(false)} sm:w-44`}>
          <option value="All">All offers</option>
          <option value="active">Active now</option>
          <option value="scheduled">Starts soon</option>
          <option value="expired">Expired</option>
          <option value="inactive">Paused</option>
        </select>
        <Btn tone="primary" onClick={openAdd} disabled={loading || !!loadError}><Plus className="h-4 w-4" /> Create offer</Btn>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-56 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />)}
        </div>
      ) : loadError ? (
        <div role="alert" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <AlertCircle className="mx-auto h-10 w-10 text-red-500" />
          <p className="text-sm text-slate-500">{loadError}</p>
          <Btn tone="primary" onClick={load}><RefreshCw className="h-4 w-4" /> Try again</Btn>
        </div>
      ) : filtered.length === 0 ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <Gift className="mx-auto h-10 w-10 text-slate-300" />
          <p className="font-bold text-slate-900 dark:text-white">{offers.length ? 'No offer matches your filters' : 'No offers yet'}</p>
          <p className="text-sm text-slate-500">Bundle two or more services at a discount.</p>
          {!offers.length && <Btn tone="primary" onClick={openAdd}><Plus className="h-4 w-4" /> Create the first offer</Btn>}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {filtered.map(o => (
            <article key={o.id} className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              {o.image && <ServicePhoto src={o.image} category={o.services[0]?.category} alt="" className={`h-36 w-full text-3xl ${o.state === 'active' ? '' : 'grayscale opacity-70'}`} />}
              <div className="flex flex-1 flex-col p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-black text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{o.discount_percent}% off</span>
                <StatusBadge state={o.state === 'inactive' ? 'paused' : o.state} />
              </div>
              <h3 className="mt-2 text-lg font-black text-slate-900 dark:text-white">{o.name}</h3>
              <p className="mt-1 line-clamp-2 text-sm text-slate-500 dark:text-slate-400">{o.description}</p>
              <ul className="mt-3 space-y-1 text-sm">
                {o.services.map(s => (
                  <li key={s.id} className="flex justify-between gap-2 text-slate-700 dark:text-slate-300">
                    <span className="truncate">{s.name}{s.status !== 'active' && <span className="ml-1 text-xs text-amber-600">(inactive)</span>}</span>
                    <span className="shrink-0 text-slate-500">{peso(s.price)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-4">
                <div className="flex items-end justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                  <span className="flex items-center gap-1 text-xs text-slate-500"><CalendarDays className="h-3.5 w-3.5" />{fmtDate(o.valid_from)} – {fmtDate(o.valid_to)}</span>
                  <span className="text-right">
                    <span className="block text-xs text-slate-400 line-through">{peso(o.original_price)}</span>
                    <span className="text-xl font-black text-amber-700 dark:text-amber-400">{peso(o.bundle_price)}</span>
                  </span>
                </div>
                <div className="mt-3 flex gap-2">
                  <Btn onClick={() => openEdit(o)} className="flex-1 !py-2"><Pencil className="h-4 w-4" /> Edit</Btn>
                  <Btn onClick={() => toggle(o)} disabled={busyId === o.id} className="flex-1 !py-2">
                    {busyId === o.id ? <Loader2 className="h-4 w-4 animate-spin" /> : o.status === 'active' ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    {o.status === 'active' ? 'Pause' : 'Activate'}
                  </Btn>
                  <Btn tone="danger" onClick={() => setDeleteTarget(o)} aria-label={`Delete ${o.name}`} className="!px-3 !py-2"><Trash2 className="h-4 w-4" /></Btn>
                </div>
              </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <AnimatePresence>
        {formOpen && (
          <Modal size="lg" icon={Gift} labelId="offer-form-title" busy={saving} onClose={closeForm}
            title={editingId ? 'Edit offer' : 'Create an offer'}
            subtitle="Bundle services at a discount. The price follows the current service prices."
            footer={<>
              <div className="min-w-0 flex-1 text-sm">
                {photoBusy ? <span className="text-slate-500">Wait for the photo to finish uploading.</span> : chosen.length >= 2 && bundle !== null
                  ? <span className="font-bold text-slate-700 dark:text-slate-200">Bundle price: <span className="text-amber-700 dark:text-amber-400">{peso(bundle)}</span></span>
                  : <span className="text-slate-500">Choose 2+ services and a discount.</span>}
              </div>
              <Btn onClick={closeForm} disabled={saving}>Cancel</Btn>
              <Btn tone="primary" onClick={save} disabled={saving || photoBusy || (editingId && !dirty)}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}{saving ? 'Saving…' : editingId ? 'Save changes' : 'Create offer'}
              </Btn>
            </>}>
            <form className="space-y-5 p-5" onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
              <Field id="offer-image" label="Banner photo" hint="Optional — makes the offer stand out">
                <PhotoPicker id="offer-image" folder="offers" value={form.image} category={chosen[0]?.category} error={errors.image}
                  onChange={(url) => setField('image', url)} onUploadingChange={setPhotoBusy} />
              </Field>

              <Field id="offer-name" label="Offer name" required error={errors.name}>
                <input id="offer-name" className={inputCls(errors.name)} value={form.name} maxLength={OFFER.nameMax} autoFocus
                  placeholder="e.g. Relax & Glow Bundle" onChange={e => setField('name', e.target.value)} />
              </Field>
              <Field id="offer-description" label="Description" required error={errors.description} hint={`${form.description.length}/${OFFER.descMax}`}>
                <textarea id="offer-description" rows={2} className={`${inputCls(errors.description)} resize-y`} value={form.description} maxLength={OFFER.descMax}
                  placeholder="What the client gets and why it is a good deal." onChange={e => setField('description', e.target.value)} />
              </Field>

              <Field id="offer-service_ids" label="Services in the bundle" required error={errors.service_ids} hint={`${form.service_ids.length} selected · 2–10`}>
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700">
                  <div className="border-b border-slate-200 p-2 dark:border-slate-700">
                    <input id="offer-service_ids" type="search" value={svcSearch} onChange={e => setSvcSearch(e.target.value)} placeholder="Search services…"
                      className="w-full rounded-lg bg-slate-50 px-3 py-2 text-sm outline-none focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-emerald-600/30 dark:bg-slate-800 dark:text-white" />
                  </div>
                  <div className="max-h-56 overflow-y-auto p-1.5">
                    {selectable.length === 0 && <p className="p-3 text-sm text-slate-500">No active service matches.</p>}
                    {selectable.map(s => {
                      const on = form.service_ids.includes(s.id);
                      return (
                        <label key={s.id} className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ${on ? 'bg-emerald-50 dark:bg-emerald-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}>
                          <input type="checkbox" checked={on} onChange={() => toggleService(s.id)} className="h-4 w-4 accent-emerald-700" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-slate-800 dark:text-slate-100">{s.name}</span>
                            <span className="block text-xs text-slate-500">{s.category} · {s.duration} min{s.status !== 'active' && ' · inactive'}</span>
                          </span>
                          <span className="text-sm font-bold text-slate-600 dark:text-slate-300">{peso(s.price)}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[160px_1fr]">
                <Field id="offer-discount_percent" label="Discount" required error={errors.discount_percent}>
                  <div className="relative">
                    <input id="offer-discount_percent" className={`${inputCls(errors.discount_percent)} pr-9`} inputMode="numeric" value={form.discount_percent}
                      onChange={e => setField('discount_percent', e.target.value.replace(/\D/g, '').slice(0, 2))} />
                    <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-500">%</span>
                  </div>
                </Field>
                <div className="rounded-2xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60" aria-live="polite">
                  <div className="flex justify-between text-slate-600 dark:text-slate-300"><span>Regular total ({chosen.length} services · {totalMinutes} min)</span><span>{peso(original)}</span></div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-300"><span>Discount</span><span>{discOk ? `− ${peso(original - bundle)}` : '—'}</span></div>
                  <div className="mt-1 flex justify-between border-t border-slate-200 pt-1 font-black text-slate-900 dark:border-slate-700 dark:text-white"><span>Client pays</span><span>{bundle !== null ? peso(bundle) : '—'}</span></div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field id="offer-valid_from" label="Starts on" required error={errors.valid_from}>
                  <input id="offer-valid_from" type="date" className={inputCls(errors.valid_from)} value={form.valid_from}
                    min={editingId ? undefined : todayStr()} onChange={e => setField('valid_from', e.target.value)} />
                </Field>
                <Field id="offer-valid_to" label="Ends on" required error={errors.valid_to}>
                  <input id="offer-valid_to" type="date" className={inputCls(errors.valid_to)} value={form.valid_to}
                    min={form.valid_from || todayStr()} onChange={e => setField('valid_to', e.target.value)} />
                </Field>
              </div>

              <Switch checked={form.status === 'active'} onChange={(on) => setField('status', on ? 'active' : 'inactive')}
                label="Active" desc="Turn off to pause the offer without deleting it." />
            </form>
          </Modal>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleteTarget && (
          <ConfirmDelete title={`Delete “${deleteTarget.name}”?`} busy={deleting} onConfirm={remove} onClose={() => !deleting && setDeleteTarget(null)}
            message="The offer is removed permanently. The services themselves are not changed. To stop it for now, use Pause instead." />
        )}
      </AnimatePresence>
    </div>
  );
};

/* ════════════════════════════════════════════════════════════════════
   PAGE
════════════════════════════════════════════════════════════════════ */
const AdminServices = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab = requestedTab === 'offers' ? 'offers'
    : (requestedTab === 'recipes' && FEATURES.inventory) ? 'recipes'
    : 'services';
  const [serviceCount, setServiceCount] = useState(null);
  const [offerCount, setOfferCount] = useState(null);

  const TABS = [
    { key: 'services', label: 'Services', icon: ShoppingBag, count: serviceCount },
    { key: 'offers', label: 'Offers', icon: Gift, count: offerCount },
    // Behind VITE_FEATURE_INVENTORY — not rendered at all while the flag is off.
    ...(FEATURES.inventory ? [{ key: 'recipes', label: 'Service Recipes', icon: ClipboardList, count: null }] : []),
  ];

  return (
    <AdminLayout title="Services" subtitle="Treatments, prices and bundle offers" icon={ShoppingBag}>
      <div className="space-y-5 pb-8">
        <div role="tablist" aria-label="Service maintenance" className="inline-flex gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900">
          {TABS.map(tb => {
            const active = activeTab === tb.key;
            return (
              <button key={tb.key} role="tab" aria-selected={active} type="button" onClick={() => setSearchParams({ tab: tb.key })}
                className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${active ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
                <tb.icon className="h-4 w-4" />{tb.label}
                {tb.count !== null && <span className={`rounded-full px-2 text-xs ${active ? 'bg-white/20' : 'bg-slate-100 dark:bg-slate-800'}`}>{tb.count}</span>}
              </button>
            );
          })}
        </div>
        {activeTab === 'services' && <ServicesTab onCountChange={setServiceCount} />}
        {activeTab === 'offers' && <OffersTab onCountChange={setOfferCount} />}
        {activeTab === 'recipes' && (
          <ComingSoon
            embedded
            title="Service Recipes"
            description="The products each service uses, so stock is deducted automatically when a session is completed."
            points={['Products and quantity per service', 'Auto-deduct from Inventory on completion', 'Feeds the Inventory usage report']}
          />
        )}
      </div>
    </AdminLayout>
  );
};

export default AdminServices;
