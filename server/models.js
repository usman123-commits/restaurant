import mongoose from 'mongoose';
import { HANDOFF_REASON_KEYS } from './shared/handoffReasons.js';
import { ORDER_TYPES } from './shared/orderTabs.js';

const { Schema } = mongoose;

// bufferCommands: false → fail immediately if DB not connected (no silent 10s hang)
const schemaOpts = { timestamps: true, bufferCommands: false };
const userIdField = { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true };

// ─── User (Restaurant Account) ───────────────────────────────────────────────
const userSchema = new Schema({
  username:       { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash:   { type: String, required: true },
  restaurantName: { type: String, default: 'OTTO Food on Wheels' },
}, schemaOpts);

export const User = mongoose.models.User || mongoose.model('User', userSchema);

// ─── MenuItem ────────────────────────────────────────────────────────────────
const menuItemSchema = new Schema({
  userId:      userIdField,
  category:    { type: String, required: true },
  item:        { type: String, required: true },
  price:       { type: Number, required: true },
  description: { type: String, default: '' },
  available:   { type: Boolean, default: true },
  image_url:   { type: String, default: '' },
}, schemaOpts);

export const MenuItem = mongoose.models.MenuItem || mongoose.model('MenuItem', menuItemSchema);

// ─── Order ───────────────────────────────────────────────────────────────────
const orderSchema = new Schema({
  userId:          userIdField,
  orderId:         { type: String, required: true },
  timestamp:       { type: Date, default: Date.now },
  phone:           { type: String, default: 'not_provided' },
  profileName:     { type: String, default: 'Dine-In Customer' },
  items:           [{ name: String, qty: Number, price: Number }],
  totalAmount:     { type: Number, default: 0 },
  deliveryAddress: { type: String, default: 'Dine In' },
  deliveryArea:    { type: String, default: '' },
  deliveryCharge:  { type: Number, default: 0 },
  paymentMethod:   { type: String, default: 'By Hand' },
  // One of ORDER_TYPES (server/shared/orderTabs.js). No default on purpose: a missing
  // value means "unknown" and the dashboard falls back to guessing from the address.
  orderType:       { type: String, enum: ORDER_TYPES },
  status:          { type: String, enum: ['preparing', 'on_the_way', 'delivered', 'cancelled'], default: 'preparing' },
  // every status change with its time (who: 'bot' = WhatsApp agent, 'dashboard' = this app).
  // Orders from before 2026-10-06 have none.
  statusHistory:   [{ _id: false, status: String, at: Date, by: String }],
  notes:           { type: String, default: '' },
}, schemaOpts);

// Keyset pagination (server/lib/paging.js) + per-account orderId uniqueness.
orderSchema.index({ userId: 1, orderId: 1 }, { unique: true });
orderSchema.index({ userId: 1, timestamp: -1, _id: -1 });
orderSchema.index({ userId: 1, status: 1, timestamp: -1, _id: -1 });

export const Order = mongoose.models.Order || mongoose.model('Order', orderSchema);

// ─── Conversation ─────────────────────────────────────────────────────────────
const conversationSchema = new Schema({
  userId:      userIdField,
  phone:       { type: String, required: true, index: true },
  profileName: { type: String, default: '' },
  message:     { type: String, default: '' },
  role:        { type: String, default: '' },
  timestamp:   { type: Date, default: Date.now },
  sessionId:   { type: String, default: '' },
  turnId:      { type: String, default: null }, // the bot's turn (trace) -- written by the agent
}, schemaOpts);

// Serves "latest N messages for a phone" and the cursor for "load older".
conversationSchema.index({ userId: 1, phone: 1, timestamp: -1, _id: -1 });

export const Conversation = mongoose.models.Conversation || mongoose.model('Conversation', conversationSchema);

// ─── Handoff ─────────────────────────────────────────────────────────────────
const handoffSchema = new Schema({
  userId:      userIdField,
  timestamp:   { type: Date, default: Date.now },
  phone:       { type: String, required: true },
  profileName: { type: String, default: '' },
  // One of HANDOFF_REASON_KEYS (server/shared/handoffReasons.js). Free text goes in description.
  reason:      { type: String, enum: HANDOFF_REASON_KEYS },
  description: { type: String, default: '' },
  lastMessage: { type: String, default: 'none' },
  status:      { type: String, enum: ['active', 'resolved'], default: 'active' },
  resolvedAt:  { type: Date },
  note:        { type: String, default: '' },
  assignedTo:  { type: String, default: '' },
}, schemaOpts);

// Keyset pagination (server/lib/paging.js) and the active-phones lookup.
handoffSchema.index({ userId: 1, timestamp: -1, _id: -1 });
handoffSchema.index({ userId: 1, status: 1, timestamp: -1, _id: -1 });

export const Handoff = mongoose.models.Handoff || mongoose.model('Handoff', handoffSchema);

// ─── Spend ───────────────────────────────────────────────────────────────────
const spendSchema = new Schema({
  userId:        userIdField,
  timestamp:     { type: Date, default: Date.now },
  description:   { type: String, required: true },
  category:      { type: String, default: 'Other' },
  amount:        { type: Number, required: true },
  paymentMethod: { type: String, default: 'Cash' },
}, schemaOpts);

// Keyset pagination (server/lib/paging.js).
spendSchema.index({ userId: 1, timestamp: -1, _id: -1 });

export const Spend = mongoose.models.Spend || mongoose.model('Spend', spendSchema);

// ─── ConversationRead ──────────────────────────────────────────────────────
// "Seen up to" per customer, shared by everyone using the dashboard (one login).
// Customer messages newer than lastReadAt are unread. A phone without a row counts
// as read up to the moment unread tracking started (botconfigs UNREAD_SINCE).
const conversationReadSchema = new Schema({
  userId:     userIdField,
  phone:      { type: String, required: true },
  lastReadAt: { type: Date, required: true },
}, schemaOpts);

conversationReadSchema.index({ userId: 1, phone: 1 }, { unique: true });

export const ConversationRead = mongoose.models.ConversationRead || mongoose.model('ConversationRead', conversationReadSchema);

// ─── BlockedNumber ───────────────────────────────────────────────────────────
// Numbers the WhatsApp bot ignores (managed in Handoffs -> Blocked numbers).
// phone: digits with country code, as WhatsApp sends it ("923115185775").
const blockedNumberSchema = new Schema({
  userId:      userIdField,
  phone:       { type: String, required: true },
  profileName: { type: String, default: '' },
  note:        { type: String, default: '' },
}, schemaOpts);

blockedNumberSchema.index({ userId: 1, phone: 1 }, { unique: true });

export const BlockedNumber = mongoose.models.BlockedNumber || mongoose.model('BlockedNumber', blockedNumberSchema);

// ─── Feedback ─────────────────────────────────────────────────────────────────
// A bot reply the restaurant reported as wrong (Conversations page). Reviewed in the Zelvop console.
const feedbackSchema = new Schema({
  userId:          userIdField,
  conversationId:  { type: String, required: true }, // the bot message
  turnId:          { type: String, default: null },  // the bot's trace (turns collection)
  phone:           { type: String, default: '' },
  profileName:     { type: String, default: '' },
  customerMessage: { type: String, default: '' },
  botReply:        { type: String, default: '' },
  repliedAt:       { type: Date },
  note:            { type: String, default: '' },    // what was wrong / what the bot should have said
  source:          { type: String, default: 'dashboard' },
}, { ...schemaOpts, collection: 'feedback' });

feedbackSchema.index({ userId: 1, conversationId: 1 }, { unique: true });

export const Feedback = mongoose.models.Feedback || mongoose.model('Feedback', feedbackSchema);

// ─── BotConfig ───────────────────────────────────────────────────────────────
const botConfigSchema = new Schema({
  userId: userIdField,
  key:    { type: String, required: true },
  value:  { type: String, default: '' },
}, schemaOpts);

botConfigSchema.index({ userId: 1, key: 1 }, { unique: true });

export const BotConfig = mongoose.models.BotConfig || mongoose.model('BotConfig', botConfigSchema);

// ─── Location ────────────────────────────────────────────────────────────────
// Delivery areas stored as individual documents (one per area) so external
// services can query the `locations` collection directly.
const locationSchema = new Schema({
  userId:  userIdField,
  name:    { type: String, required: true },
  charge:  { type: Number, required: true },
  minutes: { type: Number, default: null },
  aliases: { type: [String], default: [] },
}, schemaOpts);

locationSchema.index({ userId: 1, name: 1 }, { unique: true });

export const Location = mongoose.models.Location || mongoose.model('Location', locationSchema);

// ─── SpendCategory ───────────────────────────────────────────────────────────
// Client-managed spend categories and predefined items inside each category.
const spendCategorySchema = new Schema({
  userId: userIdField,
  name:   { type: String, required: true },
  items:  [{ name: { type: String, required: true }, defaultPrice: { type: Number, default: 0 } }],
}, schemaOpts);

spendCategorySchema.index({ userId: 1, name: 1 }, { unique: true });

export const SpendCategory = mongoose.models.SpendCategory || mongoose.model('SpendCategory', spendCategorySchema);
