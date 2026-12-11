import React from 'react';
import SidebarShell from './nav/SidebarShell';
import { STAFF_NAV, STAFF_NAV_META } from '../config/staffNav';

/**
 * Staff sidebar — the same SidebarShell as the admin portal, fed with the staff config.
 * Menu items live in config/staffNav.js; layout and behaviour in nav/SidebarShell.jsx.
 */
const StaffSidebar = ({ isOpen, onClose, onOpen, counts }) => (
  <SidebarShell
    groups={STAFF_NAV}
    meta={STAFF_NAV_META}
    isOpen={isOpen}
    onClose={onClose}
    onOpen={onOpen}
    counts={counts}
  />
);

export default StaffSidebar;
