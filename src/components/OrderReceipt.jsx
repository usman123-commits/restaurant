import { createPortal } from 'react-dom';
import { buildReceiptData } from '../../server/shared/receipt.js';

function fmtAmount(n) {
  const num = Number(n || 0);
  return Number.isFinite(num)
    ? num.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '0.00';
}

function formatDateTime(iso) {
  const d = new Date(iso);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const time = d.toLocaleTimeString('en-PK', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${day}-${month}-${year} ${time.toUpperCase()}`;
}

function StarDivider() {
  return (
    <div className="overflow-hidden whitespace-nowrap text-center text-[11px] leading-tight my-1 select-none">
      ************************************************
    </div>
  );
}

/**
 * Renders a thermal 80mm invoice receipt into document.body via a portal.
 * Hidden on screen; @media print hides #root and displays .print-receipt.
 */
export default function OrderReceipt({ order }) {
  if (!order || typeof document === 'undefined') return null;

  const receipt = buildReceiptData(order);

  return createPortal(
    <div className="print-receipt hidden print:block" aria-hidden="true">
      {/* Invoice Title & Restaurant Info */}
      <div className="text-center mb-1">
        <div className="text-sm font-bold tracking-widest uppercase mb-0.5">
          {receipt.invoiceTitle}
        </div>
        <div className="text-xs font-bold">{receipt.restaurantName}</div>
        <div className="text-[11px] leading-snug">{receipt.restaurantAddress}</div>
      </div>

      <StarDivider />

      {/* Invoice Metadata */}
      <div className="text-[11px] space-y-0.5 mb-1.5">
        <div className="flex justify-between gap-2">
          <span className="font-bold">Invoice No.{receipt.orderId}</span>
          <span className="shrink-0">[{receipt.orderTypeLabel}]</span>
        </div>
        <div>DATE:-{formatDateTime(receipt.timestamp)}</div>
        <div>Name : {receipt.customerName}</div>
        {receipt.phone && <div>Phone : {receipt.phone}</div>}
        {receipt.deliveryArea && <div>Area : {receipt.deliveryArea}</div>}
        {receipt.deliveryAddress && receipt.deliveryAddress.toLowerCase() !== 'dine in' && (
          <div className="break-words">Address : {receipt.deliveryAddress}</div>
        )}
      </div>

      {/* Items Table */}
      <table className="w-full border-collapse text-[11px] tabular-nums">
        <thead>
          <tr className="border-t border-b border-black">
            <th className="text-left py-1 pr-1 font-bold">ITEM</th>
            <th className="text-right py-1 px-1 font-bold w-7">QTY</th>
            <th className="text-right py-1 px-1 font-bold w-14">RATE</th>
            <th className="text-right py-1 pl-1 font-bold w-16">TOTAL</th>
          </tr>
        </thead>
        <tbody>
          {receipt.items.length > 0 ? (
            receipt.items.map((item, idx) => (
              <tr key={idx} className="align-top">
                <td className="py-1 pr-1 break-words">
                  {idx + 1}.{item.name}
                </td>
                <td className="py-1 px-1 text-right whitespace-nowrap">{item.qty}</td>
                <td className="py-1 px-1 text-right whitespace-nowrap">
                  {item.unitPrice > 0 ? fmtAmount(item.unitPrice) : '-'}
                </td>
                <td className="py-1 pl-1 text-right whitespace-nowrap">
                  {item.unitPrice > 0 ? fmtAmount(item.lineTotal) : '-'}
                </td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={4} className="py-1">
                No items
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {/* Totals */}
      <div className="border-t border-black mt-1 pt-1 text-[11px] tabular-nums space-y-0.5">
        {receipt.deliveryCharge > 0 && (
          <>
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{fmtAmount(receipt.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Delivery</span>
              <span>{fmtAmount(receipt.deliveryCharge)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between items-baseline font-bold pt-0.5">
          <span>
            {receipt.totalQty} Pc &nbsp; Total Amount
          </span>
          <span className="text-xs border-b border-black pb-0.5">
            {fmtAmount(receipt.total)}
          </span>
        </div>
      </div>

      {/* Amount in Words */}
      <div className="border-t border-b border-black py-1 my-1.5 text-[11px] font-bold break-words">
        Rs.{receipt.totalInWords} ONLY
      </div>

      {/* Payment Info */}
      <div className="text-[11px] tabular-nums space-y-0.5 border-b border-black pb-1.5 mb-1.5">
        <div className="border-b border-black pb-1 mb-1">
          Paid By: {receipt.paidBy}
        </div>
        <div className="flex justify-between">
          <span>Received Amount</span>
          <span>{fmtAmount(receipt.receivedAmount)}</span>
        </div>
        <div className="flex justify-between">
          <span>Return Amount</span>
          <span>{fmtAmount(receipt.returnAmount)}</span>
        </div>
      </div>

      {/* Notes */}
      {receipt.notes && (
        <div className="text-[11px] border-b border-black pb-1.5 mb-1.5 break-words">
          <span className="font-bold">Notes:</span> {receipt.notes}
        </div>
      )}

      {/* Terms & Conditions */}
      <div className="text-[11px] space-y-0.5">
        <div className="font-bold">{receipt.termsTitle}</div>
        <div>{receipt.termsText}</div>
      </div>

      <StarDivider />

      {/* Footer (no software line) */}
      <div className="text-center text-[11px] font-medium pt-0.5">
        {receipt.footerText}
      </div>
    </div>,
    document.body
  );
}
