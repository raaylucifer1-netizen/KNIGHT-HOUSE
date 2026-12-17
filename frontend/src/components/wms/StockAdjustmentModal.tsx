"use client";
import { X } from "lucide-react";
import { useState } from "react";
import { api, qty } from "@/lib/api";
import type { Material, StockRow, Warehouse } from "@/types/wms";

export default function StockAdjustmentModal({ warehouses, materials, stock, initialWarehouse, onClose, onSaved }: {
  warehouses: Warehouse[]; materials: Material[]; stock: StockRow[]; initialWarehouse?: string;
  onClose: () => void; onSaved: () => void;
}) {
  const [warehouseId, setWarehouse] = useState(initialWarehouse ?? "");
  const [materialId, setMaterial] = useState("");
  const [counted, setCounted] = useState("");
  const [remarks, setRemarks] = useState("");
  const [clientId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = stock.find((s) => s.warehouse_id === warehouseId && s.material_id === materialId)?.available_qty ?? 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      // never queued offline: a stale count must not overwrite newer movements
      await api.post("/api/stock/transaction", {
        client_txn_id: clientId, warehouse_id: warehouseId, material_id: materialId,
        txn_type: "ADJUSTMENT", quantity: Number(counted), remarks: remarks.trim(),
      });
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-black/70 p-4">
      <form onSubmit={submit} className="panel w-full max-w-md space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-warn">Stock Adjustment</h2>
          <button type="button" className="btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <label className="block"><span className="label">Warehouse</span>
          <select className="input" required value={warehouseId} onChange={(e) => setWarehouse(e.target.value)}>
            <option value="">Select</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select></label>
        <label className="block"><span className="label">Material</span>
          <select className="input" required value={materialId} onChange={(e) => setMaterial(e.target.value)}>
            <option value="">Select</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.sku_code} {m.name}</option>)}
          </select></label>
        {warehouseId && materialId && <p className="num text-sm text-muted">System quantity: {qty(current)}</p>}
        <label className="block"><span className="label">Physically counted quantity (replaces system value)</span>
          <input className="input num" type="number" min="0" step="0.01" required value={counted} onChange={(e) => setCounted(e.target.value)} /></label>
        <label className="block"><span className="label">Audit remark (mandatory)</span>
          <textarea className="input py-2" rows={3} required maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></label>
        {error && <p role="alert" className="text-sm text-crit">{error}</p>}
        <button className="btn w-full" disabled={busy || !remarks.trim()}>Post adjustment</button>
      </form>
    </div>
  );
}
