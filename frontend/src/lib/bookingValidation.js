// Client-side mirror of POST /booking/store rules (ClientController@store).
// Keeping these in one place means the UI rejects exactly what the server
// would reject, with the same wording, before a request is ever sent.

export const SALON_OPEN_MIN = 9 * 60;   // 9:00 AM
export const SALON_CLOSE_MIN = 21 * 60; // 9:00 PM
export const LIMITS = { name: 150, address: 500, notes: 2000, minAddress: 8, maxServices: 10 };

// "0917 123 4567", "+63 917-123-4567", "639171234567" → "09171234567"; null if invalid.
export const normalizePhPhone = (raw) => {
  const compact = String(raw || '').replace(/[\s\-()]/g, '');
  const m = compact.match(/^(?:\+?63|0)?(9\d{9})$/);
  return m ? `0${m[1]}` : null;
};

// Pretty-print a phone while typing: 0917 123 4567
export const formatPhPhoneInput = (raw) => {
  const v = String(raw || '');
  if (v.trim().startsWith('+')) return v.replace(/[^\d+\s]/g, '').slice(0, 17);
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 4) return d;
  if (d.length <= 7) return `${d.slice(0, 4)} ${d.slice(4)}`;
  return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
};

const NAME_RE = /^[\p{L}][\p{L}\p{M}'’.\- ]*$/u;
const HTML_RE = /<[^>]*>/;

/** Field-level errors for the details step. Returns { field: message }. */
export const validateDetails = ({ name, phone, address, notes, serviceType }) => {
  const e = {};
  const n = String(name || '').trim();
  if (!n) e.name = 'Please provide your full name.';
  else if (n.length < 2) e.name = 'Full name must be at least 2 characters.';
  else if (n.length > LIMITS.name) e.name = `Name is too long (max ${LIMITS.name} characters).`;
  else if (!NAME_RE.test(n)) e.name = 'Use letters only (spaces, dots, hyphens and apostrophes are fine).';

  if (!String(phone || '').trim()) e.phone = 'Please provide your mobile number.';
  else if (!normalizePhPhone(phone)) e.phone = 'Enter a valid PH mobile number (e.g. 0917 123 4567).';

  const a = String(address || '').trim();
  if (serviceType === 'home_service') {
    if (!a) e.address = 'Your complete address is required for Home Service.';
    else if (a.length < LIMITS.minAddress) e.address = 'Address is too short — include unit/street, barangay and city.';
  }
  if (!e.address && a.length > LIMITS.address) e.address = `Address is too long (max ${LIMITS.address} characters).`;

  const t = String(notes || '');
  if (t.length > LIMITS.notes) e.notes = `Requests are too long (max ${LIMITS.notes} characters).`;
  else if (HTML_RE.test(t)) e.notes = 'Special requests cannot contain HTML tags like < >.';

  return e;
};

/** Validates the chosen slot. Returns an error string or ''. */
export const validateSchedule = ({ date, time, totalDuration }) => {
  if (!date || !time) return 'Please choose both a date and an available time slot.';
  const picked = new Date(`${date}T${time}:00`);
  if (Number.isNaN(picked.getTime())) return 'Invalid date or time selected. Please pick again.';
  if (picked <= new Date()) return 'That slot is already in the past. Please choose a future time.';
  const [h, m] = time.split(':').map(Number);
  const start = h * 60 + m;
  if (start < SALON_OPEN_MIN || start + Math.max(15, totalDuration || 0) > SALON_CLOSE_MIN) {
    return 'Your visit must fit within salon hours (9:00 AM – 9:00 PM). Pick an earlier slot or remove a treatment.';
  }
  return '';
};

/** Turn a Laravel 422 payload into { field: message } keyed by our form fields. */
export const mapServerErrors = (errors) => {
  if (!errors || typeof errors !== 'object') return {};
  const keyMap = { client_name: 'name', client_phone: 'phone', client_address: 'address', notes: 'notes' };
  const out = {};
  Object.entries(errors).forEach(([k, v]) => {
    const field = keyMap[k];
    if (field) out[field] = Array.isArray(v) ? v[0] : String(v);
  });
  return out;
};
