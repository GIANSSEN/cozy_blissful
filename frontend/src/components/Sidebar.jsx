import React from 'react';
import SidebarShell from './nav/SidebarShell';
import { ADMIN_NAV, ADMIN_NAV_META } from '../config/adminNav';

/**
 * Admin sidebar — the shared SidebarShell fed with the admin nav config.
 * Menu items live in config/adminNav.js; layout and behaviour in nav/SidebarShell.jsx.
 */
const Sidebar = ({ isOpen, onClose, onOpen, counts }) => (
  <SidebarShell
    groups={ADMIN_NAV}
    meta={ADMIN_NAV_META}
    isOpen={isOpen}
    onClose={onClose}
    onOpen={onOpen}
    counts={counts}
  />
);

export default Sidebar;
