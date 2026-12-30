import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { User } from '../models.js';
import { hashPassword, verifyPassword } from '../lib/passwords.js';
import { ensureDefaultUserAndMigrate } from '../lib/tenant.js';

const router = Router();

function issueAuthCookie(res, user) {
  const payload = {
    userId: String(user._id),
    username: user.username,
    restaurantName: user.restaurantName || 'OTTO Food on Wheels',
  };
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '24h' });

  res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
  });

  return payload;
}

// POST /api/login
router.post('/login', async (req, res) => {
  try {
    await ensureDefaultUserAndMigrate();
    const rawUsername = String(req.body?.username || process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
    const password = req.body?.password;

    if (!password) {
      return res.status(400).json({ error: 'Password is required' });
    }

    const user = await User.findOne({ username: rawUsername }).lean();
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const profile = issueAuthCookie(res, user);
    res.json({ success: true, user: profile });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'Login failed' });
  }
});

// POST /api/register - create a new restaurant account
router.post('/register', async (req, res) => {
  try {
    await ensureDefaultUserAndMigrate();
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const restaurantName = String(req.body?.restaurantName || '').trim() || 'My Restaurant';

    if (!username || username.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters' });
    }
    if (!password || password.length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters' });
    }

    const existing = await User.findOne({ username }).lean();
    if (existing) {
      return res.status(409).json({ error: 'An account with this username already exists' });
    }

    const user = await User.create({
      username,
      passwordHash: hashPassword(password),
      restaurantName,
    });

    const profile = issueAuthCookie(res, user);
    res.status(201).json({ success: true, user: profile });
  } catch (err) {
    console.error('Registration error:', err.message);
    res.status(500).json({ error: 'Failed to create account' });
  }
});

// GET /api/auth/check
router.get('/auth/check', (req, res) => {
  const token = req.cookies?.token;
  if (!token) {
    return res.json({ authenticated: false });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!decoded?.userId) {
      return res.json({ authenticated: false });
    }
    res.json({
      authenticated: true,
      user: {
        userId: decoded.userId,
        username: decoded.username || 'admin',
        restaurantName: decoded.restaurantName || 'OTTO Food on Wheels',
      },
    });
  } catch {
    res.json({ authenticated: false });
  }
});

// POST /api/logout
router.post('/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ success: true });
});

export default router;
