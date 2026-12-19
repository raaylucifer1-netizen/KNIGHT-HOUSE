"use client";
import { Camera, Minus, Plus, Printer, Receipt, ShoppingBag, Trash2, UserCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import KpiCard from "@/components/ui/KpiCard";
import BarcodeScannerModal from "@/components/shared/BarcodeScannerModal";
import ReceiptModal from "@/components/cashier/ReceiptModal";
import { api, query, qty, stamp } from "@/lib/api";
import type { CustomerProfile, Material, PaymentMode, SaleInvoice, SalesResponse, StockRow } from "@/types/wms";

interface CartLine { material: Material; quantity: number; unit_price: number }

function PosDesk() {
  const { profile, warehouses } = useSession();
  const [storeId, setStoreId] = useState(profile.warehouse_id ?? warehouses[0]?.id ?? "");
  const [materials, setMaterials] = useState<Material[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [sales, setSales] = useState<SalesResponse>({ items: [], today_revenue: 0, today_bills: 0 });
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [foundCustomer, setFoundCustomer] = useState<CustomerProfile | null>(null);
  const [discount, setDiscount] = useState("0");
  const [extraCharges, setExtraCharges] = useState("0");
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("UPI");
  const [scanning, setScanning] = useState(false);
  const [receipt, setReceipt] = useState<SaleInvoice | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!storeId) return;
    Promise.all([
      api.get<Material[]>("/api/materials"),
      api.get<StockRow[]>(`/api/stock/current${query({ warehouse_id: storeId })}`),
      api.get<SalesResponse>(`/api/pos/sales${query({ warehouse_id: storeId })}`),
    ]).then(([m, s, sl]) => {
      setMaterials(m);
      setStock(s);
      setSales(sl);
    }).catch((e) => setError(e.message));
  }, [storeId]);

  useEffect(() => {
    if (!storeId && warehouses.length) setStoreId(warehouses[0].id);
  }, [storeId, warehouses]);

  useEffect(() => { load(); }, [load]);

  // Auto-lookup customer profile when phone reaches 10 digits
  useEffect(() => {
    const digits = customerPhone.replace(/\D/g, "");
    if (digits.length < 10) { setFoundCustomer(null); return; }
    let cancelled = false;
    api.get<{ customer: CustomerProfile | null }>(`/api/pos/customers/lookup${query({ phone: digits })}`)
      .then((res) => {
        if (cancelled) return;
        setFoundCustomer(res.customer);
        if (res.customer?.name) setCustomerName((prev) => prev || res.customer!.name || "");
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [customerPhone]);

  const stockMap = new Map(stock.map((s) => [s.material_id, s.available_qty]));

  function addToCart(m: Material) {
    setError("");
    setNotice("");
    const price = m.selling_price ?? m.mrp ?? 0;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.material.id === m.id);
      if (idx >= 0) return prev.map((c, i) => i === idx ? { ...c, quantity: c.quantity + 1 } : c);
      return [...prev, { material: m, quantity: 1, unit_price: price }];
    });
  }

  function handleScan(code: string) {
    setScanning(false);
    const found = materials.find((m) => m.barcode === code || m.sku_code === code);
    if (found) addToCart(found);
    else setError(`No product found for barcode '${code}'`);
  }

  const subtotal = cart.reduce((sum, c) => sum + c.quantity * c.unit_price, 0);
  const discNum = Math.min(Math.max(Number(discount) || 0, 0), subtotal);
  const extraNum = Math.max(Number(extraCharges) || 0, 0);
  const total = subtotal - discNum + extraNum;
  const estGst = cart.reduce((sum, c) => {
    const rate = c.material.gst_rate ?? 0;
    const line = c.quantity * c.unit_price;
    return sum + (rate > 0 ? line - line / (1 + rate / 100) : 0);
  }, 0);

  async function completeSale(e: React.FormEvent) {
    e.preventDefault();
    if (!storeId || !cart.length) return;
    setBusy(true);
    setError("");
    try {
      const inv = await api.post<SaleInvoice>("/api/pos/checkout", {
        warehouse_id: storeId,
        customer_name: customerName.trim() || undefined,
        customer_phone: customerPhone.trim() || undefined,
        payment_mode: paymentMode,
        discount: discNum,
        extra_charges: extraNum,
        items: cart.map((c) => ({ material_id: c.material.id, quantity: c.quantity, unit_price: c.unit_price })),
      });
      setCart([]);
      setCustomerName("");
      setCustomerPhone("");
      setFoundCustomer(null);
      setDiscount("0");
      setExtraCharges("0");
      setNotice(`Bill ${inv.invoice_no} saved · ₹${qty(inv.total_amount)}`);
      setReceipt(inv);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  const matches = materials
    .filter((m) => `${m.sku_code} ${m.name} ${m.barcode ?? ""}`.toLowerCase().includes(search.toLowerCase()))
    .slice(0, 12);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4 print:hidden">
        <KpiCard label="Today Sales" value={`₹${qty(sales.today_revenue)}`} tone="text-ok" />
        <KpiCard label="Today Bills" value={sales.today_bills} />
        {sales.today_profit !== undefined && (
          <KpiCard label="Today Profit" value={`₹${qty(sales.today_profit)}`} tone={sales.today_profit >= 0 ? "text-ok" : "text-crit"} />
        )}
        <div className="panel p-4">
          <p className="label">Store / Counter</p>
          <select className="input mt-1" value={storeId} onChange={(e) => setStoreId(e.target.value)} disabled={profile.role !== "owner"}>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-5 print:hidden">
        <section className="panel space-y-3 p-4 lg:col-span-3">
          <div className="flex gap-2">
            <input className="input flex-1" placeholder="Search product, SKU, or barcode..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <button type="button" className="btn border-ok text-ok" onClick={() => setScanning(true)}>
              <Camera size={16} /> Scan
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {matches.map((m) => {
              const avail = stockMap.get(m.id) ?? 0;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => addToCart(m)}
                  className="flex items-center justify-between rounded-lg border border-line bg-field p-3 text-left transition-colors hover:border-muted"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-sm font-semibold">{m.name}</p>
                    <p className="num text-xs text-muted">{m.sku_code} · Stock: {qty(avail)} {m.unit}{(m.gst_rate ?? 0) > 0 ? ` · GST ${m.gst_rate}%` : ""}</p>
                  </div>
                  <span className="num shrink-0 text-sm font-bold text-ok">
                    {m.selling_price != null ? `₹${qty(m.selling_price)}` : m.mrp != null ? `₹${qty(m.mrp)}` : "+ Add"}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <form onSubmit={completeSale} className="panel flex flex-col justify-between space-y-4 p-4 lg:col-span-2">
          <div className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-muted">
              <ShoppingBag size={16} className="text-ok" /> Current Bill
            </h2>

            <div className="grid grid-cols-2 gap-2">
              <input className="input num" placeholder="Customer phone..." value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
              <input className="input" placeholder="Customer name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
            </div>
            {foundCustomer && (
              <p className="flex items-center gap-1.5 rounded border border-ok/30 bg-field px-2.5 py-1 text-xs text-ok">
                <UserCheck size={13} /> Returning customer · {foundCustomer.visits_count} visits · ₹{qty(foundCustomer.total_spent)} spent
              </p>
            )}

            {!cart.length && <p className="py-5 text-center text-sm text-muted">Scan or tap products to add to bill.</p>}
            <ul className="divide-y divide-line">
              {cart.map((c, idx) => (
                <li key={c.material.id} className="flex items-center gap-2 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{c.material.name}</p>
                    <div className="mt-0.5 flex items-center gap-2 text-xs">
                      {c.material.mrp != null && <span className="num text-muted">MRP ₹{qty(c.material.mrp)}</span>}
                      <input
                        type="number" min="0" step="0.01" aria-label="Selling price"
                        className="num w-20 rounded border border-line bg-field px-1.5 py-0.5 text-xs text-ok"
                        value={c.unit_price}
                        onChange={(e) => setCart((p) => p.map((x, i) => i === idx ? { ...x, unit_price: Number(e.target.value) || 0 } : x))}
                      />
                      {c.material.mrp != null && c.material.mrp > c.unit_price && (
                        <span className="num text-[11px] text-warn">-₹{qty((c.material.mrp - c.unit_price) * c.quantity)} off</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" className="btn min-h-[32px] px-2" onClick={() => setCart((p) => p.map((x, i) => i === idx ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x))}><Minus size={12} /></button>
                    <span className="num w-8 text-center">{c.quantity}</span>
                    <button type="button" className="btn min-h-[32px] px-2" onClick={() => setCart((p) => p.map((x, i) => i === idx ? { ...x, quantity: x.quantity + 1 } : x))}><Plus size={12} /></button>
                  </div>
                  <span className="num w-16 text-right font-semibold">₹{qty(c.quantity * c.unit_price)}</span>
                  <button type="button" className="text-muted hover:text-crit" onClick={() => setCart((p) => p.filter((_, i) => i !== idx))}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <label><span className="label">Discount (₹)</span><input className="input num" type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
              <label><span className="label">Extra (₹)</span><input className="input num" type="number" min="0" step="0.01" value={extraCharges} onChange={(e) => setExtraCharges(e.target.value)} /></label>
              <label><span className="label">Payment</span>
                <select className="input" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}>
                  <option value="UPI">UPI</option>
                  <option value="CASH">CASH</option>
                  <option value="CARD">CARD</option>
                </select>
              </label>
            </div>
          </div>

          <div className="space-y-2 border-t border-line pt-3">
            <div className="flex justify-between text-xs text-muted">
              <span>CGST + SGST (incl.)</span>
              <span className="num">₹{qty(estGst / 2)} + ₹{qty(estGst / 2)}</span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-muted">Total Payable</span>
              <span className="num text-2xl font-bold text-ok">₹{qty(total)}</span>
            </div>
            {error && <p role="alert" className="text-xs text-crit">{error}</p>}
            {notice && <p role="status" className="text-xs text-ok">{notice}</p>}
            <button className="btn min-h-[48px] w-full border-ok text-ok" disabled={busy || !cart.length}>
              <Receipt size={16} /> {busy ? "Billing..." : "Complete Sale & Receipt"}
            </button>
          </div>
        </form>
      </div>

      <section className="panel overflow-x-auto print:hidden">
        <div className="border-b border-line px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted">Recent Customer Bills</div>
        <table className="w-full">
          <thead><tr>{["Time", "Invoice", "Customer", "Items", "GST", "Mode", "Total", "Receipt"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {sales.items.map((inv) => (
              <tr key={inv.id} className="hover:bg-field">
                <td className="td num text-muted">{stamp(inv.created_at)}</td>
                <td className="td num font-semibold">{inv.invoice_no}</td>
                <td className="td">{inv.customer_name || inv.customer_phone || "Walk-in"}</td>
                <td className="td text-xs text-muted">{inv.sales_items?.map((i) => `${i.materials.name} ×${i.quantity}`).join(", ")}</td>
                <td className="td num text-xs text-muted">₹{qty((inv.cgst_amount ?? 0) + (inv.sgst_amount ?? 0))}</td>
                <td className="td num text-xs">{inv.payment_mode}</td>
                <td className="td num font-bold text-ok">₹{qty(inv.total_amount)}</td>
                <td className="td"><button type="button" className="btn min-h-[32px] px-2.5 text-xs" onClick={() => setReceipt(inv)}><Printer size={13} /> Print / Send</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!sales.items.length && <p className="p-4 text-sm text-muted">No bills yet.</p>}
      </section>

      {scanning && <BarcodeScannerModal title="Scan Item for Bill" onDetected={handleScan} onClose={() => setScanning(false)} />}
      {receipt && <ReceiptModal invoice={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

export default function PosPage() {
  return <AppShell title="Store POS"><PosDesk /></AppShell>;
}
