import { isDineIn, isPhoneCall } from './orderTabs.js';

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
  const deliveryCharge = Number(order.deliveryCharge || 0) || 0;
  const itemsSum = items.reduce((sum, it) => sum + it.lineTotal, 0);
  const total =
    order.totalAmount != null && !isNaN(Number(order.totalAmount))
      ? Number(order.totalAmount)
      : itemsSum + deliveryCharge;
  const subtotal = itemsSum > 0 ? itemsSum : Math.max(0, total - deliveryCharge);

  const dineIn = isDineIn(order);
  const phoneCall = isPhoneCall(order);
  const orderTypeLabel = dineIn ? 'Dine In' : phoneCall ? 'On Call' : 'Delivery';

  const rawPhone = String(order.phone || '').trim();
  const phone = rawPhone && rawPhone.toLowerCase() !== 'not_provided' ? rawPhone : '';

  const timestamp = order.timestamp ? new Date(order.timestamp) : new Date();
  const validDate = isNaN(timestamp.getTime()) ? new Date() : timestamp;

  return {
    restaurantName: options.restaurantName || 'OTTO food on Wheels',
    restaurantSubtitle: options.restaurantSubtitle || 'Order Receipt',
    footerText: options.footerText || 'Thank you for your order!',
    orderId: String(order.orderId || '---'),
    orderTypeLabel,
    isDineIn: dineIn,
    timestamp: validDate.toISOString(),
    customerName: String(order.profileName || (dineIn ? 'Dine-In Customer' : 'Customer')).trim(),
    phone,
    deliveryAddress: String(order.deliveryAddress || '').trim(),
    deliveryArea: String(order.deliveryArea || '').trim(),
    notes: String(order.notes || '').trim(),
    items,
    subtotal,
    deliveryCharge,
    total,
  };
}
