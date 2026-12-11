import { CalendarCheck, Archive } from 'lucide-react';

/** The two Bookings views shown as <PageTabs> on /admin/appointments and /admin/history. */
export const BOOKING_VIEWS = [
  { label: 'Active', to: '/admin/appointments', icon: CalendarCheck },
  { label: 'History', to: '/admin/history', icon: Archive },
];
