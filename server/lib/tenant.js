import mongoose from 'mongoose';
import {
  User,
  MenuItem,
  Order,
  Conversation,
  Handoff,
  Spend,
  SpendCategory,
  Location,
  ConversationRead,
  BlockedNumber,
  Feedback,
  BotConfig,
} from '../models.js';
import { hashPassword } from './passwords.js';

const TENANT_MODELS = [
  MenuItem,
  Order,
  Conversation,
  Handoff,
  Spend,
  SpendCategory,
  Location,
  ConversationRead,
  BlockedNumber,
  Feedback,
  BotConfig,
];

const OLD_UNIQUE_INDEXES = [
  [Order, 'orderId_1'],
  [ConversationRead, 'phone_1'],
  [BlockedNumber, 'phone_1'],
  [Feedback, 'conversationId_1'],
  [BotConfig, 'key_1'],
  [Location, 'name_1'],
  [SpendCategory, 'name_1'],
];

let migratedPromise = null;

/**
 * Ensures at least one user exists (seeded from DASHBOARD_PASSWORD) and backfills
 * `userId` on any legacy documents created before multi-account support.
 */
export async function ensureDefaultUserAndMigrate() {
  if (migratedPromise) return migratedPromise;

  migratedPromise = (async () => {
    const defaultUsername = String(process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
    let defaultUser = await User.findOne({ username: defaultUsername }).lean();
    if (!defaultUser) {
      const existingCount = await User.countDocuments();
      if (existingCount === 0) {
        const initialPassword = process.env.DASHBOARD_PASSWORD || 'admin';
        defaultUser = await User.create({
          username: defaultUsername,
          passwordHash: hashPassword(initialPassword),
          restaurantName: process.env.RESTAURANT_NAME || 'OTTO Food on Wheels',
        });
      } else {
        defaultUser = await User.findOne().sort({ createdAt: 1 }).lean();
      }
    }

    if (defaultUser?._id) {
      const missingUser = { $or: [{ userId: { $exists: false } }, { userId: null }] };
      await Promise.all(
        TENANT_MODELS.map((Model) =>
          Model.updateMany(missingUser, { $set: { userId: defaultUser._id } }).catch(() => {})
        )
      );
    }

    // Drop legacy single-field unique indexes so compound { userId, ... } indexes can hold multiple accounts
    await Promise.all(
      OLD_UNIQUE_INDEXES.map(([Model, idxName]) =>
        Model.collection.dropIndex(idxName).catch(() => {})
      )
    );
  })().catch((err) => {
    migratedPromise = null;
    throw err;
  });

  return migratedPromise;
}

export function userIdOf(req) {
  return new mongoose.Types.ObjectId(req.user.userId);
}

export function userFilter(req) {
  return { userId: userIdOf(req) };
}
