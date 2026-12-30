import { Router } from 'express';
import { Order, Conversation } from '../models.js';
import { ORDER_TABS, ORDER_TYPES, getTab, tabMongoFilter } from '../shared/orderTabs.js';
import { normalizePaymentMethod } from '../shared/paymentMethods.js';
import { clampLimit, parseCursor, fetchPage, timeRange, searchFilter, escapeRegex, and } from '../lib/paging.js';
import { userFilter, userIdOf } from '../lib/tenant.js';
import { verifyUserPassword } from '../lib/passwords.js';

const router = Router();

// Live kitchen queues (tabs marked `active`): never hide an order behind "Load more".
const ACTIVE_TAB_LIMIT = 500;

const SEARCH_FIELDS = ['orderId', 'profileName', 'phone', 'items.name', 'deliveryAddress', 'notes'];

function baseFilter(req) {
  // Date + search + current user apply to both the list and the tab counts; the tab only to the list.
  return and(userFilter(req), timeRange(req.query.from, req.query.to), searchFilter(req.query.q, SEARCH_FIELDS));
}

function tabCounts(base) {
  return Promise.all(
    ORDER_TABS.map(async ({ name }) => [name, await Order.countDocuments(and(base, tabMongoFilter(name)))])
  ).then(Object.fromEntries);
}

async function orderSummary(base) {
  const [row] = await Order.aggregate([
    { $match: base },
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        totalAmount: {
          $sum: {
            $cond: [
              { $ne: [{ $toLower: { $ifNull: ['$status', ''] } }, 'cancelled'] },
              { $ifNull: ['$totalAmount', 0] },
              0,
            ],
          },
        },
      },
    },
  ]);
  return {
    totalOrders: row?.totalOrders || 0,
    totalAmount: Math.round((row?.totalAmount || 0) * 100) / 100,
  };
}

async function tabPage(tab, base, limitParam, cursor) {
  const limit = tab.active ? ACTIVE_TAB_LIMIT : clampLimit(limitParam, 20, 100);
  const page = await fetchPage(Order, and(base, tabMongoFilter(tab.name)), { limit, cursor });
  return { orders: page.items, hasMore: page.hasMore, nextCursor: page.nextCursor };
}

// GET /api/orders?tab=All&from=<ISO>&to=<ISO>&q=&limit=20&before=<cursor>
//   -> { orders, hasMore, nextCursor, counts? }   (counts only on the first page)
// Without `limit` it returns the legacy plain array of every order.
router.get('/', async (req, res) => {
  try {
    if (req.query.limit === undefined) {
      const orders = await Order.find(userFilter(req)).sort({ timestamp: -1 }).lean();
      return res.json(orders);
    }

    const cursor = parseCursor(req.query.before);
    const base = baseFilter(req);
    const [page, counts, summary] = await Promise.all([
      tabPage(getTab(req.query.tab), base, req.query.limit, cursor),
      cursor ? null : tabCounts(base),
      cursor ? null : orderSummary(base),
    ]);
    res.json({ ...page, ...(counts && { counts }), ...(summary && { summary }) });
  } catch (err) {
    console.error('Error fetching orders:', err.message);
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

// GET /api/orders/tabs?from=<ISO>&to=<ISO>&q=&limit=20
//   -> { [tabName]: <same payload as GET /api/orders?tab=<tabName>> }
// First page of every tab in one request, so the dashboard can pre-fill its cache
// and switching tabs is instant. Counts are computed once and shared.
router.get('/tabs', async (req, res) => {
  try {
    const base = baseFilter(req);
    const [pages, counts, summary] = await Promise.all([
      Promise.all(ORDER_TABS.map((tab) => tabPage(tab, base, req.query.limit, null))),
      tabCounts(base),
      orderSummary(base),
    ]);
    res.json(Object.fromEntries(ORDER_TABS.map((tab, i) => [tab.name, { ...pages[i], counts, summary }])));
  } catch (err) {
    console.error('Error fetching order tabs:', err.message);
    res.status(500).json({ error: 'Failed to fetch order tabs' });
  }
});

// GET /api/orders/customers?q=... -> matching customer phone numbers + names for autocomplete
router.get('/customers', async (req, res) => {
  try {
    const raw = String(req.query.q || '').trim().slice(0, 40);
    if (!raw) return res.json({ customers: [] });
    const digits = raw.replace(/\D/g, '').slice(0, 12);

    const clauses = [];
    if (digits) {
      const spaced = (d) => d.split('').map(escapeRegex).join('\\s*');
      const patterns = [spaced(digits)];
      // Match both local 03xx... and WhatsApp 923xx... formats (with or without spaces)
      if (digits.startsWith('0') && digits.length > 1) {
        patterns.push(spaced('92' + digits.slice(1)));
      } else if (digits.startsWith('92') && digits.length > 2) {
        patterns.push(spaced('0' + digits.slice(2)));
      }
      clauses.push({ phone: { $regex: new RegExp(patterns.join('|'), 'i') } });
    }
    if (/[a-zA-Z]/.test(raw)) {
      clauses.push({ profileName: { $regex: new RegExp(escapeRegex(raw), 'i') } });
    }
    if (!clauses.length) return res.json({ customers: [] });

    const validPhone = { $regex: /\d{7,}/, $not: /dine|not_provided/i };
    const matchFilter = { ...userFilter(req), phone: validPhone, ...(clauses.length === 1 ? clauses[0] : { $or: clauses }) };

    const [orderMatches, convMatches] = await Promise.all([
      Order.aggregate([
        { $match: matchFilter },
        { $sort: { timestamp: -1 } },
        { $group: { _id: '$phone', profileName: { $first: '$profileName' }, timestamp: { $first: '$timestamp' } } },
        { $sort: { timestamp: -1 } },
        { $limit: 10 },
      ]),
      Conversation.aggregate([
        { $match: matchFilter },
        { $sort: { timestamp: -1 } },
        { $group: { _id: '$phone', profileName: { $first: '$profileName' }, timestamp: { $first: '$timestamp' } } },
        { $sort: { timestamp: -1 } },
        { $limit: 10 },
      ]),
    ]);

    const byPhone = new Map();
    for (const row of [...orderMatches, ...convMatches]) {
      const phone = String(row._id || '').trim();
      if (!phone || !/\d{7,}/.test(phone)) continue;
      const name = String(row.profileName || '').trim();
      const existing = byPhone.get(phone);
      if (!existing || (!existing.profileName && name)) {
        byPhone.set(phone, { phone, profileName: /dine-in customer/i.test(name) ? '' : name });
      }
    }

    res.json({ customers: [...byPhone.values()].slice(0, 8) });
  } catch (err) {
    console.error('Error searching customers:', err.message);
    res.status(500).json({ error: 'Failed to search customers' });
  }
});

// POST /api/orders - manually create a new order (Dine-In, etc.)
router.post('/', async (req, res) => {
  try {
    const {
      profileName = 'Dine-In Customer',
      phone = '',
      items = [],
      totalAmount,
      deliveryAddress = 'Dine In',
      deliveryArea = '',
      deliveryCharge = 0,
      paymentMethod = 'By Hand',
      notes = '',
      status = 'preparing',
      orderType = 'dine_in', // this endpoint backs the dashboard's New Order form
      timestamp: clientTimestamp,
    } = req.body;

    if (!ORDER_TYPES.includes(orderType)) {
      return res.status(400).json({ error: `orderType must be one of: ${ORDER_TYPES.join(', ')}` });
    }
    // Phone orders go out with a rider: they need a delivery area.
    if (orderType === 'phone_call') {
      if (!String(deliveryArea || '').trim()) {
        return res.status(400).json({ error: 'Delivery area is required for phone orders' });
      }
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Order must contain at least one item' });
    }

    const orderId = `OTTO-${Date.now()}`;
    let timestamp = new Date();
    if (clientTimestamp) {
      const parsed = new Date(clientTimestamp);
      if (isNaN(parsed.getTime())) {
        return res.status(400).json({ error: 'Invalid order date' });
      }
      timestamp = parsed;
    }

    const parsedItems = items.map((it) => ({
      name:  it.name || it.item || '',
      qty:   Number(it.qty) || 1,
      price: Number(it.price) || 0,
    }));

    const computedTotal =
      totalAmount != null && !isNaN(Number(totalAmount))
        ? Number(totalAmount)
        : parsedItems.reduce((sum, it) => sum + it.price * it.qty, 0);

    const finalPhone = phone && phone.trim() ? phone.trim() : 'not_provided';

    const order = await Order.create({
      userId: userIdOf(req),
      orderId,
      timestamp,
      phone: finalPhone,
      profileName: profileName.trim() || (orderType === 'phone_call' ? 'Phone Customer' : orderType === 'take_away' ? 'TakeAway Customer' : 'Dine-In Customer'),
      items: parsedItems,
      totalAmount: computedTotal,
      deliveryAddress: orderType === 'dine_in' ? (deliveryAddress.trim() || 'Dine In') : deliveryAddress.trim(),
      deliveryArea: orderType === 'phone_call' ? String(deliveryArea || '').trim() : '',
      deliveryCharge: orderType === 'phone_call' ? (Number(deliveryCharge) || 0) : 0,
      paymentMethod: normalizePaymentMethod(paymentMethod),
      orderType,
      status: status.toLowerCase() || 'preparing',
      statusHistory: [{ status: status.toLowerCase() || 'preparing', at: timestamp, by: 'dashboard' }],
      notes: notes.trim() || '',
    });

    res.json({ success: true, message: 'Order created successfully', order });
  } catch (err) {
    console.error('Error creating order:', err.message);
    res.status(500).json({ error: 'Failed to create order' });
  }
});

// PATCH /api/orders/:orderId/status - update status for an order
router.patch('/:orderId/status', async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ error: 'Status is required' });
    }

    const order = await Order.findOne({ ...userFilter(req), orderId });
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    // Validate status transition
    const allowedTransitions = {
      preparing:  ['preparing', 'on_the_way', 'delivered', 'cancelled'],
      on_the_way: ['on_the_way', 'delivered'],
      delivered:  ['delivered'],
      cancelled:  ['cancelled'],
    };

    const currentStatus = order.status;
    const targetStatus = status.toLowerCase();
    const allowed = allowedTransitions[currentStatus] || ['preparing', 'on_the_way', 'delivered', 'cancelled'];

    if (!allowed.includes(targetStatus)) {
      return res.status(400).json({
        error: `Invalid status transition from "${currentStatus}" to "${targetStatus}".`,
      });
    }

    if (targetStatus !== currentStatus) {
      order.status = targetStatus;
      order.statusHistory.push({ status: targetStatus, at: new Date(), by: 'dashboard' });
      await order.save();
    }

    res.json({ success: true, orderId, status: targetStatus });
  } catch (err) {
    console.error('Error updating order status:', err.message);
    res.status(500).json({ error: 'Failed to update order status' });
  }
});

async function checkPassword(req, res) {
  const password = req.body?.password;
  if (!password) {
    res.status(400).json({ error: 'Password is required' });
    return false;
  }
  const ok = await verifyUserPassword(req.user?.userId, password);
  if (!ok) {
    res.status(401).json({ error: 'Invalid password' });
    return false;
  }
  return true;
}

// PUT /api/orders/:orderId - update an existing order (requires dashboard login password)
router.put('/:orderId', async (req, res) => {
  try {
    if (!(await checkPassword(req, res))) return;

    const { orderId } = req.params;
    const order = await Order.findOne({ ...userFilter(req), orderId });
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const {
      profileName,
      phone = '',
      items = [],
      totalAmount,
      deliveryAddress = '',
      deliveryArea = '',
      deliveryCharge = 0,
      paymentMethod = order.paymentMethod || 'By Hand',
      notes = '',
      status,
      orderType = order.orderType || 'dine_in',
      timestamp: clientTimestamp,
    } = req.body;

    if (!ORDER_TYPES.includes(orderType)) {
      return res.status(400).json({ error: `orderType must be one of: ${ORDER_TYPES.join(', ')}` });
    }
    if (orderType === 'phone_call' && !String(deliveryArea || '').trim()) {
      return res.status(400).json({ error: 'Delivery area is required for phone orders' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Order must contain at least one item' });
    }

    if (clientTimestamp) {
      const parsed = new Date(clientTimestamp);
      if (isNaN(parsed.getTime())) {
        return res.status(400).json({ error: 'Invalid order date' });
      }
      order.timestamp = parsed;
    }

    const parsedItems = items.map((it) => ({
      name:  it.name || it.item || '',
      qty:   Number(it.qty) || 1,
      price: Number(it.price) || 0,
    }));

    const computedTotal =
      totalAmount != null && !isNaN(Number(totalAmount))
        ? Number(totalAmount)
        : parsedItems.reduce((sum, it) => sum + it.price * it.qty, 0);

    const trimmedName = String(profileName || '').trim();
    order.orderType = orderType;
    order.phone = phone && phone.trim() ? phone.trim() : 'not_provided';
    order.profileName = trimmedName || (orderType === 'phone_call' ? 'Phone Customer' : orderType === 'take_away' ? 'TakeAway Customer' : 'Dine-In Customer');
    order.items = parsedItems;
    order.totalAmount = computedTotal;
    order.deliveryAddress = orderType === 'dine_in' ? (String(deliveryAddress || '').trim() || 'Dine In') : String(deliveryAddress || '').trim();
    order.deliveryArea = orderType === 'phone_call' ? String(deliveryArea || '').trim() : '';
    order.deliveryCharge = orderType === 'phone_call' ? (Number(deliveryCharge) || 0) : 0;
    order.paymentMethod = normalizePaymentMethod(paymentMethod);
    order.notes = String(notes || '').trim();

    if (status) {
      const nextStatus = String(status).toLowerCase();
      if (!['preparing', 'on_the_way', 'delivered', 'cancelled'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Invalid order status' });
      }
      if (nextStatus !== order.status) {
        order.status = nextStatus;
        order.statusHistory.push({ status: nextStatus, at: new Date(), by: 'dashboard' });
      }
    }

    await order.save();
    res.json({ success: true, message: 'Order updated successfully', order });
  } catch (err) {
    console.error('Error updating order:', err.message);
    res.status(500).json({ error: 'Failed to update order' });
  }
});

// DELETE /api/orders/:orderId - delete an order (requires dashboard login password)
router.delete('/:orderId', async (req, res) => {
  try {
    if (!(await checkPassword(req, res))) return;

    const { orderId } = req.params;
    const deleted = await Order.findOneAndDelete({ ...userFilter(req), orderId });
    if (!deleted) {
      return res.status(404).json({ error: 'Order not found' });
    }

    res.json({ success: true, message: 'Order deleted successfully', orderId });
  } catch (err) {
    console.error('Error deleting order:', err.message);
    res.status(500).json({ error: 'Failed to delete order' });
  }
});

export default router;
