import React, { useEffect, useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';

/**
 * PageTabs — a row of links between sibling views. Each tab is a real URL, so these
 * are links with aria-current, not an ARIA tablist.
 *
 *   Route tabs: { label, to: '/admin/history', icon }
 *   Query tabs: { label, to: '/admin/pos', tab: 'history', icon, default? }  → /admin/pos?tab=history
 *               (`default` marks the tab shown when the URL has no ?tab=)
 *
 * Scrolls sideways on narrow screens; 44px touch targets below 1024px.
 */
export default function PageTabs({ tabs, ariaLabel, className = '' }) {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const currentTab = searchParams.get('tab');
  const navRef = useRef(null);

  // Keep the active tab visible when the strip scrolls sideways on narrow screens.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector('[aria-current="page"]');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    const left = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
    nav.scrollTo({ left: Math.max(0, left) });
  }, [pathname, currentTab]);

  const isActive = (tab) => {
    const onPath = pathname === tab.to || pathname.startsWith(`${tab.to}/`);
    if (!tab.tab) return onPath;
    return onPath && (currentTab ? currentTab === tab.tab : Boolean(tab.default));
  };

  return (
    <nav ref={navRef} aria-label={ariaLabel} className={`max-w-full overflow-x-auto overscroll-x-contain [scrollbar-width:none] ${className}`}>
      <ul className="relative inline-flex gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900">
        {tabs.map((tab) => {
          const active = isActive(tab);
          const Icon = tab.icon;
          const href = tab.tab ? `${tab.to}?tab=${encodeURIComponent(tab.tab)}` : tab.to;
          return (
            <li key={href} className="shrink-0">
              <Link
                to={href}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2 whitespace-nowrap rounded-xl px-3 sm:px-4 min-h-10 max-lg:min-h-11 text-sm font-bold transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 dark:focus-visible:ring-emerald-400 ${
                  active
                    ? 'bg-emerald-800 text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
