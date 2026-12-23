/**
 * Delete all orders from the MongoDB database.
 *
 * Usage:
 *   node server/scripts/deleteOrders.js            # dry run: shows order count
 *   node server/scripts/deleteOrders.js --confirm  # deletes all orders
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../db.js';
import { Order } from '../models.js';

const confirm = process.argv.includes('--confirm');

try {
  await connectDB();
  const count = await Order.countDocuments();

  if (!confirm) {
    console.log(`Dry run: found ${count} order(s). Pass --confirm to delete all orders.`);
  } else {
    const result = await Order.deleteMany({});
    console.log(`Deleted ${result.deletedCount} order(s) from the database.`);
  }
} catch (err) {
  console.error('Failed to delete orders:', err);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
