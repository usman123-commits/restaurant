/**
 * Delete all spends from the MongoDB database.
 *
 * Usage:
 *   node server/scripts/deleteSpends.js            # dry run: shows spend count
 *   node server/scripts/deleteSpends.js --confirm  # deletes all spends
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../db.js';
import { Spend } from '../models.js';

const confirm = process.argv.includes('--confirm');

try {
  await connectDB();
  const count = await Spend.countDocuments();

  if (!confirm) {
    console.log(`Dry run: found ${count} spend(s). Pass --confirm to delete all spends.`);
  } else {
    const result = await Spend.deleteMany({});
    console.log(`Deleted ${result.deletedCount} spend(s) from the database.`);
  }
} catch (err) {
  console.error('Failed to delete spends:', err);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
