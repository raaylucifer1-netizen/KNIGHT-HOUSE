"use client";
import {
  Ban, Camera, CloudOff, Minus, PauseCircle, PlayCircle, Plus, Printer,
  Receipt, RefreshCw, RotateCcw, Search, ShoppingBag, Trash2, UserCheck, Users, X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import KpiCard from "@/components/ui/KpiCard";
import BarcodeScannerModal from "@/components/shared/BarcodeScannerModal";
import CustomerDirectoryPanel from "@/components/cashier/CustomerDirectoryPanel";
import ReceiptModal from "@/components/cashier/ReceiptModal";
import ReturnExchangeModal from "@/components/cashier/ReturnExchangeModal";
import { api, query, qty, stamp } from "@/lib/api";
import {
  POS_QUEUE_EVENT, POS_SYNCED_EVENT, discardQueuedSale, flushPosQueue,
  listHeldBills, queuedSales, removeHeldBill, saveHeldBill, submitPosSale,
  type HeldBill, type QueuedSale,
} from "@/lib/posQueue";
import type {
  CustomerProfile, Material, PaymentMode, PaymentSplit, SaleInvoice,
  SaleReturnRecord, SalesResponse, StockRow,
} from "@/types/wms";

interface CartLine { material: Material; quantity: number; unit_price: number }
type PosTab = "desk" | "bills" | "customers";

function StatusPill({ status }: { status?: string }) {
  const s = status ?? "COMPLETED";
  const cls =
    s === "CANCELLED" ? "border-crit/40 text-crit" :
    s === "RETURNED" || s === "PARTIAL_RETURN" ? "border-warn/40 text-warn" :
    "border-ok/40 text-ok";
  return <span className={`num inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${cls}`}>{s.replace("_", " ")}</span>;
}

function PosDesk() {
  const { profile, warehouses } = useSession();
  const [tab, setTab] = useState<PosTab>("desk");
  const [storeId, setStoreId] = useState(profile.warehouse_id ?? warehouses[0]?.id ?? "");
  const [materials, setMaterials] = useState<Material[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [sales, setSales] = useState<SalesResponse>({ items: [], today_revenue: 0, today_bills: 0 });
  const [returns, setReturns] = useState<SaleReturnRecord[]>([]);

  // Billing desk state
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [foundCustomer, setFoundCustomer] = useState<CustomerProfile | null>(null);
  const [discount, setDiscount] = useState("0");
  const [extraCharges, setExtraCharges] = useState("0");
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("UPI");
  const [splitCash, setSplitCash] = useState("");
  const [splitUpi, setSplitUpi] = useState("");
  const [splitCard, setSplitCard] = useState("");
  const [cashTendered, setCashTendered] = useState("");
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<QueuedSale[]>([]);
  const [syncingQueue, setSyncingQueue] = useState(false);

  // Bills tab filter state
  const [billSearch, setBillSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Modals & UI feedback
  const [scanning, setScanning] = useState(false);
  const [receipt, setReceipt] = useState<SaleInvoice | null>(null);
  const [returnTarget, setReturnTarget] = useState<SaleInvoice | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SaleInvoice | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadCore = useCallback(() => {
    if (!storeId) return;
    Promise.all([
      api.get<Material[]>("/api/materials"),
      api.get<StockRow[]>(`/api/stock/current${query({ warehouse_id: storeId })}`),
    ]).then(([m, s]) => {
      setMaterials(m);
      setStock(s);
    }).catch((e) => setError(e.message));
  }, [storeId]);

  const loadSales = useCallback(() => {
    if (!storeId) return;
    Promise.all([
      api.get<SalesResponse>(
        `/api/pos/sales${query({
          warehouse_id: storeId,
          search: billSearch.trim() || undefined,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          status: statusFilter !== "ALL" ? statusFilter : undefined,
          limit: 100,
        })}`,
      ),
      api.get<SaleReturnRecord[]>(`/api/pos/returns${query({ warehouse_id: storeId, limit: 50 })}`).catch(() => []),
    ]).then(([sl, rt]) => {
      setSales(sl);
      setReturns(rt);
    }).catch((e) => setError(e.message));
  }, [storeId, billSearch, startDate, endDate, statusFilter]);

  useEffect(() => {
    if (!storeId && warehouses.length) setStoreId(warehouses[0].id);
  }, [storeId, warehouses]);

  useEffect(() => { loadCore(); }, [loadCore]);
  useEffect(() => {
    const t = setTimeout(loadSales, 150);
    return () => clearTimeout(t);
  }, [loadSales]);

  // Held bills & Offline POS queue listeners
  useEffect(() => {
    if (storeId) setHeldBills(listHeldBills(profile.id, storeId));
  }, [profile.id, storeId]);

  useEffect(() => {
    const refreshQueue = () => setOfflineQueue(queuedSales(profile.id));
    const onSynced = () => { refreshQueue(); loadCore(); loadSales(); };
    const onOnline = () => { flushPosQueue(profile.id).then(onSynced); };
    refreshQueue();
    window.addEventListener(POS_QUEUE_EVENT, refreshQueue);
    window.addEventListener(POS_SYNCED_EVENT, onSynced);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener(POS_QUEUE_EVENT, refreshQueue);
      window.removeEventListener(POS_SYNCED_EVENT, onSynced);
      window.removeEventListener("online", onOnline);
    };
  }, [profile.id, loadCore, loadSales]);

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

  const stockMap = useMemo(() => new Map(stock.map((s) => [s.material_id, s.available_qty])), [stock]);

  function addToCart(m: Material) {
    const avail = stockMap.get(m.id) ?? 0;
    if (avail <= 0) {
      setError(`Out of stock: ${m.name}`);
      return;
    }
    setError("");
    setNotice("");
    const price = m.selling_price ?? m.mrp ?? 0;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.material.id === m.id);
      if (idx >= 0) {
        const nextQty = prev[idx].quantity + 1;
        if (nextQty > avail) {
          setError(`Stock limit reached for ${m.name} (Available: ${qty(avail)} ${m.unit})`);
          return prev;
        }
        return prev.map((c, i) => (i === idx ? { ...c, quantity: nextQty } : c));
      }
      return [...prev, { material: m, quantity: 1, unit_price: price }];
    });
  }

  function updateCartQty(idx: number, nextQty: number) {
    const line = cart[idx];
    const avail = stockMap.get(line.material.id) ?? 0;
    if (nextQty < 1) return;
    if (nextQty > avail) {
      setError(`Only ${qty(avail)} ${line.material.unit} of ${line.material.name} available`);
      return;
    }
    setError("");
    setCart((p) => p.map((x, i) => (i === idx ? { ...x, quantity: nextQty } : x)));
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
  const total = Math.round((subtotal - discNum + extraNum) * 100) / 100;
  const discRatio = subtotal > 0 ? discNum / subtotal : 0;
  const estGst = cart.reduce((sum, c) => {
    const rate = c.material.gst_rate ?? 0;
    const line = c.quantity * c.unit_price * (1 - discRatio);
    return sum + (rate > 0 ? line - line / (1 + rate / 100) : 0);
  }, 0);

  const splitAmounts: PaymentSplit[] = useMemo(() => {
    const arr: PaymentSplit[] = [];
    const c = Math.max(0, Number(splitCash) || 0);
    const u = Math.max(0, Number(splitUpi) || 0);
    const d = Math.max(0, Number(splitCard) || 0);
    if (c > 0) arr.push({ mode: "CASH", amount: Math.round(c * 100) / 100 });
    if (u > 0) arr.push({ mode: "UPI", amount: Math.round(u * 100) / 100 });
    if (d > 0) arr.push({ mode: "CARD", amount: Math.round(d * 100) / 100 });
    return arr;
  }, [splitCash, splitUpi, splitCard]);

  const splitSum = splitAmounts.reduce((s, x) => s + x.amount, 0);
  const splitRemaining = Math.round((total - splitSum) * 100) / 100;
  const cashDue = paymentMode === "CASH"
    ? total
    : paymentMode === "SPLIT"
      ? (splitAmounts.find((s) => s.mode === "CASH")?.amount ?? 0)
      : 0;
  const tenderedNum = cashTendered.trim() === "" ? null : Number(cashTendered);
  const changeDue = tenderedNum !== null && !Number.isNaN(tenderedNum) ? tenderedNum - cashDue : null;

  function resetDesk() {
    setCart([]);
    setCustomerName("");
    setCustomerPhone("");
    setFoundCustomer(null);
    setDiscount("0");
    setExtraCharges("0");
    setPaymentMode("UPI");
    setSplitCash("");
    setSplitUpi("");
    setSplitCard("");
    setCashTendered("");
  }

  function holdCurrentBill() {
    if (!cart.length || !storeId) return;
    const held: HeldBill = {
      id: crypto.randomUUID(),
      userId: profile.id,
      storeId,
      heldAt: new Date().toISOString(),
      customerName,
      customerPhone,
      discount,
      extraCharges,
      paymentMode,
      cart,
      total,
    };
    saveHeldBill(held);
    setHeldBills(listHeldBills(profile.id, storeId));
    resetDesk();
    setNotice(`Bill held (${customerName || customerPhone || `₹${qty(total)}`})`);
  }

  function resumeHeldBill(h: HeldBill) {
    setCart(h.cart);
    setCustomerName(h.customerName);
    setCustomerPhone(h.customerPhone);
    setDiscount(h.discount);
    setExtraCharges(h.extraCharges);
    setPaymentMode(h.paymentMode);
    removeHeldBill(h.id);
    setHeldBills(listHeldBills(profile.id, storeId));
    setNotice("Held bill resumed.");
  }

  function deleteHeldBill(id: string) {
    removeHeldBill(id);
    setHeldBills(listHeldBills(profile.id, storeId));
  }

  async function syncQueueNow() {
    setSyncingQueue(true);
    const n = await flushPosQueue(profile.id);
    setOfflineQueue(queuedSales(profile.id));
    if (n > 0) setNotice(`Synced ${n} offline bill${n === 1 ? "" : "s"}!`);
    setSyncingQueue(false);
    loadCore();
    loadSales();
  }

  async function completeSale(e: React.FormEvent) {
    e.preventDefault();
    if (!storeId || !cart.length) return;
    if (paymentMode === "SPLIT" && Math.abs(splitRemaining) > 0.01) {
      setError(`Split total must equal ₹${qty(total)} (remaining: ₹${qty(splitRemaining)})`);
      return;
    }
    if (cashDue > 0 && tenderedNum !== null && tenderedNum + 0.001 < cashDue) {
      setError(`Cash received (₹${qty(tenderedNum)}) is less than cash due (₹${qty(cashDue)})`);
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    const clientTxnId = crypto.randomUUID();
    const label = customerName.trim() || customerPhone.trim() || `${cart.length} item${cart.length === 1 ? "" : "s"}`;

    try {
      const res = await submitPosSale(
        profile.id,
        {
          warehouse_id: storeId,
          client_txn_id: clientTxnId,
          customer_name: customerName.trim() || undefined,
          customer_phone: customerPhone.trim() || undefined,
          payment_mode: paymentMode,
          payment_splits: paymentMode === "SPLIT" ? splitAmounts : [],
          cash_tendered: cashDue > 0 && tenderedNum !== null && !Number.isNaN(tenderedNum) ? tenderedNum : undefined,
          discount: discNum,
          extra_charges: extraNum,
          items: cart.map((c) => ({ material_id: c.material.id, quantity: c.quantity, unit_price: c.unit_price })),
        },
        total,
        label,
      );
      resetDesk();
      if (res.status === "queued") {
        setNotice(`Offline mode: Bill ₹${qty(total)} queued locally. Will sync automatically on reconnect.`);
      } else {
        setNotice(`Bill ${res.invoice.invoice_no} saved · ₹${qty(res.invoice.total_amount)}`);
        setReceipt(res.invoice);
        loadCore();
        loadSales();
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function confirmCancelBill(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelTarget || !cancelReason.trim()) return;
    setBusy(true);
    setError("");
    try {
      const updated = await api.post<SaleInvoice>(`/api/pos/sales/${cancelTarget.id}/cancel`, {
        reason: cancelReason.trim(),
      });
      setCancelTarget(null);
      setCancelReason("");
      setNotice(`Bill ${updated.invoice_no} cancelled & stock restored.`);
      loadCore();
      loadSales();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  const matches = materials
    .filter((m) => `${m.sku_code} ${m.name} ${m.barcode ?? ""}`.toLowerCase().includes(search.toLowerCase()))
    .slice(0, 16);

  return (
    <div className="space-y-4">
      {/* KPI strip */}
      <div className="grid gap-3 sm:grid-cols-4 print:hidden">
        <KpiCard label="Today Net Sales" value={`₹${qty(sales.today_revenue)}`} tone="text-ok" />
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

      {/* Offline POS queue banner */}
      {offlineQueue.length > 0 && (
        <div className="panel flex flex-wrap items-center justify-between gap-2 border-warn/60 p-3 print:hidden">
          <div className="flex items-center gap-2 text-xs text-warn">
            <CloudOff size={16} />
            <span><strong>{offlineQueue.length}</strong> offline bill{offlineQueue.length === 1 ? "" : "s"} waiting to sync</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {offlineQueue.some((q) => q.error) && (
              <span className="text-[11px] text-crit">
                {offlineQueue.filter((q) => q.error).length} failed — check below
              </span>
            )}
            <button type="button" className="btn min-h-[32px] border-warn px-3 text-xs text-warn" disabled={syncingQueue} onClick={syncQueueNow}>
              <RefreshCw size={13} /> {syncingQueue ? "Syncing..." : "Sync Now"}
            </button>
          </div>
          <ul className="w-full divide-y divide-line border-t border-line pt-2 text-xs">
            {offlineQueue.map((q) => (
              <li key={q.payload.client_txn_id} className="flex items-center justify-between gap-2 py-1">
                <span>
                  {q.label} · <span className="num font-semibold">₹{qty(q.total)}</span>
                  {q.error && <span className="ml-2 text-crit">({q.error})</span>}
                </span>
                <button type="button" className="text-muted hover:text-crit" onClick={() => discardQueuedSale(q.payload.client_txn_id)} title="Discard">
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 print:hidden">
        <button type="button" className={`btn ${tab === "desk" ? "border-ok text-ok" : ""}`} onClick={() => setTab("desk")}>
          <ShoppingBag size={15} /> Billing Desk
        </button>
        <button type="button" className={`btn ${tab === "bills" ? "border-ok text-ok" : ""}`} onClick={() => setTab("bills")}>
          <Receipt size={15} /> Bills &amp; Returns ({sales.items.length})
        </button>
        <button type="button" className={`btn ${tab === "customers" ? "border-ok text-ok" : ""}`} onClick={() => setTab("customers")}>
          <Users size={15} /> Customers
        </button>
      </div>

      {/* Held bills bar */}
      {tab === "desk" && heldBills.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted">Held ({heldBills.length}):</span>
          {heldBills.map((h) => (
            <div key={h.id} className="flex items-center gap-1 rounded border border-warn/40 bg-panel px-2.5 py-1 text-xs">
              <button type="button" className="flex items-center gap-1 text-warn hover:underline" onClick={() => resumeHeldBill(h)}>
                <PlayCircle size={13} />
                <span>{h.customerName || h.customerPhone || "Walk-in"} · ₹{qty(h.total)}</span>
              </button>
              <button type="button" className="ml-1 text-muted hover:text-crit" onClick={() => deleteHeldBill(h.id)} aria-label="Remove held bill">
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* TAB 1: BILLING DESK */}
      {tab === "desk" && (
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
                const isOos = avail <= 0;
                const isLow = !isOos && avail <= m.min_stock_alert;
                const inCart = cart.find((c) => c.material.id === m.id)?.quantity ?? 0;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={isOos}
                    onClick={() => addToCart(m)}
                    className={`flex items-center justify-between rounded-lg border p-3 text-left transition-colors ${
                      isOos
                        ? "cursor-not-allowed border-crit/30 bg-field/40 opacity-60"
                        : "border-line bg-field hover:border-muted"
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-semibold">{m.name}</p>
                        {isOos && <span className="shrink-0 rounded border border-crit/50 px-1 py-0.5 text-[9px] font-bold text-crit">OUT</span>}
                        {isLow && <span className="shrink-0 rounded border border-warn/50 px-1 py-0.5 text-[9px] font-bold text-warn">LOW</span>}
                      </div>
                      <p className="num text-xs text-muted">
                        {m.sku_code} · Stock: {qty(avail)} {m.unit}
                        {inCart > 0 ? ` · In cart: ${inCart}` : ""}
                        {(m.gst_rate ?? 0) > 0 ? ` · GST ${m.gst_rate}%` : ""}
                      </p>
                    </div>
                    <span className={`num shrink-0 text-sm font-bold ${isOos ? "text-crit" : "text-ok"}`}>
                      {isOos ? "0 left" : m.selling_price != null ? `₹${qty(m.selling_price)}` : m.mrp != null ? `₹${qty(m.mrp)}` : "+ Add"}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <form onSubmit={completeSale} className="panel flex flex-col justify-between space-y-4 p-4 lg:col-span-2">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-muted">
                  <ShoppingBag size={16} className="text-ok" /> Current Bill
                </h2>
                {cart.length > 0 && (
                  <button type="button" className="btn min-h-[30px] border-warn/50 px-2.5 text-xs text-warn" onClick={holdCurrentBill}>
                    <PauseCircle size={13} /> Hold
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input className="input num" placeholder="Customer phone..." value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} />
                <input className="input" placeholder="Customer name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
              </div>
              {foundCustomer && (
                <p className="flex items-center gap-1.5 rounded border border-ok/30 bg-field px-2.5 py-1 text-xs text-ok">
                  <UserCheck size={13} /> Returning · {foundCustomer.visits_count} visits · ₹{qty(foundCustomer.total_spent)} spent
                </p>
              )}

              {!cart.length && <p className="py-5 text-center text-sm text-muted">Scan or tap products to add to bill.</p>}
              <ul className="divide-y divide-line">
                {cart.map((c, idx) => {
                  const avail = stockMap.get(c.material.id) ?? 0;
                  return (
                    <li key={c.material.id} className="flex items-center gap-2 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{c.material.name}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                          {c.material.mrp != null && <span className="num text-muted">MRP ₹{qty(c.material.mrp)}</span>}
                          <input
                            type="number" min="0" step="0.01" aria-label="Selling price"
                            className="num w-20 rounded border border-line bg-field px-1.5 py-0.5 text-xs text-ok"
                            value={c.unit_price}
                            onChange={(e) => setCart((p) => p.map((x, i) => (i === idx ? { ...x, unit_price: Number(e.target.value) || 0 } : x)))}
                          />
                          <span className="num text-[10px] text-muted">max {qty(avail)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" className="btn min-h-[32px] px-2" onClick={() => updateCartQty(idx, c.quantity - 1)}><Minus size={12} /></button>
                        <span className="num w-8 text-center">{c.quantity}</span>
                        <button type="button" className="btn min-h-[32px] px-2" disabled={c.quantity >= avail} onClick={() => updateCartQty(idx, c.quantity + 1)}><Plus size={12} /></button>
                      </div>
                      <span className="num w-16 text-right font-semibold">₹{qty(c.quantity * c.unit_price)}</span>
                      <button type="button" className="text-muted hover:text-crit" onClick={() => setCart((p) => p.filter((_, i) => i !== idx))}><Trash2 size={14} /></button>
                    </li>
                  );
                })}
              </ul>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <label><span className="label">Discount (₹)</span><input className="input num" type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
                <label><span className="label">Extra (₹)</span><input className="input num" type="number" min="0" step="0.01" value={extraCharges} onChange={(e) => setExtraCharges(e.target.value)} /></label>
                <label><span className="label">Payment</span>
                  <select
                    className="input"
                    value={paymentMode}
                    onChange={(e) => {
                      const next = e.target.value as PaymentMode;
                      setPaymentMode(next);
                      if (next === "SPLIT" && !splitCash && !splitUpi && !splitCard) {
                        const half = Math.floor((total / 2) * 100) / 100;
                        setSplitCash(String(half));
                        setSplitUpi(String(Math.round((total - half) * 100) / 100));
                      }
                    }}
                  >
                    <option value="UPI">UPI</option>
                    <option value="CASH">CASH</option>
                    <option value="CARD">CARD</option>
                    <option value="SPLIT">SPLIT</option>
                  </select>
                </label>
              </div>

              {/* Split Payment editor */}
              {paymentMode === "SPLIT" && (
                <div className="space-y-2 rounded border border-line bg-field p-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold uppercase tracking-wider text-muted">Split Breakdown</span>
                    <span className={`num font-semibold ${Math.abs(splitRemaining) <= 0.01 ? "text-ok" : "text-warn"}`}>
                      {Math.abs(splitRemaining) <= 0.01 ? "Matched ✓" : `Remaining: ₹${qty(splitRemaining)}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label><span className="label">Cash</span><input className="input num min-h-[34px] text-xs" type="number" min="0" step="0.01" value={splitCash} onChange={(e) => setSplitCash(e.target.value)} placeholder="0" /></label>
                    <label><span className="label">UPI</span><input className="input num min-h-[34px] text-xs" type="number" min="0" step="0.01" value={splitUpi} onChange={(e) => setSplitUpi(e.target.value)} placeholder="0" /></label>
                    <label><span className="label">Card</span><input className="input num min-h-[34px] text-xs" type="number" min="0" step="0.01" value={splitCard} onChange={(e) => setSplitCard(e.target.value)} placeholder="0" /></label>
                  </div>
                </div>
              )}

              {/* Cash Change Calculator */}
              {cashDue > 0 && cart.length > 0 && (
                <div className="space-y-2 rounded border border-line bg-field p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex-1">
                      <span className="label">Cash Received (due ₹{qty(cashDue)})</span>
                      <input
                        className="input num min-h-[36px]"
                        type="number" min="0" step="0.01"
                        placeholder={`₹${qty(cashDue)}`}
                        value={cashTendered}
                        onChange={(e) => setCashTendered(e.target.value)}
                      />
                    </label>
                    <div className="pt-4 text-right">
                      <p className="text-[10px] uppercase text-muted">{changeDue !== null && changeDue < 0 ? "Short" : "Change"}</p>
                      <p className={`num text-base font-bold ${changeDue === null ? "text-muted" : changeDue < 0 ? "text-crit" : "text-ok"}`}>
                        {changeDue === null ? "—" : `₹${qty(Math.abs(changeDue))}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" className="btn min-h-[26px] px-2 text-[11px]" onClick={() => setCashTendered(String(cashDue))}>Exact</button>
                    {[100, 200, 500, 2000].map((v) => (
                      <button key={v} type="button" className="btn min-h-[26px] px-2 text-[11px]" onClick={() => setCashTendered(String(Math.ceil(cashDue / v) * v || v))}>
                        ₹{Math.ceil(cashDue / v) * v || v}
                      </button>
                    ))}
                  </div>
                </div>
              )}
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
      )}

      {/* TAB 2: BILLS & RETURNS */}
      {tab === "bills" && (
        <div className="space-y-4 print:hidden">
          <div className="panel grid gap-2 p-3 sm:grid-cols-5">
            <div className="relative sm:col-span-2">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input className="input pl-8" placeholder="Search invoice #, name, or phone..." value={billSearch} onChange={(e) => setBillSearch(e.target.value)} />
            </div>
            <input className="input num" type="date" aria-label="From date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            <input className="input num" type="date" aria-label="To date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="PARTIAL_RETURN">Partial Return</option>
              <option value="RETURNED">Returned</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>

          {error && <p role="alert" className="text-xs text-crit">{error}</p>}
          {notice && <p role="status" className="text-xs text-ok">{notice}</p>}

          <section className="panel overflow-x-auto">
            <div className="border-b border-line px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted">
              Customer Bills ({sales.items.length})
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr>{["Time", "Invoice", "Customer", "Items", "Mode", "Status", "Total", "Actions"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {sales.items.map((inv) => {
                  const canReverse = (inv.status ?? "COMPLETED") !== "CANCELLED" && (inv.status ?? "COMPLETED") !== "RETURNED";
                  return (
                    <tr key={inv.id} className="hover:bg-field">
                      <td className="td num text-xs text-muted">{stamp(inv.created_at)}</td>
                      <td className="td num font-semibold">{inv.invoice_no}</td>
                      <td className="td">{inv.customer_name || inv.customer_phone || "Walk-in"}</td>
                      <td className="td max-w-[220px] truncate text-xs text-muted">
                        {inv.sales_items?.map((i) => `${i.materials.name} ×${i.quantity}`).join(", ")}
                      </td>
                      <td className="td num text-xs">
                        {inv.payment_mode}
                        {inv.payment_mode === "SPLIT" && inv.payment_splits?.length ? (
                          <div className="text-[10px] text-muted">{inv.payment_splits.map((s) => `${s.mode}:${qty(s.amount)}`).join(" + ")}</div>
                        ) : null}
                      </td>
                      <td className="td">
                        <StatusPill status={inv.status} />
                        {(inv.refunded_amount ?? 0) > 0 && (
                          <div className="num text-[10px] text-warn">-₹{qty(inv.refunded_amount!)}</div>
                        )}
                      </td>
                      <td className="td num font-bold text-ok">₹{qty(inv.total_amount)}</td>
                      <td className="td">
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" className="btn min-h-[30px] px-2 text-xs" onClick={() => setReceipt(inv)}>
                            <Printer size={12} /> Print
                          </button>
                          {canReverse && (
                            <>
                              <button type="button" className="btn min-h-[30px] border-warn/60 px-2 text-xs text-warn" onClick={() => setReturnTarget(inv)}>
                                <RotateCcw size={12} /> Return
                              </button>
                              <button type="button" className="btn min-h-[30px] border-crit/60 px-2 text-xs text-crit" onClick={() => { setCancelTarget(inv); setCancelReason(""); }}>
                                <Ban size={12} /> Cancel
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!sales.items.length && <p className="p-4 text-sm text-muted">No matching bills found.</p>}
          </section>

          <section className="panel overflow-x-auto">
            <div className="border-b border-line px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted">
              Returns, Exchanges &amp; Cancellations ({returns.length})
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr>{["Time", "Ref #", "Invoice", "Type", "Refund Mode", "Amount", "Reason"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {returns.map((r) => (
                  <tr key={r.id} className="hover:bg-field">
                    <td className="td num text-xs text-muted">{stamp(r.created_at)}</td>
                    <td className="td num font-semibold">{r.return_no}</td>
                    <td className="td num text-xs">{r.sales_invoices?.invoice_no ?? "—"}</td>
                    <td className="td">
                      <span className={`num text-[11px] font-semibold ${r.return_type === "CANCEL" ? "text-crit" : r.return_type === "EXCHANGE" ? "text-ok" : "text-warn"}`}>
                        {r.return_type}
                      </span>
                    </td>
                    <td className="td num text-xs">{r.refund_mode}</td>
                    <td className="td num font-semibold text-warn">₹{qty(r.refund_amount)}</td>
                    <td className="td text-xs text-muted">{r.reason || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!returns.length && <p className="p-4 text-sm text-muted">No returns or cancellations yet.</p>}
          </section>
        </div>
      )}

      {/* TAB 3: CUSTOMERS */}
      {tab === "customers" && (
        <div className="print:hidden">
          <CustomerDirectoryPanel
            onSelectForBilling={(c) => {
              setCustomerPhone(c.phone);
              setCustomerName(c.name ?? "");
              setFoundCustomer(c);
              setTab("desk");
            }}
            onPrintReceipt={(inv) => setReceipt(inv)}
          />
        </div>
      )}

      {/* Modals */}
      {scanning && <BarcodeScannerModal title="Scan Item for Bill" onDetected={handleScan} onClose={() => setScanning(false)} />}
      {receipt && <ReceiptModal invoice={receipt} onClose={() => setReceipt(null)} />}
      {returnTarget && (
        <ReturnExchangeModal
          invoice={returnTarget}
          materials={materials}
          stockMap={stockMap}
          onClose={() => setReturnTarget(null)}
          onCompleted={({ updatedInvoice, exchangeInvoice }) => {
            setReturnTarget(null);
            setNotice(
              exchangeInvoice
                ? `Exchange complete! New bill ${exchangeInvoice.invoice_no} created.`
                : `Return recorded for ${updatedInvoice.invoice_no}.`,
            );
            setReceipt(exchangeInvoice ?? updatedInvoice);
            loadCore();
            loadSales();
          }}
        />
      )}
      {cancelTarget && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-black/80 p-4 print:hidden">
          <form onSubmit={confirmCancelBill} className="panel w-full max-w-md space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-crit">Cancel Bill · {cancelTarget.invoice_no}</h2>
              <button type="button" className="btn" onClick={() => setCancelTarget(null)} aria-label="Close"><X size={16} /></button>
            </div>
            <p className="text-xs text-muted">
              All remaining sold items will be restored to store stock (`RETURN`), and bill total ₹{qty(cancelTarget.total_amount)} will be reversed.
            </p>
            <label>
              <span className="label">Reason (mandatory)</span>
              <input className="input" required placeholder="Wrong bill / duplicate entry / customer cancelled" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            </label>
            <div className="flex gap-2 pt-1">
              <button type="button" className="btn flex-1" onClick={() => setCancelTarget(null)}>Back</button>
              <button className="btn flex-1 border-crit text-crit" disabled={busy}>
                <Ban size={14} /> {busy ? "Cancelling..." : "Confirm Cancel"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function PosPage() {
  return <AppShell title="Store POS"><PosDesk /></AppShell>;
}


