import API from './axios';

// ── Online channels offered through PayMongo hosted checkout ───────────────
// `id` is the PayMongo payment_method_type. `app` is what the client opens to approve.
export const PAYMENT_METHODS = {
  gcash: {
    id: 'gcash',
    label: 'GCash',
    app: 'GCash app',
    description: 'Approve the payment in your GCash app.',
    color: '#0059ff',
  },
  paymaya: {
    id: 'paymaya',
    label: 'Maya',
    app: 'Maya app',
    description: 'Approve the payment in your Maya app.',
    color: '#00a86b',
  },
  qrph: {
    id: 'qrph',
    label: 'QR Ph',
    app: 'banking app',
    description: 'Scan a QR code with any Philippine bank or e-wallet app.',
    color: '#6d28d9',
  },
};

export const PAYMENT_METHOD_LIST = Object.values(PAYMENT_METHODS);

/** The PayMongo method to pre-select for a booking's stored payment channel. */
export const defaultMethodFor = (stored) => {
  const m = String(stored || '').toLowerCase();
  if (m.includes('maya')) return 'paymaya';
  if (m.includes('qr')) return 'qrph';
  return 'gcash';
};

/** "Sat, Dec 12 · 2:00 PM" — never "Invalid Date". */
export const formatSchedule = (value) => {
  if (!value) return '';
  const d = new Date(typeof value === 'string' && !value.includes('T') ? value.replace(' ', 'T') : value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} · ${d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}`;
};

/** Online simulator exists only on a local backend; never show it in a production build. */
export const PAYMENT_SANDBOX_ENABLED = Boolean(import.meta.env.DEV);

export const formatPeso = (value) =>
  `₱${Number(value || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const bookingRef = (id) => `#${String(id || 0).padStart(5, '0')}`;

/** Readable label for any stored payment channel. */
export const paymentChannelLabel = (raw) => {
  const m = String(raw || '').toLowerCase();
  if (m.includes('gcash')) return 'GCash';
  if (m.includes('maya')) return 'Maya';
  if (m.includes('qr')) return 'QR Ph';
  if (m === 'cash') return 'Cash';
  return 'Online payment';
};

/** Best human message from an API error. */
export const paymentErrorMessage = (err, fallback = 'Something went wrong. Please try again.') => {
  if (!err?.response) return "We couldn't reach the server. Check your internet connection and try again.";
  return err.response.data?.message || fallback;
};

// ── What is still owed on a booking, and whether it can be paid online ─────
export async function getPaymentSummary(appointmentId) {
  const res = await API.get('/payment/summary', { params: { appointment_id: appointmentId } });
  return res.data;
}

// ── Open a PayMongo checkout (any older one is closed by the server) ───────
export async function createCheckoutSession({ appointmentId, appointmentIds, paymentMethodTypes }) {
  const res = await API.post('/payment/create-checkout-session', {
    appointment_id:       appointmentId,
    appointment_ids:      appointmentIds,
    payment_method_types: paymentMethodTypes,
    frontend_url:         typeof window !== 'undefined' ? window.location.origin : undefined,
  });
  return res.data; // { checkout_url, session_id, appointment_ids, total_amount, expires_at }
}

// ── Client came back without paying: close the checkout, keep the booking ──
export async function cancelCheckout(appointmentId) {
  const res = await API.post('/payment/cancel-checkout', { appointment_id: appointmentId });
  return res.data; // same shape as getPaymentSummary
}

// ── Poll session status ────────────────────────────────────────────────────
export async function getSessionStatus(sessionId) {
  const res = await API.get(`/payment/session-status/${sessionId}`);
  return res.data; // { session_id, status, paid }
}

// ── Verify a booking's payment (asks PayMongo if the webhook is late) ──────
export async function verifyPayment(appointmentId) {
  const res = await API.get('/payment/verify', { params: { appointment_id: appointmentId } });
  return res.data;
}

// ── Local development only: confirm a payment without PayMongo ─────────────
export async function simulateTestPayment({ appointmentId, paymentMethod = 'gcash' }) {
  const res = await API.post('/payment/simulate-test-payment', {
    appointment_id: appointmentId,
    payment_method: paymentMethod,
  });
  return res.data;
}
