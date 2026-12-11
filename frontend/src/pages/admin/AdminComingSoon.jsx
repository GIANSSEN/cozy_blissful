import React from 'react';
import { ShoppingCart, Package, ChartColumn, MessageSquare } from 'lucide-react';
import AdminLayout from './AdminLayout';
import ComingSoon from '../../components/nav/ComingSoon';

/**
 * Admin pages for modules behind feature flags. App.jsx only registers their
 * routes when the matching VITE_FEATURE_* flag is "true".
 */
const MODULES = {
  pos: {
    title: 'Point of Sale', icon: ShoppingCart,
    subtitle: 'Walk-in checkout and retail sales',
    description: 'Ring up walk-in services and retail products, take cash or e-wallet payments, and print receipts.',
  },
  inventory: {
    title: 'Inventory', icon: Package,
    subtitle: 'Stock, deliveries, suppliers and counts',
    description: 'Track oils, linens and retail stock, receive deliveries, manage suppliers and run stock counts.',
  },
  reports: {
    title: 'Reports', icon: ChartColumn,
    subtitle: 'Sales, therapist and service performance',
    description: 'Daily and monthly sales, therapist utilisation and best-selling services, exportable to Excel.',
  },
  sms: {
    title: 'SMS Logs', icon: MessageSquare,
    subtitle: 'Text messages sent to clients and staff',
    description: 'Every booking reminder and status SMS, with delivery status and resend.',
  },
};

export default function AdminComingSoon({ module }) {
  const m = MODULES[module] || MODULES.reports;
  return (
    <AdminLayout title={m.title} subtitle={m.subtitle} icon={m.icon}>
      <ComingSoon title={m.title} description={m.description} />
    </AdminLayout>
  );
}
