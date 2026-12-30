import { Router } from 'express';
import crypto from 'crypto';
import { MenuItem } from '../models.js';
import { userFilter, userIdOf } from '../lib/tenant.js';

const router = Router();

function getCloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  const folder = process.env.CLOUDINARY_FOLDER?.trim() || 'restaurant-menu';
  return { cloudName, apiKey, apiSecret, folder };
}

function signCloudinaryParams(params, apiSecret) {
  const toSign = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${toSign}${apiSecret}`).digest('hex');
}

function extractCloudinaryPublicId(imageUrl, cloudName) {
  if (!imageUrl || !cloudName) return null;
  try {
    const u = new URL(imageUrl);
    if (!u.hostname.endsWith('cloudinary.com')) return null;
    const prefix = `/${cloudName}/image/upload/`;
    const idx = u.pathname.indexOf(prefix);
    if (idx === -1) return null;
    let rest = u.pathname.slice(idx + prefix.length);
    rest = rest.replace(/^v\d+\//, '');
    return rest.replace(/\.[^/.]+$/, '') || null;
  } catch {
    return null;
  }
}

async function destroyCloudinaryImage(imageUrl) {
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  if (!cloudName || !apiKey || !apiSecret) return;
  const publicId = extractCloudinaryPublicId(imageUrl, cloudName);
  if (!publicId) return;

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams({ public_id: publicId, timestamp }, apiSecret);
  const body = new URLSearchParams({
    public_id: publicId,
    timestamp: String(timestamp),
    api_key: apiKey,
    signature,
  });

  await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`, {
    method: 'POST',
    body,
  }).catch(() => {});
}

// POST /api/menu/cloudinary-sign - generate a short-lived signed upload payload for the browser
router.post('/cloudinary-sign', (req, res) => {
  const { cloudName, apiKey, apiSecret, folder } = getCloudinaryConfig();
  if (!cloudName || !apiKey || !apiSecret) {
    return res.status(503).json({
      error: 'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
    });
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams({ folder, timestamp }, apiSecret);
  res.json({ cloudName, apiKey, folder, timestamp, signature });
});

// GET /api/menu - all menu items
router.get('/', async (req, res) => {
  try {
    const items = await MenuItem.find(userFilter(req)).sort({ category: 1, item: 1 }).lean();
    res.json(items);
  } catch (err) {
    console.error('Error fetching menu:', err.message);
    res.status(500).json({ error: 'Failed to fetch menu' });
  }
});

// POST /api/menu - add new menu item
router.post('/', async (req, res) => {
  try {
    const { category, item, price, description, available, image_url } = req.body;

    if (!category || !item || price === undefined) {
      return res.status(400).json({ error: 'category, item, and price are required' });
    }

    const menuItem = await MenuItem.create({
      userId:      userIdOf(req),
      category,
      item,
      price: Number(price),
      description: description || '',
      available:   available !== undefined ? Boolean(available) : true,
      image_url:   image_url || '',
    });

    res.status(201).json({ success: true, menuItem });
  } catch (err) {
    console.error('Error adding menu item:', err.message);
    res.status(500).json({ error: 'Failed to add menu item' });
  }
});

// PATCH /api/menu/:id - update menu item by MongoDB _id
router.patch('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const scope = userFilter(req);
    const updates = { ...req.body };
    delete updates.userId;

    // Coerce types properly
    if (updates.price !== undefined) updates.price = Number(updates.price);
    if (updates.available !== undefined) updates.available = updates.available === 'true' || updates.available === true;

    const existing = updates.image_url !== undefined ? await MenuItem.findOne({ _id: id, ...scope }).lean() : null;
    const menuItem = await MenuItem.findOneAndUpdate({ _id: id, ...scope }, updates, { new: true });
    if (!menuItem) {
      return res.status(404).json({ error: 'Menu item not found' });
    }

    if (existing?.image_url && existing.image_url !== updates.image_url) {
      destroyCloudinaryImage(existing.image_url);
    }

    res.json({ success: true, menuItem });
  } catch (err) {
    console.error('Error updating menu item:', err.message);
    res.status(500).json({ error: 'Failed to update menu item' });
  }
});

// DELETE /api/menu/:id - delete menu item by MongoDB _id
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await MenuItem.findOneAndDelete({ _id: id, ...userFilter(req) });
    if (!result) {
      return res.status(404).json({ error: 'Menu item not found' });
    }
    if (result.image_url) {
      destroyCloudinaryImage(result.image_url);
    }
    res.json({ success: true });
  } catch (err) {
    console.error('Error deleting menu item:', err.message);
    res.status(500).json({ error: 'Failed to delete menu item' });
  }
});

export default router;
