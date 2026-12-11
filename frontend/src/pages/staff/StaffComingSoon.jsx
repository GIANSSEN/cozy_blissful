import React from 'react';
import { ShoppingCart, Package } from 'lucide-react';
import StaffLayout from './StaffLayout';
import ComingSoon from '../../components/nav/ComingSoon';

/**
 * Staff pages for modules behind feature flags. App.jsx only registers their
 * routes when the matching VITE_FEATURE_* flag is "true".
 */
const MODULES = {
  pos: {
    title: 'Point of Sale', icon: ShoppingCart,
    subtitle: 'Walk-in checkout',
    description: 'Ring up walk-in services and retail products and take payment at the front desk.',
  },
  inventory: {
    title: 'Inventory', icon: Package,
    subtitle: 'Stock items and deliveries (view & receive)',
    description: 'Check stock levels and receive deliveries against purchase orders. Editing items stays with the admin.',
  },
};

export default function StaffComingSoon({ module }) {
  const m = MODULES[module] || MODULES.inventory;
  return (
    <StaffLayout title={m.title} subtitle={m.subtitle} icon={m.icon}>
      <ComingSoon title={m.title} description={m.description} />
    </StaffLayout>
  );
}
