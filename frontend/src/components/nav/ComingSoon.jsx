import React from 'react';
import { Construction, Check } from 'lucide-react';

/**
 * Placeholder for a module that is switched on by a feature flag but not built
 * yet (Inventory, POS, Reports, SMS Logs, Service Recipes): what it will do,
 * so the menu and tabs can be reviewed before the feature exists.
 */
export default function ComingSoon({ title, description, points = [], embedded = false }) {
  return (
    <section
      aria-labelledby="coming-soon-title"
      className={`rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 sm:px-8 sm:py-12 dark:border-slate-700 dark:bg-slate-900 ${embedded ? '' : 'mt-1'}`}
    >
      <div className="mx-auto flex max-w-xl flex-col items-center text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
          <Construction className="h-7 w-7" aria-hidden="true" />
        </span>
        <p className="mt-4 inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.08em] text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">
          Coming soon
        </p>
        <h2 id="coming-soon-title" className="mt-2 text-lg sm:text-xl font-black tracking-tight text-slate-900 dark:text-slate-100">
          {title}
        </h2>
        {description && (
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{description}</p>
        )}
        {points.length > 0 && (
          <ul className="mt-5 w-full space-y-2 text-left">
            {points.map((p) => (
              <li key={p} className="flex items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-5 text-xs font-semibold text-slate-500 dark:text-slate-400">
          This screen is a preview of the layout. The feature itself is not built yet.
        </p>
      </div>
    </section>
  );
}
