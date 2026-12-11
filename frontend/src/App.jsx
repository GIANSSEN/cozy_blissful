import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { NotificationProvider } from './context/NotificationContext';
import { ToastProvider } from './context/ToastContext';
import { CartProvider } from './context/CartContext';
import ProtectedRoute from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';
import { motion, AnimatePresence } from 'framer-motion';
import TopProgressBar from './components/ui/TopProgressBar';
import { FEATURES } from './config/features';

// Code-split route pages so Vite dev only transforms the active route.
// This is the biggest cold-start win: before, all 22 pages + framer-motion +
// gsap/lenis/xlsx were parsed on `npm run dev` startup.
// Resilient lazy loader: if Vite dev server restarts or chunk cache is invalidated,
// auto-reload the page once to pull the fresh module instead of crashing.
const lazyWithRetry = (componentImport) =>
  lazy(async () => {
    try {
      return await componentImport();
    } catch (error) {
      const msg = error?.message || '';
      if (
        msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('error loading dynamically imported module')
      ) {
        const reloaded = sessionStorage.getItem('vite_auto_reloaded');
        if (!reloaded) {
          sessionStorage.setItem('vite_auto_reloaded', 'true');
          window.location.reload();
          return new Promise(() => {});
        }
      }
      throw error;
    }
  });

// Public Pages
const LandingPage = lazyWithRetry(() => import('./pages/LandingPage'));
const Login = lazyWithRetry(() => import('./pages/Auth/Login'));
const Register = lazyWithRetry(() => import('./pages/Auth/Register'));
const ForgotPassword = lazyWithRetry(() => import('./pages/Auth/ForgotPassword'));
const ResetPassword = lazyWithRetry(() => import('./pages/Auth/ResetPassword'));

// Admin Pages
const AdminDashboard = lazyWithRetry(() => import('./pages/admin/AdminDashboard'));
const AdminAppointments = lazyWithRetry(() => import('./pages/admin/AdminAppointments'));
const AdminCustomers = lazyWithRetry(() => import('./pages/admin/AdminCustomers'));
const AdminServices = lazyWithRetry(() => import('./pages/admin/AdminServices'));
const AdminStaff = lazyWithRetry(() => import('./pages/admin/AdminStaff'));
const AdminUserMaintenance = lazyWithRetry(() => import('./pages/admin/AdminUserMaintenance'));
const AdminAuditLogs = lazyWithRetry(() => import('./pages/admin/AdminAuditLogs'));
const AdminSettings = lazyWithRetry(() => import('./pages/admin/AdminSettings'));
const AdminHistory = lazyWithRetry(() => import('./pages/admin/AdminHistory'));
// Placeholder pages for modules behind VITE_FEATURE_* flags (routes registered only when on)
const AdminComingSoon = lazyWithRetry(() => import('./pages/admin/AdminComingSoon'));
const AdminInventory = lazyWithRetry(() => import('./pages/admin/AdminInventory'));

// Therapist Pages
const TherapistDashboard = lazyWithRetry(() => import('./pages/therapist/TherapistDashboard'));

// Staff Pages
const StaffDashboard = lazyWithRetry(() => import('./pages/staff/StaffDashboard'));
const StaffTherapists = lazyWithRetry(() => import('./pages/staff/StaffTherapists'));
const StaffAppointments = lazyWithRetry(() => import('./pages/staff/StaffAppointments'));
const StaffComingSoon = lazyWithRetry(() => import('./pages/staff/StaffComingSoon'));
const StaffInventory = lazyWithRetry(() => import('./pages/staff/StaffInventory'));

// Client Pages
const ClientDashboard = lazyWithRetry(() => import('./pages/client/ClientDashboard'));

// Payment Pages (PayMongo)
const PaymentSuccess = lazyWithRetry(() => import('./pages/payment/PaymentSuccess'));
const PaymentCancel = lazyWithRetry(() => import('./pages/payment/PaymentCancel'));

// 404 Page
const NotFound = lazyWithRetry(() => import('./pages/NotFound'));

// Legal — public, no auth (Meta Privacy Policy URL must be crawlable)
const PrivacyPolicy = lazyWithRetry(() => import('./pages/PrivacyPolicy'));

// Lightweight route fallback — matches landing/auth luxury theme
const RouteFallback = () => (
  <div className="min-h-[100dvh] grid place-items-center" style={{ background: 'linear-gradient(135deg,#041e16 0%,#073328 55%,#0e4d38 100%)' }}>
    <div className="flex flex-col items-center gap-3">
      <img src="/cb-logo.jpg" alt="" className="w-12 h-12 rounded-full object-cover animate-pulse" style={{ border: '2px solid rgba(191,161,95,0.55)' }} />
      <p className="text-sm font-semibold text-white/70">Preparing your sanctuary…</p>
    </div>
  </div>
);

// Buttery page transition shared by landing ⇄ login ⇄ register.
// Rise + fade on enter, gentle fade on exit, so route changes feel like one
// continuous glide instead of a hard cut. Respects reduced-motion via CSS.
//
// NOTE: Never animate `filter` (e.g. blur) here. Framer Motion leaves the
// final filter value (even `blur(0px)`) as an inline style, and any non-none
// filter turns this wrapper into the containing block for ALL fixed-position
// descendants — every `fixed inset-0` modal (booking wizard, cancel,
// reschedule, payment) then sizes against the full page height instead of
// the viewport, so the dialog lands off-screen behind a blurred backdrop.
const PageTransition = ({ children }) => (
  <motion.div
    initial={{ opacity: 0, y: 14 }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: -8 }}
    transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
    className="w-full min-h-screen"
  >
    {children}
  </motion.div>
);

// Scroll restoration: every route change starts at top (instant, no fight
// with in-page smooth anchors — those use element scroll, not route change).
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  React.useEffect(() => {
    if (!hash) window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  }, [pathname, hash]);
  return null;
}

// Animated routes (needs location)
function AnimatedRoutes() {
  const location = useLocation();
  return (
    <>
      <TopProgressBar />
      <ScrollToTop />
      <AnimatePresence mode="wait">
        <Suspense fallback={<RouteFallback />}>
          <Routes location={location} key={location.pathname}>
            {/* ── Public ─────────────────────────────────────────────────────── */}
            <Route path="/" element={<PageTransition><LandingPage /></PageTransition>} />
            <Route path="/login" element={<PageTransition><Login /></PageTransition>} />
            <Route path="/register" element={<PageTransition><Register /></PageTransition>} />
            <Route path="/forgot-password" element={<PageTransition><ForgotPassword /></PageTransition>} />
            <Route path="/reset-password" element={<PageTransition><ResetPassword /></PageTransition>} />
            {/* ── Legal (public — Meta App Review requires crawlable URLs) ─────── */}
            <Route path="/privacy-policy" element={<PageTransition><PrivacyPolicy /></PageTransition>} />
            <Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />

            {/* ── Payment Callback Pages (PayMongo) — require client auth ─────── */}
            <Route
              path="/payment/success"
              element={<ProtectedRoute allowedRoles={['client']}><PageTransition><PaymentSuccess /></PageTransition></ProtectedRoute>}
            />
            <Route
              path="/payment/cancel"
              element={<ProtectedRoute allowedRoles={['client']}><PageTransition><PaymentCancel /></PageTransition></ProtectedRoute>}
            />

            {/* ── Admin ──────────────────────────────────────────────────────── */}
            <Route path="/admin/dashboard"   element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminDashboard /></PageTransition></ProtectedRoute>} />
            <Route path="/admin/appointments" element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminAppointments /></PageTransition></ProtectedRoute>} />
            <Route path="/admin/customers"   element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminCustomers /></PageTransition></ProtectedRoute>} />
            <Route path="/admin/services"    element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminServices /></PageTransition></ProtectedRoute>} />
            <Route path="/admin/staff"       element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminStaff /></PageTransition></ProtectedRoute>} />
            <Route path="/admin/users"       element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminUserMaintenance /></PageTransition></ProtectedRoute>} />
            <Route path="/admin/history"     element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminHistory /></PageTransition></ProtectedRoute>} />
            <Route path="/admin/audit-logs"  element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminAuditLogs /></PageTransition></ProtectedRoute>} />
            <Route path="/admin/settings"    element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminSettings /></PageTransition></ProtectedRoute>} />
            {/* Upcoming modules — these routes do not exist until their flag is "true" */}
            {FEATURES.pos && (
              <Route path="/admin/pos" element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminComingSoon module="pos" /></PageTransition></ProtectedRoute>} />
            )}
            {FEATURES.inventory && (
              <Route path="/admin/inventory" element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminInventory /></PageTransition></ProtectedRoute>} />
            )}
            {FEATURES.reports && (
              <Route path="/admin/reports" element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminComingSoon module="reports" /></PageTransition></ProtectedRoute>} />
            )}
            {FEATURES.sms && (
              <Route path="/admin/sms-logs" element={<ProtectedRoute allowedRoles={['admin']}><PageTransition><AdminComingSoon module="sms" /></PageTransition></ProtectedRoute>} />
            )}

            {/* ── Therapist ──────────────────────────────────────────────────── */}
            <Route path="/therapist/dashboard" element={<ProtectedRoute allowedRoles={['therapist']}><PageTransition><TherapistDashboard /></PageTransition></ProtectedRoute>} />

            {/* ── Staff ──────────────────────────────────────────────────────── */}
            <Route path="/staff/dashboard"    element={<ProtectedRoute allowedRoles={['staff']}><PageTransition><StaffDashboard /></PageTransition></ProtectedRoute>} />
            <Route path="/staff/therapists"   element={<ProtectedRoute allowedRoles={['staff']}><PageTransition><StaffTherapists /></PageTransition></ProtectedRoute>} />
            <Route path="/staff/appointments" element={<ProtectedRoute allowedRoles={['staff']}><PageTransition><StaffAppointments /></PageTransition></ProtectedRoute>} />
            {/* Upcoming modules — these routes do not exist until their flag is "true" */}
            {FEATURES.pos && (
              <Route path="/staff/pos" element={<ProtectedRoute allowedRoles={['staff']}><PageTransition><StaffComingSoon module="pos" /></PageTransition></ProtectedRoute>} />
            )}
            {FEATURES.inventory && (
              <Route path="/staff/inventory" element={<ProtectedRoute allowedRoles={['staff']}><PageTransition><StaffInventory /></PageTransition></ProtectedRoute>} />
            )}

            {/* ── Client ─────────────────────────────────────────────────────── */}
            {/* /booking/dashboard redirects to canonical /client/dashboard (MED-7) */}
            <Route path="/booking/dashboard" element={<Navigate to="/client/dashboard" replace />} />
            <Route path="/client/dashboard"  element={<ProtectedRoute allowedRoles={['client']}><PageTransition><ClientDashboard /></PageTransition></ProtectedRoute>} />

            {/* 404 — proper Not Found page instead of silent redirect (HIGH-4) */}
            <Route path="*" element={<PageTransition><NotFound /></PageTransition>} />
          </Routes>
        </Suspense>
      </AnimatePresence>
    </>
  );
}

function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <NotificationProvider>
          <ToastProvider>
            <CartProvider>
              <BrowserRouter>
                <ErrorBoundary>
                  <AnimatedRoutes />
                </ErrorBoundary>
              </BrowserRouter>
            </CartProvider>
          </ToastProvider>
        </NotificationProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}

export default App;
