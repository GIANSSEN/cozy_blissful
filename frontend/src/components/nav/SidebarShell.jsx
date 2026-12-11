/**
 * SidebarShell — the one sidebar used by the admin and staff portals.
 *
 * Behaviour comes from a nav config (config/adminNav.js, config/staffNav.js)
 * and a small `meta` object; everything else is shared:
 *
 *   < 1024px  off-canvas drawer: overlay, scroll lock, Esc, focus trap, closes after navigating
 *   ≥ 1024px  static sidebar, expanded (240px lg / 272px xl) or a 72px icon rail
 *             (persisted in localStorage), with tooltips and flyout submenus in rail mode
 *
 * Colours come only from ./navTheme.js through CSS variables.
 */
import React, {
  useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  ChevronDown, Home, Loader2, LogOut, Moon, PanelLeftClose,
  PanelLeftOpen, Search, Sun, X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import ConfirmModal from '../ui/ConfirmModal';
import { triggerBrowserLoading } from '../ui/TopProgressBar';
import { navThemeVars } from './navTheme';
import {
  filterNav, formatBadge, hrefOf, isChildActive, isItemActive, searchNav,
} from '../../config/navModel';

/* ── Small hooks ─────────────────────────────────────────────────── */
const DESKTOP_MQ = '(min-width: 1024px)';
const XL_MQ = '(min-width: 1280px)';

function useMediaQuery(query) {
  const subscribe = useCallback((cb) => {
    if (typeof window === 'undefined' || !window.matchMedia) return () => {};
    const mq = window.matchMedia(query);
    mq.addEventListener?.('change', cb);
    return () => mq.removeEventListener?.('change', cb);
  }, [query]);
  const get = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false);
  return useSyncExternalStore(subscribe, get, () => false);
}

const readJson = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
};
const writeJson = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full / private mode */ }
};

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Move focus between the links of one submenu with the arrow keys. */
const onSubmenuKeyDown = (e) => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  const links = Array.from(e.currentTarget.querySelectorAll('a[href]'));
  if (links.length === 0) return;
  e.preventDefault();
  const i = links.indexOf(document.activeElement);
  let next = 0;
  if (e.key === 'ArrowDown') next = i < 0 ? 0 : (i + 1) % links.length;
  if (e.key === 'ArrowUp') next = i <= 0 ? links.length - 1 : i - 1;
  if (e.key === 'End') next = links.length - 1;
  links[next].focus();
};

/* ── Search highlight ────────────────────────────────────────────── */
function Highlight({ text, query }) {
  const q = query.trim();
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[3px] px-px bg-[var(--sb-mark-bg)] text-[var(--sb-mark-txt)]">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/* ── Badge ───────────────────────────────────────────────────────── */
function Badge({ count, label, dot }) {
  const text = formatBadge(count);
  if (!text) return null;
  const aria = `${Number(count)} ${label || 'items'}`;
  if (dot) {
    return (
      <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--sb-badge-bg)] ring-2 ring-[var(--sb-bg)]" role="status" aria-label={aria} />
    );
  }
  return (
    <span
      role="status"
      aria-label={aria}
      className="ml-auto shrink-0 min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold leading-5 text-center tabular-nums bg-[var(--sb-badge-bg)] text-[var(--sb-badge-txt)]"
    >
      {text}
    </span>
  );
}

/* ── "NEW" tag for freshly added modules ─────────────────────────── */
function NewTag({ show }) {
  if (!show) return null;
  return (
    <span className="shrink-0 px-1.5 h-[18px] rounded-md text-[10px] font-extrabold tracking-[0.06em] leading-[18px] bg-[var(--sb-new-bg)] text-[var(--sb-new-txt)]">
      NEW
    </span>
  );
}

/* ════════════════════════════════════════════════════════════════ */
export default function SidebarShell({ groups, meta, isOpen, onClose, onOpen, counts = {} }) {
  const { logout, can, role } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tab = searchParams.get('tab') || '';
  const pathname = location.pathname;

  const isDesktop = useMediaQuery(DESKTOP_MQ);
  const isXl = useMediaQuery(XL_MQ);
  const reduceMotion = useReducedMotion();
  const uid = useId().replace(/:/g, '');

  /* ── Persisted state ── */
  const [collapsed, setCollapsed] = useState(() => readJson(meta.collapsedKey, false) === true);
  // Accordion: at most one submenu is open, so the list stays short.
  const [openIds, setOpenIds] = useState(() => {
    const v = readJson(meta.openKey, []);
    return Array.isArray(v) ? v.slice(-1) : [];
  });
  useEffect(() => { writeJson(meta.collapsedKey, collapsed); }, [collapsed, meta.collapsedKey]);
  useEffect(() => { writeJson(meta.openKey, openIds); }, [openIds, meta.openKey]);

  const rail = isDesktop && collapsed;

  /* ── Visible + searched nav ── */
  const [search, setSearch] = useState('');
  const visible = useMemo(() => filterNav(groups, { can, role }), [groups, can, role]);
  const shown = useMemo(() => searchNav(visible, rail ? '' : search), [visible, search, rail]);

  /* On every navigation, open the parent of the active page (and close the others). */
  const activeParentId = visible.flatMap((g) => g.items)
    .find((item) => item.children && isItemActive(item, pathname, tab))?.id || '';
  useEffect(() => {
    if (!activeParentId) return;
    setOpenIds((prev) => (prev.length === 1 && prev[0] === activeParentId ? prev : [activeParentId]));
  }, [activeParentId, pathname, tab]);

  const toggleOpen = (id) => setOpenIds((prev) => (prev.includes(id) ? [] : [id]));

  /* Soft fade at the top / bottom edge while there is more list to scroll. */
  const navRef = useRef(null);
  const navInnerRef = useRef(null);
  const [fade, setFade] = useState({ top: false, bottom: false });
  const updateFade = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    const top = el.scrollTop > 2;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
    setFade((f) => (f.top === top && f.bottom === bottom ? f : { top, bottom }));
  }, []);
  useEffect(() => {
    updateFade();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(updateFade);
    if (navRef.current) ro.observe(navRef.current);
    if (navInnerRef.current) ro.observe(navInnerRef.current);
    return () => ro.disconnect();
  }, [updateFade]);
  const fadeMask = fade.top || fade.bottom
    ? `linear-gradient(to bottom, ${fade.top ? 'transparent 0, #000 20px' : '#000 0'}, ${fade.bottom ? '#000 calc(100% - 24px), transparent 100%' : '#000 100%'})`
    : undefined;

  /* ── Navigation feedback (spinner + top progress bar), drawer closes after navigating ── */
  const [navigatingTo, setNavigatingTo] = useState('');
  useEffect(() => { setNavigatingTo(''); }, [pathname, location.search]);
  const handleNavClick = (target) => {
    if (target && target !== pathname + location.search) {
      setNavigatingTo(target);
      triggerBrowserLoading();
    }
    setFlyout(null);
    setTip(null);
    if (!isDesktop && onClose) onClose();
  };

  /* ── Mobile drawer: scroll lock, Esc, focus on open, focus trap ── */
  const asideRef = useRef(null);
  const closeBtnRef = useRef(null);
  const drawerOpen = !isDesktop && isOpen;

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus({ preventScroll: true });
    return () => { document.body.style.overflow = prev; };
  }, [drawerOpen]);

  const onAsideKeyDown = (e) => {
    if (!drawerOpen || e.key !== 'Tab') return;
    const nodes = Array.from(asideRef.current?.querySelectorAll(FOCUSABLE) || [])
      .filter((n) => n.offsetParent !== null);
    if (nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  /* ── Rail tooltips + flyouts (portalled so the scrolling list never clips them) ── */
  const [tip, setTip] = useState(null);       // { label, top, left }
  const [flyout, setFlyout] = useState(null); // { id, top, left, focusFirst }
  const flyoutRef = useRef(null);
  const flyoutTriggerRef = useRef(null);

  const showTip = (label, el) => {
    if (!rail || flyout) return;
    const r = el.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2, left: r.right + 10 });
  };
  const hideTip = () => setTip(null);

  const openFlyout = (item, el, focusFirst) => {
    const r = el.getBoundingClientRect();
    const estimate = 52 + (item.children?.length || 0) * 44;
    const top = Math.max(8, Math.min(r.top, window.innerHeight - estimate - 8));
    flyoutTriggerRef.current = el;
    setTip(null);
    setFlyout((cur) => (cur?.id === item.id ? null : { id: item.id, top, left: r.right + 8, focusFirst }));
  };
  const closeFlyout = useCallback((returnFocus) => {
    setFlyout(null);
    if (returnFocus) flyoutTriggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!flyout) return undefined;
    if (flyout.focusFirst) {
      requestAnimationFrame(() => flyoutRef.current?.querySelector('a[href]')?.focus());
    }
    const onDown = (e) => {
      if (flyoutRef.current?.contains(e.target) || flyoutTriggerRef.current?.contains(e.target)) return;
      setFlyout(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [flyout]);

  /* Leaving rail mode (or the desktop breakpoint) drops any open popover. */
  useEffect(() => { if (!rail) { setFlyout(null); setTip(null); } }, [rail]);

  /* ── Esc + Ctrl/Cmd+K ── */
  const searchRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (flyout) { closeFlyout(true); return; }
        if (!isDesktop && isOpen && onClose) onClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!isDesktop) onOpen?.();
        else if (collapsed) setCollapsed(false);
        setTimeout(() => { searchRef.current?.focus(); searchRef.current?.select(); }, isDesktop && !collapsed ? 0 : 260);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flyout, closeFlyout, isDesktop, isOpen, onClose, onOpen, collapsed]);

  /* ── Sign out ── */
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const handleConfirmLogout = async () => {
    try {
      setLoggingOut(true);
      triggerBrowserLoading();
      await logout();
      onClose?.();
      setShowLogoutConfirm(false);
      navigate('/login');
    } finally {
      setLoggingOut(false);
    }
  };

  /* ── Sizing / motion ── */
  const desktopWidth = collapsed ? 72 : (isXl ? 272 : 240);
  const transition = reduceMotion ? { duration: 0 } : { duration: 0.22, ease: [0.4, 0, 0.2, 1] };
  const vars = navThemeVars(theme);
  const sid = meta.id;
  const badgeLabel = (key) => meta.badgeLabels?.[key] || 'items';
  const countFor = (key) => (key ? Number(counts?.[key]) || 0 : 0);

  /* Shared row classes. 40px on desktop, 44px on touch / in the drawer. */
  const rowBase = 'sb-row group relative flex items-center w-full rounded-[12px] text-[14px] leading-tight min-h-10 max-lg:min-h-11 touch-manipulation select-none transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sb-focus)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--sb-bg)]';
  /* Square icon button (footer) that lines up with the 40px / 44px rows. */
  const iconBtn = 'sb-row relative flex items-center justify-center shrink-0 w-10 h-10 max-lg:w-11 max-lg:h-11 rounded-[12px] touch-manipulation transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sb-focus)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--sb-bg)]';
  const activeBar = <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--sb-accent)]" />;

  /* ── Renderers ── */
  const renderLeaf = (item) => {
    const Icon = item.icon;
    const href = hrefOf(item);
    const active = isItemActive(item, pathname, tab);
    const count = countFor(item.badgeKey);
    const busy = navigatingTo === href;

    if (rail) {
      return (
        <Link
          to={href}
          onClick={() => handleNavClick(href)}
          aria-current={active ? 'page' : undefined}
          aria-label={item.label}
          onMouseEnter={(e) => showTip(item.label, e.currentTarget)}
          onMouseLeave={hideTip}
          onFocus={(e) => showTip(item.label, e.currentTarget)}
          onBlur={hideTip}
          className={`${rowBase} justify-center px-0 ${active ? 'sb-active bg-[var(--sb-active-bg)]' : ''}`}
        >
          {active && activeBar}
          <span className="relative">
            {busy
              ? <Loader2 className="w-[18px] h-[18px] animate-spin text-[var(--sb-accent)]" aria-hidden="true" />
              : <Icon className={`w-[18px] h-[18px] ${active ? 'text-[var(--sb-accent)]' : 'text-[var(--sb-txt-muted)]'}`} aria-hidden="true" />}
            <Badge count={count} label={badgeLabel(item.badgeKey)} dot />
          </span>
        </Link>
      );
    }

    return (
      <Link
        to={href}
        onClick={() => handleNavClick(href)}
        aria-current={active ? 'page' : undefined}
        title={item.label}
        className={`${rowBase} gap-3 px-3 ${active ? 'sb-active bg-[var(--sb-active-bg)] font-semibold text-[var(--sb-txt)]' : 'font-medium text-[var(--sb-txt-sub)]'}`}
      >
        {active && activeBar}
        <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-[var(--sb-accent)]' : 'text-[var(--sb-txt-muted)]'}`} aria-hidden="true" />
        <span className="flex-1 min-w-0 truncate"><Highlight text={item.label} query={search} /></span>
        <NewTag show={item.isNew} />
        {busy
          ? <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[var(--sb-accent)]" aria-hidden="true" />
          : <Badge count={count} label={badgeLabel(item.badgeKey)} />}
      </Link>
    );
  };

  const renderChildLink = (child, { inFlyout } = {}) => {
    const href = hrefOf(child);
    const active = isChildActive(child, pathname, tab);
    const ChildIcon = child.icon;
    const busy = navigatingTo === href;
    return (
      <li key={child.id}>
        <Link
          to={href}
          onClick={() => handleNavClick(href)}
          aria-current={active ? 'page' : undefined}
          title={child.label}
          className={`${rowBase} gap-2.5 ${inFlyout ? 'px-3' : 'pl-3 pr-2'} ${active ? 'sb-active bg-[var(--sb-active-bg)] font-semibold text-[var(--sb-txt)]' : 'font-medium text-[var(--sb-txt-sub)]'}`}
        >
          {active && activeBar}
          {ChildIcon && <ChildIcon className={`w-4 h-4 shrink-0 ${active ? 'text-[var(--sb-accent)]' : 'text-[var(--sb-txt-muted)]'}`} aria-hidden="true" />}
          <span className="flex-1 min-w-0 truncate"><Highlight text={child.label} query={inFlyout ? '' : search} /></span>
          <NewTag show={child.isNew} />
          {busy
            ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[var(--sb-accent)]" aria-hidden="true" />
            : <Badge count={countFor(child.badgeKey)} label={badgeLabel(child.badgeKey)} />}
        </Link>
      </li>
    );
  };

  const renderParent = (item) => {
    const Icon = item.icon;
    const active = isItemActive(item, pathname, tab);
    const subId = `${sid}-sub-${item.id}`;
    const childCount = item.children.reduce((sum, c) => sum + countFor(c.badgeKey), 0);
    const childBadgeKey = item.children.find((c) => c.badgeKey)?.badgeKey;

    if (rail) {
      const isFly = flyout?.id === item.id;
      return (
        <button
          type="button"
          aria-label={item.label}
          aria-haspopup="true"
          aria-expanded={isFly}
          aria-controls={isFly ? `${sid}-flyout` : undefined}
          onClick={(e) => openFlyout(item, e.currentTarget, e.detail === 0)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); if (!isFly) openFlyout(item, e.currentTarget, true); }
          }}
          onMouseEnter={(e) => showTip(item.label, e.currentTarget)}
          onMouseLeave={hideTip}
          onFocus={(e) => showTip(item.label, e.currentTarget)}
          onBlur={hideTip}
          className={`${rowBase} justify-center px-0 cursor-pointer ${active || isFly ? 'bg-[var(--sb-active-bg)]' : ''}`}
        >
          {active && activeBar}
          <span className="relative">
            <Icon className={`w-[18px] h-[18px] ${active ? 'text-[var(--sb-accent)]' : 'text-[var(--sb-txt-muted)]'}`} aria-hidden="true" />
            <Badge count={childCount} label={badgeLabel(childBadgeKey)} dot />
          </span>
        </button>
      );
    }

    const open = openIds.includes(item.id) || Boolean(item.forceOpen);
    return (
      <>
        <button
          type="button"
          onClick={() => toggleOpen(item.id)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && open) {
              e.preventDefault();
              document.getElementById(subId)?.querySelector('a[href]')?.focus();
            }
          }}
          aria-expanded={open}
          aria-controls={subId}
          title={item.label}
          className={`${rowBase} gap-3 px-3 cursor-pointer ${active ? 'font-semibold text-[var(--sb-txt)]' : 'font-medium text-[var(--sb-txt-sub)]'}`}
        >
          <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-[var(--sb-accent)]' : 'text-[var(--sb-txt-muted)]'}`} aria-hidden="true" />
          <span className="flex-1 min-w-0 text-left truncate"><Highlight text={item.label} query={search} /></span>
          <NewTag show={item.isNew} />
          {!open && <Badge count={childCount} label={badgeLabel(childBadgeKey)} />}
          <ChevronDown
            className={`w-4 h-4 shrink-0 text-[var(--sb-txt-muted)] transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        <AnimatePresence initial={false}>
          {open && (
            <motion.ul
              key="sub"
              id={subId}
              aria-label={item.label}
              onKeyDown={onSubmenuKeyDown}
              initial={reduceMotion ? false : { height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={reduceMotion ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0 }}
              transition={transition}
              className="overflow-hidden ml-[21px] pl-2 mt-0.5 space-y-0.5 border-l border-[var(--sb-border)]"
            >
              {item.children.map((c) => renderChildLink(c))}
            </motion.ul>
          )}
        </AnimatePresence>
      </>
    );
  };

  const flyItem = flyout ? visible.flatMap((g) => g.items).find((i) => i.id === flyout.id) : null;

  /* ════════════════════════════════════════════════════════════════ */
  return (
    <>
      <style>{`
        #${sid} { -webkit-tap-highlight-color: transparent; }
        @media (hover: hover) and (pointer: fine) {
          #${sid} .sb-row:not(.sb-active):hover, .sb-pop .sb-row:not(.sb-active):hover { background: var(--sb-hover); }
          #${sid} .sb-danger:hover { background: var(--sb-danger-hover); }
        }
        @media (pointer: coarse) { #${sid} .sb-row { min-height: 44px; } }
        #${sid} input[type="search"]::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; display: none; }
        /* Slim scrollbar, no arrow buttons, only visible while the pointer is over the list. */
        #${sid} .sb-scroll { scrollbar-gutter: stable; }
        #${sid} .sb-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
        #${sid} .sb-scroll::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
        #${sid} .sb-scroll::-webkit-scrollbar-track { background: transparent; }
        #${sid} .sb-scroll::-webkit-scrollbar-thumb { background: transparent; border-radius: 999px; }
        #${sid} .sb-scroll:hover::-webkit-scrollbar-thumb, #${sid} .sb-scroll:focus-within::-webkit-scrollbar-thumb { background: var(--sb-scroll-thumb); }
        @supports not selector(::-webkit-scrollbar) {
          #${sid} .sb-scroll { scrollbar-width: thin; scrollbar-color: transparent transparent; }
          #${sid} .sb-scroll:hover, #${sid} .sb-scroll:focus-within { scrollbar-color: var(--sb-scroll-thumb) transparent; }
        }
      `}</style>

      {/* Mobile backdrop */}
      <AnimatePresence>
        {drawerOpen && (
          <motion.div
            key="sb-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={transition}
            className="fixed inset-0 z-[90] lg:hidden backdrop-blur-sm"
            style={{ background: vars['--sb-backdrop'] }}
            onClick={onClose}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      <motion.aside
        ref={asideRef}
        id={sid}
        data-state={drawerOpen ? 'open' : isDesktop ? (rail ? 'rail' : 'expanded') : 'closed'}
        onKeyDown={onAsideKeyDown}
        inert={!isDesktop && !isOpen ? true : undefined}
        aria-hidden={!isDesktop && !isOpen ? true : undefined}
        initial={false}
        animate={isDesktop ? { width: desktopWidth, x: 0 } : { x: isOpen ? 0 : '-105%' }}
        transition={transition}
        className={`fixed left-0 top-0 z-[100] lg:z-30 flex flex-col shrink-0 h-[100dvh] max-h-[100dvh] antialiased bg-[var(--sb-bg)] border-r border-[var(--sb-border)] overscroll-contain ${
          meta.desktopPosition === 'sticky'
            ? 'lg:sticky lg:self-start' // layout scrolls the window: stay pinned at 100dvh
            : 'lg:static lg:h-full lg:max-h-full' // layout is a fixed-height shell
        }`}
        style={{
          ...vars,
          width: isDesktop ? undefined : 'min(86vw, 320px)',
          boxShadow: drawerOpen ? vars['--sb-drawer-shadow'] : 'none',
          paddingLeft: 'env(safe-area-inset-left, 0px)',
          paddingTop: isDesktop ? undefined : 'env(safe-area-inset-top, 0px)',
        }}
      >
        {/* ── Header (fixed) ── */}
        <div className={`shrink-0 border-b border-[var(--sb-border)] ${rail ? 'flex flex-col items-center gap-2 px-2 py-3' : 'flex items-center gap-2 pl-3 pr-3 h-16 max-lg:h-[68px]'}`}>
          <button
            type="button"
            onClick={() => { navigate(meta.homePath); if (!isDesktop) onClose?.(); }}
            aria-label={meta.homeLabel}
            onMouseEnter={(e) => showTip('Cozy Blissful', e.currentTarget)}
            onMouseLeave={hideTip}
            onFocus={(e) => showTip('Cozy Blissful', e.currentTarget)}
            onBlur={hideTip}
            className={`flex items-center gap-3 min-w-0 rounded-xl p-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sb-focus)] ${rail ? '' : 'flex-1 -ml-1'}`}
          >
            <span className={`w-9 h-9 rounded-2xl overflow-hidden shrink-0 ${rail ? '' : 'ml-[3px]'}`} style={{ boxShadow: vars['--sb-logo-shadow'] }}>
              <img src="/cb-logo.jpg" alt="" className="w-full h-full object-cover" />
            </span>
            {!rail && (
              <span className="min-w-0">
                <span className="block text-[14px] font-black leading-tight truncate text-[var(--sb-txt)]">Cozy Blissful</span>
                <span className="block text-[10px] font-bold tracking-[0.16em] uppercase mt-0.5 truncate text-[var(--sb-gold)]">Spa Salon</span>
              </span>
            )}
          </button>

          <div className="flex items-center shrink-0">
            {/* Desktop: expand / collapse rail */}
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-controls={sid}
              aria-expanded={!collapsed}
              title={rail ? undefined : 'Collapse sidebar'}
              onMouseEnter={(e) => showTip('Expand sidebar', e.currentTarget)}
              onMouseLeave={hideTip}
              className="sb-row hidden lg:flex w-9 h-9 rounded-xl items-center justify-center cursor-pointer text-[var(--sb-txt-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sb-focus)]"
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" aria-hidden="true" /> : <PanelLeftClose className="w-4 h-4" aria-hidden="true" />}
            </button>

            {/* Mobile: close drawer */}
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close navigation"
              className="lg:hidden w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer bg-[var(--sb-input-bg)] text-[var(--sb-txt)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sb-focus)]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* ── Search (fixed) ── */}
        {rail ? (
          <div className="shrink-0 px-3 pt-3">
            <button
              type="button"
              onClick={() => { setCollapsed(false); setTimeout(() => searchRef.current?.focus(), 260); }}
              aria-label="Search menu (Ctrl+K)"
              onMouseEnter={(e) => showTip('Search menu · Ctrl K', e.currentTarget)}
              onMouseLeave={hideTip}
              onFocus={(e) => showTip('Search menu · Ctrl K', e.currentTarget)}
              onBlur={hideTip}
              className={`${rowBase} justify-center cursor-pointer text-[var(--sb-txt-muted)]`}
            >
              <Search className="w-[18px] h-[18px]" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="shrink-0 px-3 pt-3 pb-1" role="search">
            <label className="flex items-center gap-2 px-3 min-h-10 max-lg:min-h-11 rounded-xl bg-[var(--sb-input-bg)] border border-[var(--sb-border)] focus-within:ring-2 focus-within:ring-[var(--sb-focus)]">
              <Search className="w-4 h-4 shrink-0 text-[var(--sb-txt-muted)]" aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape' && search) { e.stopPropagation(); setSearch(''); } }}
                placeholder="Search menus…"
                aria-label="Search menu"
                aria-controls={`${sid}-nav`}
                className="flex-1 min-w-0 bg-transparent outline-none text-[16px] lg:text-[13px] text-[var(--sb-txt)] placeholder:text-[var(--sb-txt-muted)]"
              />
              {search ? (
                <button type="button" onClick={() => { setSearch(''); searchRef.current?.focus(); }} aria-label="Clear search" className="p-1 rounded-md cursor-pointer text-[var(--sb-txt-muted)]">
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              ) : (
                <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold border border-[var(--sb-border)] text-[var(--sb-txt-muted)]" aria-hidden="true">Ctrl K</kbd>
              )}
            </label>
          </div>
        )}

        {/* ── Navigation (the only scrolling part) ── */}
        {/* pr-1.5 + the 6px scrollbar gutter = the same 12px as on the left */}
        <nav
          ref={navRef}
          id={`${sid}-nav`}
          aria-label={meta.ariaLabel}
          className="sb-scroll flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain pl-3 pr-1.5 pb-3"
          style={{ maskImage: fadeMask, WebkitMaskImage: fadeMask }}
          onScroll={() => { hideTip(); updateFade(); }}
        >
          <div ref={navInnerRef}>
          {shown.length === 0 && (
            <p className="px-3 py-8 text-center text-[13px] font-medium text-[var(--sb-txt-muted)]" role="status">
              No menu found
            </p>
          )}
          {shown.map((group, gi) => {
            const headingId = `${sid}-${uid}-g-${group.id}`;
            return (
              <div key={group.id} className={gi === 0 ? 'pt-2' : 'pt-3.5'}>
                {rail ? (
                  <>
                    {gi > 0 && <div aria-hidden="true" className="mx-2 mb-3 h-px bg-[var(--sb-border)]" />}
                    <h2 id={headingId} className="sr-only">{group.label}</h2>
                  </>
                ) : (
                  <h2 id={headingId} className="px-3 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] leading-5 text-[var(--sb-txt-muted)]">
                    {group.label}
                  </h2>
                )}
                <ul aria-labelledby={headingId} className="space-y-0.5">
                  {group.items.map((item) => (
                    <li key={item.id}>
                      {item.children ? renderParent(item) : renderLeaf(item)}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          </div>
        </nav>

        {/* ── Footer (fixed, respects the phone gesture bar) ── */}
        <div
          className={`shrink-0 px-3 pt-2 border-t border-[var(--sb-border)] ${rail ? 'flex flex-col gap-0.5' : 'flex items-center gap-1'}`}
          style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        >
          <Link
            to="/"
            onClick={() => handleNavClick('/')}
            aria-label="Back to website"
            onMouseEnter={(e) => showTip('Back to website', e.currentTarget)}
            onMouseLeave={hideTip}
            onFocus={(e) => showTip('Back to website', e.currentTarget)}
            onBlur={hideTip}
            title={rail ? undefined : 'Back to website'}
            className={`${rowBase} ${rail ? 'justify-center' : 'flex-1 min-w-0 gap-3 px-3'} font-medium text-[var(--sb-txt-sub)]`}
          >
            {navigatingTo === '/'
              ? <Loader2 className="w-[18px] h-[18px] shrink-0 animate-spin text-[var(--sb-accent)]" aria-hidden="true" />
              : <Home className="w-[18px] h-[18px] shrink-0 text-[var(--sb-txt-muted)]" aria-hidden="true" />}
            {!rail && <span className="flex-1 min-w-0 truncate">Website</span>}
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={rail ? undefined : (isDark ? 'Switch to light mode' : 'Switch to dark mode')}
            onMouseEnter={(e) => showTip(isDark ? 'Light mode' : 'Dark mode', e.currentTarget)}
            onMouseLeave={hideTip}
            onFocus={(e) => showTip(isDark ? 'Light mode' : 'Dark mode', e.currentTarget)}
            onBlur={hideTip}
            className={`${rail ? `${rowBase} justify-center` : iconBtn} cursor-pointer text-[var(--sb-txt-muted)]`}
          >
            {isDark ? <Sun className="w-[18px] h-[18px]" aria-hidden="true" /> : <Moon className="w-[18px] h-[18px]" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => setShowLogoutConfirm(true)}
            aria-label={meta.signOutLabel}
            title={rail ? undefined : 'Sign out'}
            onMouseEnter={(e) => showTip('Sign out', e.currentTarget)}
            onMouseLeave={hideTip}
            onFocus={(e) => showTip('Sign out', e.currentTarget)}
            onBlur={hideTip}
            className={`${rail ? `${rowBase} justify-center` : iconBtn} sb-danger cursor-pointer text-[var(--sb-danger)]`}
          >
            <LogOut className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          </button>
        </div>
      </motion.aside>

      {/* ── Rail tooltip ── */}
      {rail && tip && createPortal(
        <div
          role="tooltip"
          className="fixed z-[200] pointer-events-none -translate-y-1/2 px-2.5 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap bg-[var(--sb-tooltip-bg)] text-[var(--sb-tooltip-txt)] shadow-lg"
          style={{ ...vars, top: tip.top, left: tip.left }}
        >
          {tip.label}
        </div>,
        document.body,
      )}

      {/* ── Rail flyout submenu ── */}
      {rail && flyItem && createPortal(
        <div
          ref={flyoutRef}
          id={`${sid}-flyout`}
          role="group"
          aria-label={flyItem.label}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.stopPropagation(); closeFlyout(true); return; }
            if (e.key === 'ArrowLeft') { e.preventDefault(); closeFlyout(true); return; }
            onSubmenuKeyDown(e);
          }}
          className="sb-pop fixed z-[200] w-60 p-2 rounded-2xl border border-[var(--sb-border)] bg-[var(--sb-pop-bg)]"
          style={{ ...vars, top: flyout.top, left: flyout.left, boxShadow: vars['--sb-pop-shadow'] }}
        >
          <p className="px-3 pt-1 pb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--sb-txt-muted)]">{flyItem.label}</p>
          <ul className="space-y-0.5">
            {flyItem.children.map((c) => renderChildLink(c, { inFlyout: true }))}
          </ul>
        </div>,
        document.body,
      )}

      <ConfirmModal
        open={showLogoutConfirm}
        onClose={() => !loggingOut && setShowLogoutConfirm(false)}
        onConfirm={handleConfirmLogout}
        title="Sign out?"
        message={meta.signOutMessage}
        confirmLabel="Sign Out"
        tone="logout"
        busy={loggingOut}
        busyLabel="Signing out…"
      />
    </>
  );
}
