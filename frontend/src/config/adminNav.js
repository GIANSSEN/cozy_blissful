/**
 * Admin navigation — single source of truth.
 *
 * Read by the admin sidebar (components/nav/SidebarShell.jsx via components/Sidebar.jsx),
 * the header breadcrumbs (components/nav/Breadcrumbs.jsx) and nothing else, so a menu
 * change is made here once.
 *
 * Group: { id, label, items[] }
 * Item:  { id, label, icon, path, matchPaths[], tab?, defaultTab?, permission?, roles?,
 *          badgeKey?, featureFlag?, crumbs?, children? }
 *
 *  - path        where the link goes (null for a parent that only opens a submenu)
 *  - tab         `?tab=` value; a child is active only when path AND tab match
 *  - defaultTab  this child is also active when the page is opened with no `?tab=`
 *  - matchPaths  extra pathnames that make a top-level item active
 *  - crumbs      { pathname: label } extra breadcrumb for a matchPath (e.g. History)
 *  - permission  hidden unless can(permission) — admin passes every check
 *  - roles       hidden unless the signed-in role is listed
 *  - featureFlag hidden (not rendered, no route) unless config/features.js enables it
 *  - badgeKey    key into the nav-counts object for the small count pill
 *  - isNew       shows a small "NEW" tag next to the label
 */
import {
  LayoutDashboard, CalendarCheck, ShoppingCart, Users, ShoppingBag, Gift,
  ClipboardList, Package, Boxes, Truck, Building2, ClipboardCheck, UserCog,
  UserCheck, CalendarDays, ChartColumn, Settings, SlidersHorizontal, ShieldCheck,
  History, MessageSquare,
} from 'lucide-react';

export const ADMIN_NAV = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      {
        id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard,
        path: '/admin/dashboard', matchPaths: ['/admin/dashboard'],
        permission: 'view-dashboard',
      },
    ],
  },
  {
    id: 'front-desk',
    label: 'Front Desk',
    items: [
      {
        id: 'bookings', label: 'Bookings', icon: CalendarCheck,
        path: '/admin/appointments', matchPaths: ['/admin/appointments', '/admin/history'],
        crumbs: { '/admin/history': 'History' },
        permission: 'manage-appointments', badgeKey: 'pendingBookings',
      },
      {
        id: 'pos', label: 'Point of Sale', icon: ShoppingCart,
        path: '/admin/pos', matchPaths: ['/admin/pos'],
        featureFlag: 'pos', isNew: true,
      },
      {
        id: 'customers', label: 'Customers', icon: Users,
        path: '/admin/customers', matchPaths: ['/admin/customers'],
        permission: 'manage-customers',
      },
    ],
  },
  {
    id: 'catalog',
    label: 'Catalog & Stock',
    items: [
      {
        id: 'services', label: 'Services', icon: ShoppingBag,
        path: null, matchPaths: ['/admin/services'],
        permission: 'manage-services',
        children: [
          { id: 'services-list', label: 'Services', icon: ShoppingBag, path: '/admin/services', tab: 'services', defaultTab: true },
          { id: 'offers', label: 'Offers', icon: Gift, path: '/admin/services', tab: 'offers' },
          { id: 'recipes', label: 'Service Recipes', icon: ClipboardList, path: '/admin/services', tab: 'recipes', featureFlag: 'inventory', isNew: true },
        ],
      },
      {
        id: 'inventory', label: 'Inventory', icon: Package,
        path: null, matchPaths: ['/admin/inventory'],
        featureFlag: 'inventory', isNew: true,
        children: [
          { id: 'stock-items', label: 'Stock Items', icon: Boxes, path: '/admin/inventory', tab: 'items', defaultTab: true, badgeKey: 'lowStock' },
          { id: 'deliveries', label: 'Deliveries & Orders', icon: Truck, path: '/admin/inventory', tab: 'deliveries' },
          { id: 'suppliers', label: 'Suppliers', icon: Building2, path: '/admin/inventory', tab: 'suppliers' },
          { id: 'stock-count', label: 'Stock Count', icon: ClipboardCheck, path: '/admin/inventory', tab: 'counts' },
        ],
      },
    ],
  },
  {
    id: 'team',
    label: 'Team',
    items: [
      {
        id: 'team', label: 'Team', icon: UserCog, // formerly User Management
        path: null, matchPaths: [],
        permission: 'manage-staff',
        children: [
          { id: 'profiles', label: 'Profiles', icon: UserCheck, path: '/admin/users', tab: 'profiles', defaultTab: true },
          { id: 'schedules', label: 'Schedules & Availability', icon: CalendarDays, path: '/admin/users', tab: 'schedules' },
        ],
      },
    ],
  },
  {
    id: 'insights',
    label: 'Insights',
    items: [
      {
        id: 'reports', label: 'Reports', icon: ChartColumn,
        path: '/admin/reports', matchPaths: ['/admin/reports'],
        featureFlag: 'reports', isNew: true,
      },
    ],
  },
  {
    id: 'system',
    label: 'System',
    items: [
      {
        id: 'system', label: 'System', icon: Settings,
        path: null, matchPaths: [],
        children: [
          { id: 'settings', label: 'Settings', icon: SlidersHorizontal, path: '/admin/settings' },
          { id: 'rbac', label: 'Roles & Permissions', icon: ShieldCheck, path: '/admin/users', tab: 'rbac', roles: ['admin'] },
          { id: 'audit-logs', label: 'Audit Logs', icon: History, path: '/admin/audit-logs' },
          { id: 'sms-logs', label: 'SMS Logs', icon: MessageSquare, path: '/admin/sms-logs', featureFlag: 'sms', isNew: true },
        ],
      },
    ],
  },
];

/** Shell settings for the admin sidebar. */
export const ADMIN_NAV_META = {
  id: 'admin-sidebar',
  ariaLabel: 'Admin navigation',
  homePath: '/admin/dashboard',
  homeLabel: 'Go to Admin Dashboard',
  signOutLabel: 'Sign out of Admin Account',
  signOutMessage: 'You will be signed out of the management console.',
  collapsedKey: 'cb_admin_sidebar_collapsed',
  openKey: 'cb_admin_nav_open',
  badgeLabels: { pendingBookings: 'pending bookings', lowStock: 'low-stock items' },
};
