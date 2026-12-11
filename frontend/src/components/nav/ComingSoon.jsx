import React from 'react';
import { Construction } from 'lucide-react';

/**
 * Placeholder card for a module that is switched on by a feature flag but not
 * built yet (Inventory, POS, Reports, SMS Logs, Service Recipes).
 */
export default function ComingSoon({ title, description, embedded = false }) {
  return (
    <section
      aria-labelledby="coming-soon-title"
      className={`flex flex-col items-center text-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 dark:border-slate-700 dark:bg-slate-900 ${embedded ? '' : 'mt-2'}`}
    >
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
        <Construction className="h-7 w-7" aria-hidden="true" />
      </span>
      <h2 id="coming-soon-title" className="mt-4 text-lg font-black tracking-tight text-slate-900 dark:text-slate-100">
        {title} — coming soon
      </h2>
      {description && (
        <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-600 dark:text-slate-300">{description}</p>
      )}
      <p className="mt-4 text-xs font-semibold text-slate-500 dark:text-slate-400">
        This module is enabled by a feature flag and is still being built.
      </p>
    </section>
  );
}
