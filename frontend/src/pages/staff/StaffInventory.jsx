import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Package } from 'lucide-react';
import StaffLayout from './StaffLayout';
import InventoryPage from '../inventory/InventoryPage';
import { inventoryTabLabel } from '../inventory/invShared';

/** Staff → Inventory: check stock, receive deliveries, do stock counts. */
export default function StaffInventory() {
  const [searchParams] = useSearchParams();
  return (
    <StaffLayout title="Inventory" subtitle={`${inventoryTabLabel(searchParams.get('tab'))} · Check stock and receive deliveries`} icon={Package}>
      <InventoryPage portal="staff" basePath="/staff/inventory" />
    </StaffLayout>
  );
}
