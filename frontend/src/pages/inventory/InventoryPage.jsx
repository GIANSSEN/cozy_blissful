import React, { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Boxes, Truck, Building2, ClipboardCheck, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import PageTabs from '../../components/nav/PageTabs';
import { invPerms, INVENTORY_TABS } from './invShared';
import { cardCls, EmptyState } from './invUi';
import StockItemsTab from './StockItemsTab';
import DeliveriesTab from './DeliveriesTab';
import SuppliersTab from './SuppliersTab';
import StockCountTab from './StockCountTab';

// Same gates as routes/inventory.php (receive already includes manage).
const TABS = [
  { tab: 'items', label: INVENTORY_TABS.items, icon: Boxes, Component: StockItemsTab, allowed: (p) => p.view },
  { tab: 'deliveries', label: INVENTORY_TABS.deliveries, icon: Truck, Component: DeliveriesTab, allowed: (p) => p.view || p.receive },
  { tab: 'suppliers', label: INVENTORY_TABS.suppliers, icon: Building2, Component: SuppliersTab, allowed: (p) => p.suppliers },
  { tab: 'counts', label: INVENTORY_TABS.counts, icon: ClipboardCheck, Component: StockCountTab, allowed: (p) => p.view },
];

/**
 * The tabbed inventory screen shared by the admin and staff portals. Each
 * portal wraps it in its own layout; tabs the user may not use are hidden.
 */
export default function InventoryPage({ portal, basePath }) {
  const { can } = useAuth();
  const perms = invPerms(can);
  const [searchParams, setSearchParams] = useSearchParams();
  const tabs = TABS.filter((t) => t.allowed(perms));
  const requested = searchParams.get('tab');
  const current = tabs.find((t) => t.tab === requested) || tabs[0] || null;

  // An unknown or forbidden ?tab= falls back to the first allowed tab.
  useEffect(() => {
    if (current && requested && requested !== current.tab) {
      setSearchParams({ tab: current.tab }, { replace: true });
    }
  }, [current, requested, setSearchParams]);

  if (!current) {
    return (
      <div className={cardCls}>
        <EmptyState icon={Lock} title="No inventory access" text="Ask an administrator to give you inventory permissions." />
      </div>
    );
  }

  const Component = current.Component;
  return (
    <div className="space-y-4 sm:space-y-5 min-w-0">
      {tabs.length > 1 && (
        <PageTabs ariaLabel="Inventory views"
          tabs={tabs.map((t, i) => ({ tab: t.tab, label: t.label, icon: t.icon, to: basePath, default: i === 0 }))} />
      )}
      <Component key={current.tab} portal={portal} perms={perms} />
    </div>
  );
}
