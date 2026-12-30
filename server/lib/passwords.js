import crypto from 'crypto';
import { User } from '../models.js';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!password || !stored || !String(stored).includes(':')) return false;
  const [salt, expectedHex] = String(stored).split(':');
  try {
    const actual = crypto.scryptSync(String(password), salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function verifyUserPassword(userId, password) {
  if (!password) return false;
  if (userId) {
    const user = await User.findById(userId, { passwordHash: 1 }).lean();
    if (user?.passwordHash) {
      return verifyPassword(password, user.passwordHash);
    }
  }
  return Boolean(process.env.DASHBOARD_PASSWORD) && password === process.env.DASHBOARD_PASSWORD;
}
