// Payment methods supported on Orders and Dashboard payment analytics.
// Plain JS (imported by both server/ and src/).

export const PAYMENT_METHODS = [
  'Easypaisa',
  'JazzCash',
  'Bank Transfer',
  'NayaPay',
  'SadaPay',
  'By Hand',
  'Pending',
  'Others',
];

export const ONLINE_PAYMENT_METHODS = new Set([
  'Easypaisa',
  'JazzCash',
  'Bank Transfer',
  'NayaPay',
  'SadaPay',
]);

const CANONICAL_BY_LOWER = Object.fromEntries(
  PAYMENT_METHODS.map((m) => [m.toLowerCase().replace(/\s+/g, ''), m])
);

export function normalizePaymentMethod(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'By Hand';
  const key = s.toLowerCase().replace(/\s+/g, '');
  return CANONICAL_BY_LOWER[key] || 'Others';
}
