import React from 'react';
import { Link, useLocation } from 'react-router-dom';

/**
 * PageTabs — a row of links between sibling pages (e.g. Bookings "Active" ⇄ "History").
 * Each tab is a real route, so these are links with aria-current, not an ARIA tablist.
 *
 *   <PageTabs ariaLabel="Bookings views" tabs={[{ label: 'Active', to: '/admin/appointments', icon: CalendarCheck }]} />
 */
export default function PageTabs({ tabs, ariaLabel, className = '' }) {
  const { pathname } = useLocation();
  return (
    <nav aria-label={ariaLabel} className={`max-w-full overflow-x-auto ${className}`}>
      <ul className="inline-flex gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900">
        {tabs.map((tab) => {
          const active = pathname === tab.to || pathname.startsWith(`${tab.to}/`);
          const Icon = tab.icon;
          return (
            <li key={tab.to}>
              <Link
                to={tab.to}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2 whitespace-nowrap rounded-xl px-4 min-h-10 max-lg:min-h-11 text-sm font-bold transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 dark:focus-visible:ring-emerald-400 ${
                  active
                    ? 'bg-emerald-800 text-white'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
