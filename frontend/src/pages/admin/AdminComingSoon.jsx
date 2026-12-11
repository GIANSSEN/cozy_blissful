import React from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ShoppingCart, Package, ChartColumn, MessageSquare, ReceiptText, History, CalendarClock,
  Boxes, Truck, Building2, ClipboardCheck, Sparkles,
} from 'lucide-react';
import AdminLayout from './AdminLayout';
import ComingSoon from '../../components/nav/ComingSoon';
import PageTabs from '../../components/nav/PageTabs';
import { FEATURES } from '../../config/features';
import { useAuth } from '../../context/AuthContext';
import InventoryReports from '../inventory/InventoryReports';

/**
 * Admin pages for modules behind feature flags (App.jsx registers each route only
 * when its VITE_FEATURE_* flag is "true"). Each module already has its final tab
 * layout; the tab bodies are placeholders until the module is built.
 */
const MODULES = {
  pos: {
    title: 'Point of Sale', icon: ShoppingCart, path: '/admin/pos',
    subtitle: 'Walk-in checkout and retail sales',
    tabs: [
      { tab: 'new', label: 'New Sale', icon: ReceiptText, default: true,
        description: 'Ring up walk-in services and retail products at the counter.',
        points: ['Pick services and products, apply offers', 'Cash, GCash or card payment', 'Printable receipt'] },
      { tab: 'history', label: 'Sales History', icon: History,
        description: 'Every completed sale, searchable and exportable.',
        points: ['Filter by date, cashier and payment method', 'Void or refund with a reason', 'Export to Excel'] },
      { tab: 'eod', label: 'End-of-Day', icon: CalendarClock,
        description: 'Close the register at the end of the day.',
        points: ['Expected vs counted cash', 'Totals per payment method', 'Locks the day once closed'] },
    ],
  },
  inventory: {
    title: 'Inventory', icon: Package, path: '/admin/inventory',
    subtitle: 'Stock, deliveries, suppliers and counts',
    tabs: [
      { tab: 'items', label: 'Stock Items', icon: Boxes, default: true,
        description: 'On-hand stock of oils, linens and retail products.',
        points: ['On-hand quantity per item', 'Low, Out and Expiring flags', 'Low-stock count shown on the sidebar badge'] },
      { tab: 'deliveries', label: 'Deliveries & Orders', icon: Truck,
        description: 'Purchase orders and receiving deliveries against them.',
        points: ['Create a purchase order per supplier', 'Receive full or partial deliveries', 'Stock goes up when a delivery is received'] },
      { tab: 'suppliers', label: 'Suppliers', icon: Building2,
        description: 'Who you buy from and how to reach them.',
        points: ['Contact details and terms', 'Items each supplier provides', 'Order history per supplier'] },
      { tab: 'counts', label: 'Stock Count', icon: ClipboardCheck,
        description: 'Physical counts to keep the system honest.',
        points: ['Count sheet per storage area', 'Variance vs system quantity', 'Adjustments with an audit trail'] },
    ],
  },
  reports: {
    title: 'Reports', icon: ChartColumn, path: '/admin/reports',
    subtitle: 'Sales, inventory and service performance',
    tabs: [
      { tab: 'sales', label: 'Sales', icon: ReceiptText, default: true,
        description: 'Revenue from bookings and walk-in sales.',
        points: ['Daily, weekly and monthly totals', 'By payment method and therapist', 'Export to Excel'] },
      { tab: 'inventory', label: 'Inventory', icon: Package,
        description: 'Stock movement and usage.',
        points: ['Usage per service (from Service Recipes)', 'Stock value on hand', 'Slow-moving and expiring items'] },
      { tab: 'services', label: 'Services', icon: Sparkles,
        description: 'Which treatments sell and who performs them.',
        points: ['Best-selling services and offers', 'Therapist utilisation', 'Cancellation rate per service'] },
    ],
  },
  sms: {
    title: 'SMS Logs', icon: MessageSquare, path: '/admin/sms-logs',
    subtitle: 'Text messages sent to clients and staff',
    tabs: [],
    description: 'Every booking reminder and status SMS, with delivery status and resend.',
    points: ['Delivery status per message', 'Resend failed messages', 'Search by client or booking'],
  },
};

export default function AdminComingSoon({ module }) {
  const m = MODULES[module] || MODULES.reports;
  const [searchParams] = useSearchParams();
  const requested = searchParams.get('tab');
  const current = m.tabs.find((t) => t.tab === requested) || m.tabs.find((t) => t.default) || null;
  const { can } = useAuth();
  // Reports → Inventory is live once the inventory module is on.
  const liveInventoryReports = module === 'reports' && current?.tab === 'inventory' && FEATURES.inventory && can('view-inventory-reports');

  return (
    <AdminLayout title={m.title} subtitle={current ? `${current.label} · ${m.subtitle}` : m.subtitle} icon={m.icon}>
      <div className="space-y-4 sm:space-y-5 min-w-0">
        {m.tabs.length > 0 && (
          <PageTabs ariaLabel={`${m.title} views`} tabs={m.tabs.map((t) => ({ ...t, to: m.path }))} />
        )}
        {liveInventoryReports ? (
          <InventoryReports portal="admin" />
        ) : (
          <ComingSoon
            title={current ? `${m.title} · ${current.label}` : m.title}
            description={current ? current.description : m.description}
            points={current ? current.points : m.points}
          />
        )}
      </div>
    </AdminLayout>
  );
}
