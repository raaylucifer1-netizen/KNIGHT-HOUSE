"use client";
import { MessageCircle, MessageSquare, Printer, X } from "lucide-react";
import { qty, stamp } from "@/lib/api";
import type { SaleInvoice } from "@/types/wms";

function buildShareText(inv: SaleInvoice): string {
  const splitLine =
    inv.payment_mode === "SPLIT" && inv.payment_splits?.length
      ? `Paid (SPLIT): ${inv.payment_splits.map((s) => `${s.mode} ₹${qty(s.amount)}`).join(" + ")}`
      : `*Total Paid (${inv.payment_mode}): ₹${qty(inv.total_amount)}*`;

  const lines = [
    `*KNIGHT* · ${inv.warehouses?.name ?? "Store"}`,
    inv.status && inv.status !== "COMPLETED" ? `STATUS: ${inv.status}` : "",
    `Bill: ${inv.invoice_no} | ${stamp(inv.created_at)}`,
    inv.customer_name ? `Customer: ${inv.customer_name}` : "",
    "---",
    ...(inv.sales_items ?? []).map(
      (i) => `${i.materials.name} x${i.quantity}${i.returned_qty ? ` (Ret ${i.returned_qty})` : ""} = ₹${qty(i.line_total)}`,
    ),
    "---",
    `Subtotal: ₹${qty(inv.subtotal)}`,
    inv.discount > 0 ? `Discount: -₹${qty(inv.discount)}` : "",
    (inv.extra_charges ?? 0) > 0 ? `Extra Charges: ₹${qty(inv.extra_charges ?? 0)}` : "",
    `CGST: ₹${qty(inv.cgst_amount ?? 0)} | SGST: ₹${qty(inv.sgst_amount ?? 0)}`,
    splitLine,
    inv.payment_mode === "SPLIT" ? `*Total: ₹${qty(inv.total_amount)}*` : "",
    (inv.cash_tendered ?? 0) > 0 ? `Cash Given: ₹${qty(inv.cash_tendered!)} | Change: ₹${qty(inv.change_due ?? 0)}` : "",
    (inv.refunded_amount ?? 0) > 0 ? `Refunded: ₹${qty(inv.refunded_amount!)}` : "",
    "Thank you for shopping with KNIGHT!",
  ];
  return lines.filter(Boolean).join("\n");
}

export default function ReceiptModal({ invoice, onClose }: { invoice: SaleInvoice; onClose: () => void }) {
  const text = buildShareText(invoice);
  const phoneDigits = (invoice.customer_phone ?? "").replace(/\D/g, "");
  const waPhone = phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits;
  const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`;
  const smsUrl = `sms:${phoneDigits}?body=${encodeURIComponent(text)}`;
  const status = invoice.status ?? "COMPLETED";

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/80 p-4 print:static print:block print:bg-white print:p-0">
      <div className="panel w-full max-w-sm space-y-3 p-4 print:max-w-[80mm] print:border-0 print:bg-white print:p-2 print:text-black print:shadow-none">
        <div className="flex items-center justify-between print:hidden">
          <h2 className="font-bold">Receipt Ready</h2>
          <button type="button" className="btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <div className="space-y-2 rounded border border-line bg-white p-3 font-mono text-xs text-black print:border-0 print:p-0">
          <div className="border-b border-dashed border-black/40 pb-2 text-center">
            <p className="text-base font-bold tracking-wider">KNIGHT</p>
            <p className="text-[11px]">{invoice.warehouses?.name}{invoice.warehouses?.location ? ` · ${invoice.warehouses.location}` : ""}</p>
            <p className="text-[10px]">TAX INVOICE</p>
            {status !== "COMPLETED" && (
              <p className="mt-1 inline-block border border-black px-1.5 py-0.5 text-[10px] font-bold tracking-wide">
                {status.replace("_", " ")}
              </p>
            )}
          </div>

          <div className="space-y-0.5 text-[11px]">
            <div className="flex justify-between"><span>Bill: {invoice.invoice_no}</span><span>{stamp(invoice.created_at)}</span></div>
            <div className="flex justify-between"><span>Customer: {invoice.customer_name || "Walk-in"}</span><span>{invoice.customer_phone || ""}</span></div>
          </div>

          <table className="w-full border-t border-b border-dashed border-black/40 py-1 text-[11px]">
            <thead>
              <tr className="border-b border-black/20 text-left">
                <th className="py-1">Item</th>
                <th className="py-1 text-right">Qty</th>
                <th className="py-1 text-right">Rate</th>
                <th className="py-1 text-right">Amt</th>
              </tr>
            </thead>
            <tbody>
              {(invoice.sales_items ?? []).map((it) => (
                <tr key={it.id}>
                  <td className="py-0.5 pr-1">
                    <div>{it.materials.name}</div>
                    {(it.gst_rate ?? 0) > 0 && <div className="text-[9px] text-black/60">GST {it.gst_rate}%</div>}
                    {(it.returned_qty ?? 0) > 0 && <div className="text-[9px] font-semibold">Returned: {it.returned_qty}</div>}
                  </td>
                  <td className="py-0.5 text-right">{it.quantity}</td>
                  <td className="py-0.5 text-right">{qty(it.unit_price)}</td>
                  <td className="py-0.5 text-right font-semibold">{qty(it.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="space-y-0.5 text-[11px]">
            <div className="flex justify-between"><span>Subtotal</span><span>₹{qty(invoice.subtotal)}</span></div>
            {invoice.discount > 0 && <div className="flex justify-between"><span>Discount</span><span>-₹{qty(invoice.discount)}</span></div>}
            {(invoice.extra_charges ?? 0) > 0 && <div className="flex justify-between"><span>Extra Charges</span><span>₹{qty(invoice.extra_charges ?? 0)}</span></div>}
            <div className="flex justify-between text-[10px] text-black/70"><span>Taxable</span><span>₹{qty(invoice.taxable_amount ?? invoice.total_amount)}</span></div>
            <div className="flex justify-between text-[10px] text-black/70"><span>CGST + SGST</span><span>₹{qty(invoice.cgst_amount ?? 0)} + ₹{qty(invoice.sgst_amount ?? 0)}</span></div>
            <div className="flex justify-between border-t border-dashed border-black/40 pt-1 text-sm font-bold">
              <span>TOTAL ({invoice.payment_mode})</span>
              <span>₹{qty(invoice.total_amount)}</span>
            </div>

            {invoice.payment_mode === "SPLIT" && invoice.payment_splits && invoice.payment_splits.length > 0 && (
              <div className="border-t border-black/10 pt-1 text-[10px]">
                {invoice.payment_splits.map((s, idx) => (
                  <div key={idx} className="flex justify-between">
                    <span>Paid via {s.mode}</span>
                    <span>₹{qty(s.amount)}</span>
                  </div>
                ))}
              </div>
            )}

            {invoice.cash_tendered != null && invoice.cash_tendered > 0 && (
              <div className="flex justify-between text-[10px]">
                <span>Cash Given / Change</span>
                <span>₹{qty(invoice.cash_tendered)} / ₹{qty(invoice.change_due ?? 0)}</span>
              </div>
            )}

            {(invoice.refunded_amount ?? 0) > 0 && (
              <div className="flex justify-between border-t border-dashed border-black/40 pt-1 text-[11px] font-bold">
                <span>Refunded</span>
                <span>-₹{qty(invoice.refunded_amount!)}</span>
              </div>
            )}
            {invoice.cancel_reason && (
              <p className="text-[10px] italic">Cancel reason: {invoice.cancel_reason}</p>
            )}
          </div>

          <p className="pt-1 text-center text-[10px] text-black/70">Thank you! Visit again.</p>
        </div>

        <div className="grid grid-cols-3 gap-2 print:hidden">
          <button type="button" className="btn" onClick={() => window.print()}>
            <Printer size={15} /> Print
          </button>
          <a href={waUrl} target="_blank" rel="noreferrer" className="btn border-ok text-ok">
            <MessageCircle size={15} /> WhatsApp
          </a>
          <a href={smsUrl} className="btn">
            <MessageSquare size={15} /> SMS
          </a>
        </div>
      </div>
    </div>
  );
}
