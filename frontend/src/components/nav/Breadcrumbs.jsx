import React, { useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { filterNav, findTrail, trailLabels } from '../../config/navModel';

/**
 * Breadcrumbs derived from a nav config: Group / Item / Child (repeats merged).
 * Pages that are not in the menu fall back to `fallback` (e.g. ['Admin', 'Staff']).
 * Hidden below 640px, where the page title alone is enough.
 */
export default function Breadcrumbs({ groups, fallback = [] }) {
  const { can, role } = useAuth();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const tab = searchParams.get('tab') || '';

  const labels = useMemo(() => {
    const trail = findTrail(filterNav(groups, { can, role }), pathname, tab);
    const fromNav = trailLabels(trail);
    return fromNav.length > 0 ? fromNav : fallback.filter(Boolean);
  }, [groups, can, role, pathname, tab, fallback]);

  if (labels.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className="hidden sm:flex items-center pb-2 -mt-0.5 min-w-0">
      <ol className="flex items-center gap-1.5 min-w-0 overflow-hidden">
        {labels.map((label, i) => {
          const last = i === labels.length - 1;
          return (
            <li key={`${label}-${i}`} className="flex items-center gap-1.5 min-w-0">
              {i > 0 && <ChevronRight className="w-3 h-3 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />}
              <span
                aria-current={last ? 'page' : undefined}
                className={`truncate text-[11px] font-semibold ${last ? 'text-emerald-800 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
