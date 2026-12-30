import { Router } from 'express';
import { Spend, SpendCategory } from '../models.js';
import { clampLimit, parseCursor, fetchPage, timeRange, searchFilter, escapeRegex, and } from '../lib/paging.js';
import { userFilter, userIdOf } from '../lib/tenant.js';
import { verifyUserPassword } from '../lib/passwords.js';

const DEFAULT_SPEND_CATEGORIES = [
  'Ingredients',
  'Cold Drinks',
  'Utilities',
  'Packaging',
  'Maintenance',
  'Staff',
  'Other',
];

async function ensureSpendCategories(uid) {
  const count = await SpendCategory.countDocuments({ userId: uid });
  if (count === 0) {
    await SpendCategory.insertMany(
      DEFAULT_SPEND_CATEGORIES.map((name) => ({ userId: uid, name, items: [] })),
      { ordered: false }
    ).catch(() => {});
  }
}

const router = Router();

const SEARCH_FIELDS = ['description', 'category', 'paymentMethod'];

// Start of the user's local day/month as UTC instants. `tz` is the browser's
// getTimezoneOffset() in minutes (PKT = -300). The server runs in UTC, so without
// this "today" would start at 5am Pakistan time.
function localBoundaries(tzRaw) {
  const tz = Number.isFinite(Number(tzRaw)) ? Number(tzRaw) : 0;
  const shift = tz * 60000;
  const local = new Date(Date.now() - shift);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();
  return {
    startOfToday: new Date(Date.UTC(y, m, d) + shift),
    startOfMonth: new Date(Date.UTC(y, m, 1) + shift),
  };
}

// Matches the old JS fallback `item.category || 'Other'` (covers missing and '').
const CATEGORY_OR_OTHER = { $cond: [{ $in: [{ $ifNull: ['$category', ''] }, ['']] }, 'Other', '$category'] };

function categoryFilter(category) {
  if (!category || category === 'All') return null;
  const exact = { category: new RegExp(`^${escapeRegex(category)}$`, 'i') };
  if (category.toLowerCase() !== 'other') return exact;
  return { $or: [exact, { category: { $in: [null, ''] } }] };
}

// Sums computed in MongoDB instead of loading every record into Node.
async function summary(tz, scope) {
  const { startOfToday, startOfMonth } = localBoundaries(tz);
  const [row] = await Spend.aggregate([
    { $match: scope },
    {
      $facet: {
        totals: [{
          $group: {
            _id: null,
            totalSpend: { $sum: '$amount' },
            totalCount: { $sum: 1 },
            todaySpend: { $sum: { $cond: [{ $gte: ['$timestamp', startOfToday] }, '$amount', 0] } },
            monthSpend: { $sum: { $cond: [{ $gte: ['$timestamp', startOfMonth] }, '$amount', 0] } },
          },
        }],
        byCategory: [{ $group: { _id: CATEGORY_OR_OTHER, amount: { $sum: '$amount' } } }],
      },
    },
  ]);
  const t = row?.totals?.[0] || {};
  return {
    totalSpend: t.totalSpend || 0,
    totalCount: t.totalCount || 0,
    todaySpend: t.todaySpend || 0,
    monthSpend: t.monthSpend || 0,
    byCategory: Object.fromEntries((row?.byCategory || []).map((c) => [c._id || 'Other', c.amount])),
  };
}

// Per-category counts for the current date + search filter
// (category excluded, so every category button shows its own count).
async function filteredStats(base) {
  const rows = await Spend.aggregate([
    { $match: base },
    { $group: { _id: { $toLower: CATEGORY_OR_OTHER }, count: { $sum: 1 } } },
  ]);
  const categoryCounts = Object.fromEntries(rows.map((r) => [r._id, r.count]));
  const filteredCount = rows.reduce((n, r) => n + r.count, 0);
  return { categoryCounts, filteredCount };
}

// GET /api/spend?category=All&from=<ISO>&to=<ISO>&q=&tz=-300&limit=20&before=<cursor>
//   -> { spends, hasMore, nextCursor, totalSpend, todaySpend, monthSpend, totalCount,
//        byCategory, categoryCounts, filteredCount }   (stats only on the first page)
// Without `limit` it returns the legacy payload with every record.
router.get('/', async (req, res) => {
  try {
    const scope = userFilter(req);
    if (req.query.limit === undefined) {
      const [spends, stats] = await Promise.all([
        Spend.find(scope).sort({ timestamp: -1 }).lean(),
        summary(req.query.tz, scope),
      ]);
      return res.json({ ...stats, spends });
    }

    const limit = clampLimit(req.query.limit, 20, 100);
    const cursor = parseCursor(req.query.before);
    const base = and(scope, timeRange(req.query.from, req.query.to), searchFilter(req.query.q, SEARCH_FIELDS));

    const [page, stats, filtered] = await Promise.all([
      fetchPage(Spend, and(base, categoryFilter(req.query.category)), { limit, cursor }),
      cursor ? null : summary(req.query.tz, scope),
      cursor ? null : filteredStats(base),
    ]);

    res.json({
      spends: page.items,
      hasMore: page.hasMore,
      nextCursor: page.nextCursor,
      ...(stats || {}),
      ...(filtered || {}),
    });
  } catch (err) {
    console.error('Error fetching spend data:', err.message);
    res.status(500).json({ error: 'Failed to fetch spend data' });
  }
});

// GET /api/spend/categories?categories=All,Staff,...&from=<ISO>&to=<ISO>&q=&tz=-300&limit=20
//   -> { [category]: <same payload as GET /api/spend?category=<category>> }
// First page of every category button in one request, so the dashboard can pre-fill
// its cache and switching category is instant. Stats are computed once and shared.
router.get('/categories', async (req, res) => {
  try {
    const scope = userFilter(req);
    const categories = String(req.query.categories || 'All')
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
      .slice(0, 50);
    const limit = clampLimit(req.query.limit, 20, 100);
    const base = and(scope, timeRange(req.query.from, req.query.to), searchFilter(req.query.q, SEARCH_FIELDS));

    const [pages, stats, filtered] = await Promise.all([
      Promise.all(categories.map((c) => fetchPage(Spend, and(base, categoryFilter(c)), { limit, cursor: null }))),
      summary(req.query.tz, scope),
      filteredStats(base),
    ]);

    res.json(Object.fromEntries(categories.map((c, i) => [c, {
      spends: pages[i].items,
      hasMore: pages[i].hasMore,
      nextCursor: pages[i].nextCursor,
      ...stats,
      ...filtered,
    }])));
  } catch (err) {
    console.error('Error fetching spend categories:', err.message);
    res.status(500).json({ error: 'Failed to fetch spend categories' });
  }
});

// POST /api/spend - add a new spend record
router.post('/', async (req, res) => {
  try {
    const {
      description,
      amount,
      category = 'Other',
      paymentMethod = 'Cash',
      timestamp: clientTimestamp,
    } = req.body;

    if (!description || description.trim() === '') {
      return res.status(400).json({ error: 'Description is required' });
    }

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ error: 'Valid amount greater than 0 is required' });
    }

    let timestamp = new Date();
    if (clientTimestamp) {
      const parsed = new Date(clientTimestamp);
      if (isNaN(parsed.getTime())) {
        return res.status(400).json({ error: 'Invalid spend date' });
      }
      timestamp = parsed;
    }

    const spend = await Spend.create({
      userId:        userIdOf(req),
      description:   description.trim(),
      category:      category.trim() || 'Other',
      amount:        numAmount,
      paymentMethod: paymentMethod.trim() || 'Cash',
      timestamp,
    });

    res.json({ success: true, message: 'Expense added successfully', spend });
  } catch (err) {
    console.error('Error creating spend record:', err.message);
    res.status(500).json({ error: 'Failed to record spend' });
  }
});

// GET /api/spend/catalog - list all spend categories and their items
router.get('/catalog', async (req, res) => {
  try {
    const uid = userIdOf(req);
    await ensureSpendCategories(uid);
    const categories = await SpendCategory.find({ userId: uid }).sort({ _id: 1 }).lean();
    res.json({ categories });
  } catch (err) {
    console.error('Error fetching spend catalog:', err.message);
    res.status(500).json({ error: 'Failed to fetch spend categories' });
  }
});

// POST /api/spend/catalog/categories - add a new spend category
router.post('/catalog/categories', async (req, res) => {
  try {
    const uid = userIdOf(req);
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Category name is required' });
    const dup = await SpendCategory.findOne({ userId: uid, name: new RegExp(`^${escapeRegex(name)}$`, 'i') }).lean();
    if (dup) return res.status(409).json({ error: `"${dup.name}" already exists` });
    const created = await SpendCategory.create({ userId: uid, name, items: [] });
    res.status(201).json({ success: true, category: created });
  } catch (err) {
    console.error('Error creating spend category:', err.message);
    res.status(500).json({ error: 'Failed to create category' });
  }
});

// PATCH /api/spend/catalog/categories/:id - rename a spend category (and update matching spends)
router.patch('/catalog/categories/:id', async (req, res) => {
  try {
    const scope = userFilter(req);
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Category name is required' });
    const existing = await SpendCategory.findOne({ _id: req.params.id, ...scope });
    if (!existing) return res.status(404).json({ error: 'Category not found' });

    const dup = await SpendCategory.findOne({
      ...scope,
      _id: { $ne: existing._id },
      name: new RegExp(`^${escapeRegex(name)}$`, 'i'),
    }).lean();
    if (dup) return res.status(409).json({ error: `"${dup.name}" already exists` });

    const oldName = existing.name;
    existing.name = name;
    await existing.save();
    if (oldName !== name) {
      await Spend.updateMany({ ...scope, category: new RegExp(`^${escapeRegex(oldName)}$`, 'i') }, { $set: { category: name } });
    }
    res.json({ success: true, category: existing });
  } catch (err) {
    console.error('Error updating spend category:', err.message);
    res.status(500).json({ error: 'Failed to update category' });
  }
});

// DELETE /api/spend/catalog/categories/:id - delete a spend category
router.delete('/catalog/categories/:id', async (req, res) => {
  try {
    const deleted = await SpendCategory.findOneAndDelete({ _id: req.params.id, ...userFilter(req) });
    if (!deleted) return res.status(404).json({ error: 'Category not found' });
    res.json({ success: true });
  } catch (err) {
    console.error('Error deleting spend category:', err.message);
    res.status(500).json({ error: 'Failed to delete category' });
  }
});

// POST /api/spend/catalog/categories/:id/items - add an item inside a category
router.post('/catalog/categories/:id/items', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Item name is required' });
    const defaultPrice = Math.max(0, Number(req.body?.defaultPrice) || 0);
    const cat = await SpendCategory.findOne({ _id: req.params.id, ...userFilter(req) });
    if (!cat) return res.status(404).json({ error: 'Category not found' });
    if (cat.items.some((it) => it.name.toLowerCase() === name.toLowerCase())) {
      return res.status(409).json({ error: `"${name}" already exists in ${cat.name}` });
    }
    cat.items.push({ name, defaultPrice });
    await cat.save();
    res.status(201).json({ success: true, category: cat });
  } catch (err) {
    console.error('Error adding spend item:', err.message);
    res.status(500).json({ error: 'Failed to add item' });
  }
});

// PATCH /api/spend/catalog/categories/:id/items/:itemId - update an item inside a category
router.patch('/catalog/categories/:id/items/:itemId', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Item name is required' });
    const defaultPrice = Math.max(0, Number(req.body?.defaultPrice) || 0);
    const cat = await SpendCategory.findOne({ _id: req.params.id, ...userFilter(req) });
    if (!cat) return res.status(404).json({ error: 'Category not found' });
    const item = cat.items.id(req.params.itemId);
    if (!item) return res.status(404).json({ error: 'Item not found' });
    if (cat.items.some((it) => String(it._id) !== req.params.itemId && it.name.toLowerCase() === name.toLowerCase())) {
      return res.status(409).json({ error: `"${name}" already exists in ${cat.name}` });
    }
    item.name = name;
    item.defaultPrice = defaultPrice;
    await cat.save();
    res.json({ success: true, category: cat });
  } catch (err) {
    console.error('Error updating spend item:', err.message);
    res.status(500).json({ error: 'Failed to update item' });
  }
});

// DELETE /api/spend/catalog/categories/:id/items/:itemId - delete an item inside a category
router.delete('/catalog/categories/:id/items/:itemId', async (req, res) => {
  try {
    const cat = await SpendCategory.findOne({ _id: req.params.id, ...userFilter(req) });
    if (!cat) return res.status(404).json({ error: 'Category not found' });
    const item = cat.items.id(req.params.itemId);
    if (!item) return res.status(404).json({ error: 'Item not found' });
    item.deleteOne();
    await cat.save();
    res.json({ success: true, category: cat });
  } catch (err) {
    console.error('Error deleting spend item:', err.message);
    res.status(500).json({ error: 'Failed to delete item' });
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

// PUT /api/spend/:id - update an existing spend record (requires dashboard login password)
router.put('/:id', async (req, res) => {
  try {
    if (!(await checkPassword(req, res))) return;

    const { id } = req.params;
    const {
      description,
      amount,
      category = 'Other',
      paymentMethod = 'Cash',
      timestamp: clientTimestamp,
    } = req.body;

    if (!description || description.trim() === '') {
      return res.status(400).json({ error: 'Description is required' });
    }

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ error: 'Valid amount greater than 0 is required' });
    }

    const updates = {
      description:   description.trim(),
      category:      category.trim() || 'Other',
      amount:        numAmount,
      paymentMethod: paymentMethod.trim() || 'Cash',
    };

    if (clientTimestamp) {
      const parsed = new Date(clientTimestamp);
      if (isNaN(parsed.getTime())) {
        return res.status(400).json({ error: 'Invalid spend date' });
      }
      updates.timestamp = parsed;
    }

    const spend = await Spend.findOneAndUpdate({ _id: id, ...userFilter(req) }, updates, { new: true });
    if (!spend) {
      return res.status(404).json({ error: 'Spend record not found' });
    }

    res.json({ success: true, message: 'Expense updated successfully', spend });
  } catch (err) {
    console.error('Error updating spend record:', err.message);
    res.status(500).json({ error: 'Failed to update expense' });
  }
});

// DELETE /api/spend/:id - delete a spend record by MongoDB _id (requires dashboard login password)
router.delete('/:id', async (req, res) => {
  try {
    if (!(await checkPassword(req, res))) return;

    const { id } = req.params;
    const result = await Spend.findOneAndDelete({ _id: id, ...userFilter(req) });
    if (!result) {
      return res.status(404).json({ error: 'Spend record not found' });
    }
    res.json({ success: true, message: 'Expense deleted successfully' });
  } catch (err) {
    console.error('Error deleting spend record:', err.message);
    res.status(500).json({ error: 'Failed to delete expense' });
  }
});

export default router;
