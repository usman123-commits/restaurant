import { createPortal } from 'react-dom';
import { buildReceiptData } from '../../server/shared/receipt.js';

function fmtAmount(n) {
  const num = Number(n || 0);
  return Number.isFinite(num) ? num.toLocaleString('en-PK') : '0';
}

function formatDateTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString('en-PK', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

/**
 * Renders a thermal 80mm receipt into document.body via a portal.
 * Hidden on screen; @media print hides #root and displays .print-receipt.
 */
export default function OrderReceipt({ order }) {
  if (!order || typeof document === 'undefined') return null;

  const receipt = buildReceiptData(order);

  return createPortal(
    <div className="print-receipt hidden print:block" aria-hidden="true">
      {/* Header */}
      <div className="text-center border-b border-dashed border-black pb-2 mb-2">
        <div className="text-lg font-bold tracking-wide uppercase">
          {receipt.restaurantName}
        </div>
        {receipt.restaurantSubtitle && (
          <div className="text-xs">{receipt.restaurantSubtitle}</div>
        )}
      </div>

      {/* Order metadata */}
      <div className="text-xs space-y-0.5 border-b border-dashed border-black pb-2 mb-2">
        <div className="flex justify-between font-bold">
          <span>#{receipt.orderId}</span>
          <span>[{receipt.orderTypeLabel}]</span>
        </div>
        <div>Date: {formatDateTime(receipt.timestamp)}</div>
        <div>Customer: {receipt.customerName}</div>
        {receipt.phone && <div>Phone: {receipt.phone}</div>}
        {receipt.deliveryArea && <div>Area: {receipt.deliveryArea}</div>}
        {receipt.deliveryAddress && receipt.deliveryAddress.toLowerCase() !== 'dine in' && (
          <div>Address: {receipt.deliveryAddress}</div>
        )}
      </div>

      {/* Items */}
      <div className="border-b border-dashed border-black pb-2 mb-2">
        <div className="flex justify-between font-bold text-xs border-b border-black pb-1 mb-1">
          <span>ITEM</span>
          <span>AMOUNT</span>
        </div>
        <div className="space-y-1 text-xs">
          {receipt.items.length > 0 ? (
            receipt.items.map((item, idx) => (
              <div key={idx} className="flex justify-between gap-2">
                <span className="break-words">
                  {item.qty}x {item.name}
                </span>
                {item.unitPrice > 0 && (
                  <span className="shrink-0">Rs. {fmtAmount(item.lineTotal)}</span>
                )}
              </div>
            ))
          ) : (
            <div>No items</div>
          )}
        </div>
      </div>

      {/* Totals */}
      <div className="text-xs space-y-1 border-b border-dashed border-black pb-2 mb-2">
        {receipt.deliveryCharge > 0 && (
          <>
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>Rs. {fmtAmount(receipt.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Delivery</span>
              <span>Rs. {fmtAmount(receipt.deliveryCharge)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between text-sm font-bold pt-0.5">
          <span>TOTAL</span>
          <span>Rs. {fmtAmount(receipt.total)}</span>
        </div>
      </div>

      {/* Notes */}
      {receipt.notes && (
        <div className="text-xs border-b border-dashed border-black pb-2 mb-2 break-words">
          <span className="font-bold">Notes:</span> {receipt.notes}
        </div>
      )}

      {/* Footer */}
      <div className="text-center text-xs pt-1">
        {receipt.footerText}
      </div>
    </div>,
    document.body
  );
}
