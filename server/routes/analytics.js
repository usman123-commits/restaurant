import { Router } from 'express';
import { Order, Conversation, MenuItem } from '../models.js';
import { userFilter } from '../lib/tenant.js';

const router = Router();

// GET /api/analytics
router.get('/', async (req, res) => {
  try {
    const scope = userFilter(req);
    // only the fields used below; conversations: just the distinct phone numbers (loading
    // every chat with all its messages made this slow enough to time out)
    const [orders, convPhones, menuItems] = await Promise.all([
      Order.find(scope, { timestamp: 1, totalAmount: 1, items: 1, phone: 1 }).lean(),
      Conversation.distinct('phone', scope),
      MenuItem.find(scope, { item: 1, price: 1, category: 1 }).lean(),
    ]);

    // Build menu lookup map
    const menuMap = {};
    for (const m of menuItems) {
      menuMap[m.item.toLowerCase().trim()] = m;
    }

    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];

    // Basic stats
    const totalOrders  = orders.length;
    const totalRevenue = orders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;

    // Today's stats
    const todayOrders  = orders.filter((o) => new Date(o.timestamp).toISOString().split('T')[0] === todayStr);
    const todayRevenue = todayOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);

    // Optional customer filter (?phone=...) for Revenue Trends / Orders by Hour
    const normalizeDigits = (p) => {
      let d = String(p || '').replace(/\D/g, '');
      if (d.startsWith('92') && d.length === 12) d = '0' + d.slice(2);
      return d;
    };
    const filterDigits = normalizeDigits(req.query.phone);
    const seriesOrders = filterDigits
      ? orders.filter((o) => normalizeDigits(o.phone) === filterDigits)
      : orders;

    // Revenue & count per date
    const dateRevenueMap = {};
    const dateCountMap   = {};
    for (const o of seriesOrders) {
      const d = new Date(o.timestamp);
      if (!isNaN(d)) {
        const dateStr = d.toISOString().split('T')[0];
        dateRevenueMap[dateStr] = (dateRevenueMap[dateStr] || 0) + (o.totalAmount || 0);
        dateCountMap[dateStr]   = (dateCountMap[dateStr]   || 0) + 1;
      }
    }

    // Continuous 30-day series ending today (legacy default)
    const ordersByDay = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      ordersByDay.push({
        date:      dateStr,
        day:       d.toLocaleDateString('en-US', { weekday: 'short' }),
        shortDate: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        count:     dateCountMap[dateStr]   || 0,
        revenue:   Math.round((dateRevenueMap[dateStr] || 0) * 100) / 100,
      });
    }

    // Flexible revenue series for ?from=YYYY-MM-DD&to=YYYY-MM-DD (daily up to 62 days, monthly beyond)
    let revenueSeries = ordersByDay;
    let revenueBucket = 'day';
    const parseLocalDate = (s) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
      if (!m) return null;
      const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
      return isNaN(dt) ? null : dt;
    };
    const fromDt = parseLocalDate(req.query.from);
    const toDt = parseLocalDate(req.query.to);
    if (fromDt && toDt && fromDt <= toDt) {
      const spanDays = Math.round((toDt - fromDt) / (24 * 60 * 60 * 1000)) + 1;
      if (spanDays <= 62) {
        revenueBucket = 'day';
        revenueSeries = [];
        for (let t = new Date(fromDt); t <= toDt; t.setUTCDate(t.getUTCDate() + 1)) {
          const dateStr = t.toISOString().split('T')[0];
          revenueSeries.push({
            date:      dateStr,
            day:       t.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
            shortDate: t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
            count:     dateCountMap[dateStr]   || 0,
            revenue:   Math.round((dateRevenueMap[dateStr] || 0) * 100) / 100,
            bucket:    'day',
          });
        }
      } else {
        revenueBucket = 'month';
        const monthRevenueMap = {};
        const monthCountMap = {};
        for (const [dateStr, rev] of Object.entries(dateRevenueMap)) {
          const mk = dateStr.slice(0, 7);
          monthRevenueMap[mk] = (monthRevenueMap[mk] || 0) + rev;
          monthCountMap[mk] = (monthCountMap[mk] || 0) + (dateCountMap[dateStr] || 0);
        }
        revenueSeries = [];
        const cur = new Date(Date.UTC(fromDt.getUTCFullYear(), fromDt.getUTCMonth(), 1));
        const endMonth = new Date(Date.UTC(toDt.getUTCFullYear(), toDt.getUTCMonth(), 1));
        while (cur <= endMonth) {
          const mk = cur.toISOString().slice(0, 7);
          revenueSeries.push({
            date:      `${mk}-01`,
            shortDate: cur.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
            label:     cur.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }),
            count:     monthCountMap[mk]   || 0,
            revenue:   Math.round((monthRevenueMap[mk] || 0) * 100) / 100,
            bucket:    'month',
          });
          cur.setUTCMonth(cur.getUTCMonth() + 1);
        }
      }
    }

    // Top items & hourly breakdown (filtered to from/to when provided)
    let rangeOrders = seriesOrders;
    if (fromDt && toDt && fromDt <= toDt) {
      const endExclusive = new Date(toDt);
      endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
      rangeOrders = seriesOrders.filter((o) => {
        const d = new Date(o.timestamp);
        return !isNaN(d) && d >= fromDt && d < endExclusive;
      });
    }

    // Top items — items is a proper array in MongoDB
    const itemCounts = {};
    for (const order of rangeOrders) {
      const itemList = Array.isArray(order.items) ? order.items : [];
      for (const it of itemList) {
        const name = it.name || '';
        if (name) itemCounts[name] = (itemCounts[name] || 0) + (it.qty || 1);
      }
    }

    const topItems = Object.entries(itemCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, count]) => {
        const meta = menuMap[name.toLowerCase().trim()] || {};
        return { name, count, price: meta.price || '', category: meta.category || '' };
      });

    // Orders by hour
    function formatHour(h) {
      if (h === 0)  return '12AM';
      if (h === 12) return '12PM';
      if (h > 12)   return `${h - 12}PM`;
      return `${h}AM`;
    }

    const hourCounts = Array(24).fill(0);
    for (const order of rangeOrders) {
      const d = new Date(order.timestamp);
      if (!isNaN(d)) hourCounts[d.getHours()]++;
    }
    const ordersByHour = hourCounts.map((count, hour) => ({ hour, label: formatHour(hour), count }));

    // Conversion rate
    const uniqueConvPhones  = new Set(convPhones.filter(Boolean)).size;
    const uniqueOrderPhones = new Set(orders.map((o) => o.phone).filter(Boolean)).size;
    const conversionRate    = uniqueConvPhones > 0 ? uniqueOrderPhones / uniqueConvPhones : 0;

    res.json({
      todayOrders:    todayOrders.length,
      todayRevenue:   Math.round(todayRevenue * 100) / 100,
      totalOrders,
      totalRevenue:   Math.round(totalRevenue * 100) / 100,
      avgOrderValue:  Math.round(avgOrderValue * 100) / 100,
      ordersByDay,
      revenueSeries,
      revenueBucket,
      topItems,
      ordersByHour,
      conversionRate: Math.round(conversionRate * 10000) / 10000,
    });
  } catch (err) {
    console.error('Error computing analytics:', err.message);
    res.status(500).json({ error: 'Failed to compute analytics' });
  }
});

export default router;
