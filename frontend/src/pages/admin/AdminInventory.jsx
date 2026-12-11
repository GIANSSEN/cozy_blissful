import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Package } from 'lucide-react';
import AdminLayout from './AdminLayout';
import InventoryPage from '../inventory/InventoryPage';
import { inventoryTabLabel } from '../inventory/invShared';

/** Admin → Inventory (Stock Items, Deliveries & Orders, Suppliers, Stock Count). */
export default function AdminInventory() {
  const [searchParams] = useSearchParams();
  return (
    <AdminLayout title="Inventory" subtitle={`${inventoryTabLabel(searchParams.get('tab'))} · Stock, deliveries, suppliers and counts`} icon={Package}>
      <InventoryPage portal="admin" basePath="/admin/inventory" />
    </AdminLayout>
  );
}
