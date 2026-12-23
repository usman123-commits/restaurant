import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountInWords, buildReceiptData, parseReceiptItems } from '../server/shared/receipt.js';

test('parseReceiptItems handles array, JSON string, and comma-separated string', () => {
  assert.deepEqual(parseReceiptItems([{ name: 'Zinger Burger', qty: 2, price: 650 }]), [
    { name: 'Zinger Burger', qty: 2, unitPrice: 650, lineTotal: 1300 },
  ]);

  assert.deepEqual(parseReceiptItems('[{"item":"Fries","quantity":3,"price":200}]'), [
    { name: 'Fries', qty: 3, unitPrice: 200, lineTotal: 600 },
  ]);

  assert.deepEqual(parseReceiptItems('Pizza, Coke'), [
    { name: 'Pizza', qty: 1, unitPrice: 0, lineTotal: 0 },
    { name: 'Coke', qty: 1, unitPrice: 0, lineTotal: 0 },
  ]);

  assert.deepEqual(parseReceiptItems(null), []);
});

test('buildReceiptData normalizes dine-in and phone_call orders', () => {
  const dineIn = buildReceiptData({
    orderId: 'OTTO-1001',
    orderType: 'dine_in',
    profileName: 'Table 4',
    phone: 'not_provided',
    deliveryAddress: 'Dine In',
    items: [{ name: 'Biryani', qty: 2, price: 450 }],
    totalAmount: 900,
    timestamp: '2026-10-10T12:00:00Z',
  });

  assert.equal(dineIn.orderTypeLabel, 'Dine In');
  assert.equal(dineIn.restaurantName, 'OTTO Food On Wheels');
  assert.equal(dineIn.totalQty, 2);
  assert.equal(dineIn.totalInWords, 'NINE HUNDRED');
  assert.equal(dineIn.receivedAmount, 900);
  assert.equal(dineIn.returnAmount, 0);
  assert.equal(dineIn.termsText, 'No Return, No Refund, No Exchange');
  assert.equal(dineIn.phone, '');
  assert.equal(dineIn.subtotal, 900);
  assert.equal(dineIn.deliveryCharge, 0);
  assert.equal(dineIn.total, 900);

  const phoneOrder = buildReceiptData({
    orderId: 'OTTO-1002',
    orderType: 'phone_call',
    profileName: 'Ali',
    phone: '03001234567',
    deliveryArea: 'Gulshan',
    deliveryAddress: 'House 12, Block 4',
    deliveryCharge: 150,
    items: [{ name: 'Karahi', qty: 1, price: 1800 }],
    totalAmount: 1950,
    notes: 'Extra spicy',
  });

  assert.equal(phoneOrder.orderTypeLabel, 'On Call');
  assert.equal(phoneOrder.phone, '03001234567');
  assert.equal(phoneOrder.subtotal, 1800);
  assert.equal(phoneOrder.deliveryCharge, 150);
  assert.equal(phoneOrder.total, 1950);
  assert.equal(phoneOrder.notes, 'Extra spicy');
});

test('buildReceiptData handles missing totals and invalid timestamps gracefully', () => {
  const receipt = buildReceiptData({
    orderId: 'OTTO-1003',
    orderType: 'delivery',
    items: [{ name: 'Burger', qty: 2, price: 500 }],
    deliveryCharge: 100,
    timestamp: 'not-a-date',
  });

  assert.equal(receipt.orderTypeLabel, 'Delivery');
  assert.equal(receipt.subtotal, 1000);
  assert.equal(receipt.deliveryCharge, 100);
  assert.equal(receipt.total, 1100);
  assert.ok(!isNaN(new Date(receipt.timestamp).getTime()));
});

test('amountInWords formats amounts cleanly in uppercase English words', () => {
  assert.equal(amountInWords(0), 'ZERO');
  assert.equal(amountInWords(570), 'FIVE HUNDRED AND SEVENTY');
  assert.equal(amountInWords(5100), 'FIVE THOUSAND ONE HUNDRED');
  assert.equal(amountInWords(12345), 'TWELVE THOUSAND THREE HUNDRED AND FORTY FIVE');
});
