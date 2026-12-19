"use client";
import { ArrowLeftRight, Minus, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { api, qty } from "@/lib/api";
import type { Material, RefundMode, SaleInvoice, SinglePaymentMode } from "@/types/wms";

interface ExchangeLine {
  material: Material;
  quantity: number;
  unit_price: number;
}

export default function ReturnExchangeModal({
  invoice,
  materials,
  stockMap,
  onClose,
  onCompleted,
}: {
  invoice: SaleInvoice;
  materials: Material[];
  stockMap: Map<string, number>;
  onClose: () => void;
  onCompleted: (result: { exchangeInvoice?: SaleInvoice | null; updatedInvoice: SaleInvoice }) => void;
}) {
  const [mode, setMode] = useState<"RETURN" | "EXCHANGE">("RETURN");
  const [refundMode, setRefundMode] = useState<RefundMode>("CASH");
  const [exPayMode, setExPayMode] = useState<SinglePaymentMode>("CASH");
  const [reason, setReason] = useState("");
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const it of invoice.sales_items ?? []) {
      const rem = Math.max(0, it.quantity - (it.returned_qty ?? 0));
      if (rem > 0) map[it.id] = 0;
    }
    return map;
  });
  const [exSearch, setExSearch] = useState("");
  const [exchangeCart, setExchangeCart] = useState<ExchangeLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const paidRatio = invoice.subtotal > 0 ? (invoice.subtotal - invoice.discount) / invoice.subtotal : 1;

  const returnItems = useMemo(
    () => (invoice.sales_items ?? []).filter((it) => (returnQtys[it.id] ?? 0) > 0),
    [invoice.sales_items, returnQtys],
  );

  const refundTotal = useMemo(
    () =>
      returnItems.reduce(
        (sum, it) => sum + (returnQtys[it.id] ?? 0) * it.unit_price * paidRatio,
        0,
      ),
    [returnItems, returnQtys, paidRatio],
  );

  const exchangeTotal = useMemo(
    () => exchangeCart.reduce((sum, l) => sum + l.quantity * l.unit_price, 0),
    [exchangeCart],
  );

  const netDiff = exchangeTotal - refundTotal;

  const exMatches = useMemo(
    () =>
      materials
        .filter((m) => `${m.sku_code} ${m.name} ${m.barcode ?? ""}`.toLowerCase().includes(exSearch.toLowerCase()))
        .slice(0, 6),
    [materials, exSearch],
  );

  function addExchangeItem(m: Material) {
    const avail = stockMap.get(m.id) ?? 0;
    if (avail <= 0) { setError(`${m.name} is out of stock`); return; }
    setError("");
    const price = m.selling_price ?? m.mrp ?? 0;
    setExchangeCart((prev) => {
      const idx = prev.findIndex((x) => x.material.id === m.id);
      if (idx >= 0) {
        const nextQty = prev[idx].quantity + 1;
        if (nextQty > avail) { setError(`Only ${qty(avail)} ${m.unit} in stock`); return prev; }
        return prev.map((x, i) => (i === idx ? { ...x, quantity: nextQty } : x));
      }
      return [...prev, { material: m, quantity: 1, unit_price: price }];
    });
  }

  function fillAllRemaining() {
    const next: Record<string, number> = {};
    for (const it of invoice.sales_items ?? []) {
      const rem = Math.max(0, it.quantity - (it.returned_qty ?? 0));
      next[it.id] = rem;
    }
    setReturnQtys(next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!returnItems.length) { setError("Select at least one item to return"); return; }
    if (!reason.trim()) { setError("Enter a reason for return/exchange"); return; }
    if (mode === "EXCHANGE" && !exchangeCart.length) { setError("Add replacement item(s) for exchange"); return; }

    setBusy(true);
    setError("");
    try {
      const res = await api.post<{ invoice: SaleInvoice; exchange_invoice?: SaleInvoice | null }>(
        `/api/pos/sales/${invoice.id}/return`,
        {
          return_type: mode,
          refund_mode: mode === "EXCHANGE" ? "EXCHANGE" : refundMode,
          reason: reason.trim(),
          items: returnItems.map((it) => ({ sales_item_id: it.id, quantity: returnQtys[it.id] })),
          exchange_items: mode === "EXCHANGE"
            ? exchangeCart.map((c) => ({ material_id: c.material.id, quantity: c.quantity, unit_price: c.unit_price }))
            : [],
          exchange_payment_mode: exPayMode,
        },
      );
      onCompleted({ updatedInvoice: res.invoice, exchangeInvoice: res.exchange_invoice });
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/80 p-4">
      <form onSubmit={submit} className="panel max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-bold">Return / Exchange · {invoice.invoice_no}</h2>
            <p className="text-xs text-muted">{invoice.customer_name || invoice.customer_phone || "Walk-in"} · Bill ₹{qty(invoice.total_amount)}</p>
          </div>
          <button type="button" className="btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <div className="flex gap-2">
          <button type="button" className={`btn flex-1 ${mode === "RETURN" ? "border-warn text-warn" : ""}`} onClick={() => setMode("RETURN")}>
            <RotateCcw size={15} /> Return &amp; Refund
          </button>
          <button type="button" className={`btn flex-1 ${mode === "EXCHANGE" ? "border-ok text-ok" : ""}`} onClick={() => setMode("EXCHANGE")}>
            <ArrowLeftRight size={15} /> Exchange Item
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="label">Select items to return</span>
            <button type="button" className="text-xs text-ok hover:underline" onClick={fillAllRemaining}>Select all remaining</button>
          </div>
          <ul className="divide-y divide-line rounded border border-line bg-field">
            {(invoice.sales_items ?? []).map((it) => {
              const rem = Math.max(0, it.quantity - (it.returned_qty ?? 0));
              const cur = returnQtys[it.id] ?? 0;
              return (
                <li key={it.id} className="flex items-center justify-between gap-2 p-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{it.materials.name}</p>
                    <p className="num text-xs text-muted">
                      Sold: {it.quantity} · Already Ret: {it.returned_qty ?? 0} · Returnable: {rem} · ₹{qty(it.unit_price)}
                    </p>
                  </div>
                  {rem > 0 ? (
                    <div className="flex items-center gap-1">
                      <button type="button" className="btn min-h-[30px] px-2" onClick={() => setReturnQtys((p) => ({ ...p, [it.id]: Math.max(0, cur - 1) }))}><Minus size={12} /></button>
                      <span className="num w-8 text-center font-semibold">{cur}</span>
                      <button type="button" className="btn min-h-[30px] px-2" onClick={() => setReturnQtys((p) => ({ ...p, [it.id]: Math.min(rem, cur + 1) }))}><Plus size={12} /></button>
                    </div>
                  ) : (
                    <span className="num text-[11px] text-muted">FULLY RETURNED</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {mode === "EXCHANGE" && (
          <div className="space-y-2 rounded border border-line p-3">
            <span className="label">Add Replacement Item(s)</span>
            <input className="input" placeholder="Search replacement product or barcode..." value={exSearch} onChange={(e) => setExSearch(e.target.value)} />
            <div className="grid gap-1.5 sm:grid-cols-2">
              {exMatches.map((m) => {
                const avail = stockMap.get(m.id) ?? 0;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={avail <= 0}
                    onClick={() => addExchangeItem(m)}
                    className={`flex items-center justify-between rounded border border-line bg-field px-2.5 py-1.5 text-left text-xs ${avail <= 0 ? "opacity-40" : "hover:border-muted"}`}
                  >
                    <span className="truncate">{m.name} ({qty(avail)} {m.unit})</span>
                    <span className="num shrink-0 font-semibold text-ok">₹{qty(m.selling_price ?? m.mrp ?? 0)}</span>
                  </button>
                );
              })}
            </div>
            {exchangeCart.length > 0 && (
              <ul className="divide-y divide-line border-t border-line pt-2 text-xs">
                {exchangeCart.map((c, idx) => (
                  <li key={c.material.id} className="flex items-center justify-between py-1.5">
                    <span>{c.material.name} ×{c.quantity}</span>
                    <div className="flex items-center gap-2">
                      <span className="num font-semibold text-ok">₹{qty(c.quantity * c.unit_price)}</span>
                      <button type="button" className="text-muted hover:text-crit" onClick={() => setExchangeCart((p) => p.filter((_, i) => i !== idx))}><Trash2 size={13} /></button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {mode === "RETURN" ? (
            <label><span className="label">Refund Mode</span>
              <select className="input" value={refundMode} onChange={(e) => setRefundMode(e.target.value as RefundMode)}>
                <option value="CASH">CASH</option>
                <option value="UPI">UPI</option>
                <option value="CARD">CARD</option>
              </select>
            </label>
          ) : (
            <label><span className="label">New Bill Payment Mode</span>
              <select className="input" value={exPayMode} onChange={(e) => setExPayMode(e.target.value as SinglePaymentMode)}>
                <option value="CASH">CASH</option>
                <option value="UPI">UPI</option>
                <option value="CARD">CARD</option>
              </select>
            </label>
          )}
          <label><span className="label">Reason (mandatory)</span>
            <input className="input" required placeholder="Damaged / wrong size / customer changed mind" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </div>

        <div className="space-y-1 rounded border border-line bg-field p-3 text-sm">
          <div className="flex justify-between">
            <span className="text-muted">Return Value (after bill disc.)</span>
            <span className="num font-bold text-warn">₹{qty(refundTotal)}</span>
          </div>
          {mode === "EXCHANGE" && (
            <>
              <div className="flex justify-between">
                <span className="text-muted">Replacement Value</span>
                <span className="num font-bold text-ok">₹{qty(exchangeTotal)}</span>
              </div>
              <div className="flex justify-between border-t border-line pt-1 font-bold">
                <span>{netDiff >= 0 ? "Customer Pays Diff" : "Refund Diff to Customer"}</span>
                <span className={`num ${netDiff >= 0 ? "text-ok" : "text-warn"}`}>₹{qty(Math.abs(netDiff))}</span>
              </div>
            </>
          )}
        </div>

        {error && <p role="alert" className="text-xs text-crit">{error}</p>}

        <div className="flex gap-2">
          <button type="button" className="btn flex-1" onClick={onClose}>Cancel</button>
          <button className={`btn flex-1 ${mode === "RETURN" ? "border-warn text-warn" : "border-ok text-ok"}`} disabled={busy || !returnItems.length}>
            {busy ? "Processing..." : mode === "RETURN" ? `Confirm Return · ₹${qty(refundTotal)}` : "Complete Exchange"}
          </button>
        </div>
      </form>
    </div>
  );
}
