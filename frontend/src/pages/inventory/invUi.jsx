import React, { useEffect, useId, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { X, Search, ChevronLeft, ChevronRight, Loader2, Inbox } from 'lucide-react';
import ModalShell from '../../components/ui/ModalShell';
import { STATUS_META } from './invShared';

/* Building blocks shared by the inventory screens. Tailwind only, light + dark. */

export const cardCls = 'rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';

export const inputCls =
  'w-full min-h-11 lg:min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 ' +
  'focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/25 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 ' +
  'dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/25 dark:disabled:bg-slate-800';

export const invalidCls = ' border-red-500 focus:border-red-600 focus:ring-red-600/25 dark:border-red-500';

const BTN = {
  primary: 'bg-emerald-800 text-white hover:bg-emerald-900 dark:bg-emerald-600 dark:hover:bg-emerald-500',
  secondary: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
  danger: 'bg-red-700 text-white hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-500',
  ghost: 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
  subtle: 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/60',
};

export function Btn({ variant = 'primary', size = 'md', busy = false, icon: Icon, children, className = '', disabled, ...rest }) {
  const sz = size === 'sm' ? 'min-h-9 max-lg:min-h-11 px-3 text-xs' : 'min-h-11 lg:min-h-10 px-4 text-sm';
  return (
    <button
      type="button"
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 dark:focus-visible:ring-emerald-400 dark:focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none ${sz} ${BTN[variant]} ${className}`}
      {...rest}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : Icon ? <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function Badge({ status, label, className = '' }) {
  const meta = STATUS_META[status] || STATUS_META.draft;
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ring-inset ${meta.cls} ${className}`}>
      {label || meta.label}
    </span>
  );
}

const KPI_TONES = {
  neutral: 'text-slate-900 dark:text-white',
  warn: 'text-amber-800 dark:text-amber-300',
  danger: 'text-red-700 dark:text-red-300',
  orange: 'text-orange-800 dark:text-orange-300',
  good: 'text-emerald-800 dark:text-emerald-300',
};

export function Kpi({ icon: Icon, label, value, tone = 'neutral', hint, onClick, active = false, loading = false }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-pressed={onClick ? active : undefined}
      className={`${cardCls} min-w-0 p-3 sm:p-4 text-left ${onClick ? 'transition hover:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 dark:hover:border-emerald-500' : ''} ${active ? 'border-emerald-700 ring-2 ring-emerald-700/20 dark:border-emerald-500' : ''}`}
    >
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
        {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
        <span className="truncate">{label}</span>
      </div>
      {loading
        ? <div className="mt-2 h-7 w-16 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        : <div className={`mt-1 truncate text-xl sm:text-2xl font-black tabular-nums ${KPI_TONES[tone]}`}>{value}</div>}
      {hint && <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{hint}</div>}
    </Tag>
  );
}

export function Field({ label, hint, error, required = false, children, className = '' }) {
  const id = useId();
  const child = React.isValidElement(children)
    ? React.cloneElement(children, {
        id: children.props.id || id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error ? `${id}-err` : hint ? `${id}-hint` : undefined,
      })
    : children;
  return (
    <div className={`min-w-0 ${className}`}>
      {label && (
        <label htmlFor={children?.props?.id || id} className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
          {label}{required && <span className="text-red-700 dark:text-red-400" aria-hidden="true"> *</span>}
        </label>
      )}
      {child}
      {error
        ? <p id={`${id}-err`} role="alert" className="mt-1 text-xs font-semibold text-red-700 dark:text-red-400">{error}</p>
        : hint && <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', label = 'Search', className = '' }) {
  return (
    <div className={`relative min-w-0 ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${inputCls} pl-9 [&::-webkit-search-cancel-button]:hidden`}
      />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Clear search"
          className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function Select({ value, onChange, options, label, className = '', ...rest }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={`${inputCls} pr-8 ${className}`} {...rest}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, text, action }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      <p className="font-bold text-slate-900 dark:text-white">{title}</p>
      {text && <p className="max-w-sm text-sm text-slate-600 dark:text-slate-400">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 6, cols = 6 }) {
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 px-4 py-4">
          {Array.from({ length: cols }).map((__, c) => (
            <div key={c} className={`h-4 animate-pulse rounded bg-slate-200 dark:bg-slate-800 ${c === 1 ? 'flex-[2]' : 'flex-1'}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function Pagination({ meta, onPage }) {
  if (!meta || meta.last_page <= 1) return null;
  const { current_page: page, last_page: last, total, per_page: per } = meta;
  const from = (page - 1) * per + 1;
  const to = Math.min(page * per, total);
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-sm dark:border-slate-800">
      <span className="text-slate-600 dark:text-slate-400">{from}–{to} of {total}</span>
      <div className="flex items-center gap-1">
        <Btn variant="secondary" size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">Prev</Btn>
        <span className="px-2 tabular-nums text-slate-700 dark:text-slate-300">{page} / {last}</span>
        <Btn variant="secondary" size="sm" disabled={page >= last} onClick={() => onPage(page + 1)} aria-label="Next page">Next<ChevronRight className="h-4 w-4" aria-hidden="true" /></Btn>
      </div>
    </nav>
  );
}

/** Dialog with a form body and Cancel / submit footer (bottom sheet on phones). */
export function FormModal({ open, onClose, title, subtitle, icon: Icon, onSubmit, submitLabel = 'Save', submitVariant = 'primary', busy = false, children, maxWidth = 'max-w-lg', submitDisabled = false, extraFooter = null }) {
  const formId = useId();
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      busy={busy}
      title={title}
      subtitle={subtitle}
      icon={Icon ? <Icon className="h-5 w-5 text-white" aria-hidden="true" /> : null}
      maxWidth={maxWidth}
      labelledBy={`${formId}-title`}
      footer={(
        <>
          {extraFooter}
          <Btn variant="secondary" onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn variant={submitVariant} type="submit" form={formId} busy={busy} disabled={submitDisabled}>{submitLabel}</Btn>
        </>
      )}
    >
      <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); if (!busy) onSubmit?.(); }} className="space-y-4">
        {children}
      </form>
    </ModalShell>
  );
}

/** Simple confirmation (used for non-destructive and destructive actions alike). */
export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', tone = 'primary', busy = false, icon: Icon }) {
  return (
    <ModalShell
      open={open}
      onClose={onClose}
      busy={busy}
      title={title}
      icon={Icon ? <Icon className="h-5 w-5 text-white" aria-hidden="true" /> : null}
      maxWidth="max-w-md"
      labelledBy="inv-confirm-title"
      footer={(
        <>
          <Btn variant="secondary" onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} busy={busy}>{confirmLabel}</Btn>
        </>
      )}
    >
      <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">{message}</p>
    </ModalShell>
  );
}

/** Side panel (full screen on phones) with Esc, focus trap and scroll lock. */
export function Drawer({ open, onClose, title, subtitle, children, footer, labelledBy = 'inv-drawer-title' }) {
  const panelRef = useRef(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!open) return undefined;
    const prevFocus = document.activeElement;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => panelRef.current?.focus(), 50);
    const onKey = (e) => {
      if (e.key === 'Escape') {
        // Let a dialog opened on top handle its own Esc first.
        if (document.querySelector('[role="dialog"][aria-modal="true"]:not([data-drawer])')) return;
        onClose?.();
      } else if (e.key === 'Tab' && panelRef.current) {
        const nodes = panelRef.current.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
        if (!nodes.length) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[110]" role="presentation">
          <motion.div
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.15 }}
            onClick={onClose}
          />
          <motion.aside
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            data-drawer
            aria-labelledby={labelledBy}
            tabIndex={-1}
            initial={reduce ? { opacity: 0 } : { x: '100%' }}
            animate={reduce ? { opacity: 1 } : { x: 0 }}
            exit={reduce ? { opacity: 0 } : { x: '100%' }}
            transition={{ type: 'tween', duration: reduce ? 0 : 0.22 }}
            className="absolute inset-y-0 right-0 flex w-full max-w-2xl flex-col bg-white shadow-2xl outline-none dark:bg-slate-950"
          >
            <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6 dark:border-slate-800">
              <div className="min-w-0">
                <h2 id={labelledBy} className="truncate text-lg font-black text-slate-900 dark:text-white">{title}</h2>
                {subtitle && <p className="mt-0.5 truncate text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>}
              </div>
              <button type="button" onClick={onClose} aria-label="Close panel"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 dark:text-slate-300 dark:hover:bg-slate-800">
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">{children}</div>
            {footer && (
              <footer className="flex flex-wrap gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-6 dark:border-slate-800 dark:bg-slate-900"
                style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
                {footer}
              </footer>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

/** Small "label: value" pair for detail views. */
export function Stat({ label, value, className = '' }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-semibold text-slate-900 dark:text-white">{value ?? '—'}</dd>
    </div>
  );
}

/** Inline error banner with a retry action. */
export function ErrorBanner({ message, onRetry }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
      <span>{message}</span>
      {onRetry && <Btn variant="secondary" size="sm" onClick={onRetry}>Try again</Btn>}
    </div>
  );
}
