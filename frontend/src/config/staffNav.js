/**
 * Staff navigation — same shape as config/adminNav.js, rendered by the same
 * components/nav/SidebarShell.jsx (see components/StaffSidebar.jsx).
 *
 * Permissions list both vocabularies the backend returns: role defaults use
 * Spatie names (manage-appointments), per-user overrides use module keys (bookings).
 */
import {
  LayoutDashboard, CalendarCheck, Clock, CalendarDays, ShoppingCart, Users,
  CalendarRange, Package, Boxes, Truck, Building2, ClipboardCheck,
} from 'lucide-react';

export const STAFF_NAV = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      // The staff home page: always shown.
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, path: '/staff/dashboard', matchPaths: ['/staff/dashboard'] },
    ],
  },
  {
    id: 'front-desk',
    label: 'Front Desk',
    items: [
      {
        id: 'bookings', label: 'Bookings', icon: CalendarCheck,
        path: null, matchPaths: ['/staff/appointments'],
        permission: ['manage-appointments', 'bookings'],
        children: [
          { id: 'today', label: "Today's Bookings", icon: Clock, path: '/staff/appointments', tab: 'today' },
          { id: 'upcoming', label: 'Upcoming Bookings', icon: CalendarDays, path: '/staff/appointments', tab: 'upcoming' },
        ],
      },
      {
        id: 'pos', label: 'Point of Sale', icon: ShoppingCart,
        path: '/staff/pos', matchPaths: ['/staff/pos'],
        permission: ['manage-appointments', 'bookings'],
        featureFlag: 'pos', isNew: true,
      },
    ],
  },
  {
    id: 'team',
    label: 'Team',
    items: [
      {
        id: 'therapists', label: 'Therapists', icon: Users,
        path: null, matchPaths: ['/staff/therapists'],
        // The duty roster is also needed to assign bookings (only on-duty therapists can take one).
        permission: ['manage-availability', 'manage-therapists', 'userMgmt', 'bookings'],
        children: [
          { id: 'availability', label: 'Availability Calendar', icon: CalendarRange, path: '/staff/therapists' },
        ],
      },
    ],
  },
  {
    id: 'stock',
    label: 'Stock',
    items: [
      {
        id: 'inventory', label: 'Inventory', icon: Package,
        path: null, matchPaths: ['/staff/inventory'],
        permission: ['view-inventory', 'receive-deliveries', 'manage-inventory', 'manage-suppliers'],
        featureFlag: 'inventory', isNew: true,
        children: [
          { id: 'stock-items', label: 'Stock Items', icon: Boxes, path: '/staff/inventory', tab: 'items', defaultTab: true, permission: 'view-inventory' },
          { id: 'deliveries', label: 'Deliveries & Orders', icon: Truck, path: '/staff/inventory', tab: 'deliveries', permission: ['view-inventory', 'receive-deliveries', 'manage-inventory'] },
          { id: 'suppliers', label: 'Suppliers', icon: Building2, path: '/staff/inventory', tab: 'suppliers', permission: 'manage-suppliers' },
          { id: 'stock-count', label: 'Stock Count', icon: ClipboardCheck, path: '/staff/inventory', tab: 'counts', permission: 'view-inventory' },
        ],
      },
    ],
  },
];

export const STAFF_NAV_META = {
  id: 'staff-sidebar',
  ariaLabel: 'Staff navigation',
  homePath: '/staff/dashboard',
  homeLabel: 'Go to Staff Dashboard',
  signOutLabel: 'Sign out of Staff Account',
  signOutMessage: 'You will be signed out of the staff portal.',
  collapsedKey: 'cb_staff_sidebar_collapsed',
  openKey: 'cb_staff_nav_open',
  // The staff layout scrolls the window, so the sidebar sticks instead of filling a fixed-height shell.
  desktopPosition: 'sticky',
  badgeLabels: {},
};
