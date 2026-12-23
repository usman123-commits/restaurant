import { isDineIn, isPhoneCall } from './orderTabs.js';

const ONES = [
  '', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE',
  'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN',
  'SEVENTEEN', 'EIGHTEEN', 'NINETEEN',
];
const TENS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];
const SCALES = ['', 'THOUSAND', 'MILLION', 'BILLION'];

function chunkToWords(n) {
  const parts = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds > 0) {
    parts.push(`${ONES[hundreds]} HUNDRED`);
  }
  if (rem > 0) {
    if (parts.length > 0) parts.push('AND');
    if (rem < 20) {
      parts.push(ONES[rem]);
    } else {
      const t = TENS[Math.floor(rem / 10)];
      const o = ONES[rem % 10];
      parts.push(o ? `${t} ${o}` : t);
    }
  }
  return parts.join(' ');
}

/**
 * Convert a numeric amount to uppercase English words (e.g. 570 -> "FIVE HUNDRED AND SEVENTY").
 */
export function amountInWords(amount) {
  const num = Math.round(Math.abs(Number(amount) || 0));
  if (num === 0) return 'ZERO';

  const groups = [];
  let remaining = num;
  let scaleIdx = 0;

  while (remaining > 0 && scaleIdx < SCALES.length) {
    const chunk = remaining % 1000;
    if (chunk > 0) {
      const words = chunkToWords(chunk);
      groups.unshift(SCALES[scaleIdx] ? `${words} ${SCALES[scaleIdx]}` : words);
    }
    remaining = Math.floor(remaining / 1000);
    scaleIdx += 1;
  }

  return groups.join(' ');
}

/**
 * Normalize order items from array, JSON string, or comma-separated string.
 */
export function parseReceiptItems(items) {
  if (!items) return [];
  let list = [];
  if (Array.isArray(items)) {
    list = items;
  } else if (typeof items === 'string') {
    try {
      const parsed = JSON.parse(items);
      list = Array.isArray(parsed) ? parsed : [];
    } catch {
      list = items
        .split(',')
        .map((s) => ({ name: s.trim() }))
        .filter((i) => i.name);
    }
  }

  return list.map((item) => {
    const qty = Math.max(1, Number(item?.quantity ?? item?.qty ?? 1) || 1);
    const name = String(item?.name || item?.item || item || '').trim() || 'Item';
    const unitPrice = Number(item?.price ?? 0) || 0;
    return {
      name,
      qty,
      unitPrice,
      lineTotal: qty * unitPrice,
    };
  });
}

/**
 * Build a normalized receipt data object from an Order document/payload.
 */
export function buildReceiptData(order = {}, options = {}) {
  const items = parseReceiptItems(order.items);
  const totalQty = items.reduce((sum, it) => sum + it.qty, 0);
  const deliveryCharge = Number(order.deliveryCharge || 0) || 0;
  const itemsSum = items.reduce((sum, it) => sum + it.lineTotal, 0);
  const total =
    order.totalAmount != null && !isNaN(Number(order.totalAmount))
      ? Number(order.totalAmount)
      : itemsSum + deliveryCharge;
  const subtotal = itemsSum > 0 ? itemsSum : Math.max(0, total - deliveryCharge);

  const receivedAmount =
    order.receivedAmount != null && !isNaN(Number(order.receivedAmount))
      ? Number(order.receivedAmount)
      : total;
  const returnAmount = Math.max(0, receivedAmount - total);

  const dineIn = isDineIn(order);
  const phoneCall = isPhoneCall(order);
  const orderTypeLabel = dineIn ? 'Dine In' : phoneCall ? 'On Call' : 'Delivery';

  const rawPhone = String(order.phone || '').trim();
  const phone = rawPhone && rawPhone.toLowerCase() !== 'not_provided' ? rawPhone : '';

  const timestamp = order.timestamp ? new Date(order.timestamp) : new Date();
  const validDate = isNaN(timestamp.getTime()) ? new Date() : timestamp;

  return {
    invoiceTitle: options.invoiceTitle || 'INVOICE',
    restaurantName: options.restaurantName || 'OTTO Food On Wheels',
    restaurantAddress:
      options.restaurantAddress ||
      'Gondal Arcade Main Margalla Enclave Road, Kuri Road, Islamabad',
    termsTitle: options.termsTitle || 'Terms & Conditions:-',
    termsText: options.termsText || 'No Return, No Refund, No Exchange',
    footerText: options.footerText || '*Thank you, Visit Again*',
    orderId: String(order.orderId || '---'),
    orderTypeLabel,
    isDineIn: dineIn,
    timestamp: validDate.toISOString(),
    customerName: String(order.profileName || (dineIn ? 'DINE IN' : 'Customer')).trim(),
    phone,
    deliveryAddress: String(order.deliveryAddress || '').trim(),
    deliveryArea: String(order.deliveryArea || '').trim(),
    notes: String(order.notes || '').trim(),
    paidBy: String(order.paymentMethod || 'Cash').trim(),
    items,
    totalQty,
    subtotal,
    deliveryCharge,
    total,
    totalInWords: amountInWords(total),
    receivedAmount,
    returnAmount,
  };
}
