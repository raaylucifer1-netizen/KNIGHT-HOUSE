"use client";
import { ArrowRight, Camera, CheckCircle2, Send } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/layout/AppShell";
import { api, qty, stamp } from "@/lib/api";
import type { Material, TransferRow, Warehouse } from "@/types/wms";
import BarcodeScannerModal from "@/components/shared/BarcodeScannerModal";

export default function TransfersPanel({ materials, canDispatch = true, onChanged }: {
  materials: Material[];
  canDispatch?: boolean;
  onChanged?: () => void;
}) {
  const { profile } = useSession();
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [locations, setLocations] = useState<Warehouse[]>([]);
  const [fromId, setFromId] = useState(profile.warehouse_id ?? "");
  const [toId, setToId] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [challanNo, setChallanNo] = useState("");
  const [remarks, setRemarks] = useState("");
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    Promise.all([
      api.get<TransferRow[]>("/api/transfers"),
      api.get<Warehouse[]>("/api/auth/locations"),
    ]).then(([t, l]) => {
      setTransfers(t);
      setLocations(l);
      if (!fromId && l.length) setFromId(profile.warehouse_id ?? l[0].id);
      if (!toId && l.length > 1) {
        const other = l.find((x) => x.id !== (profile.warehouse_id ?? l[0].id));
        if (other) setToId(other.id);
      }
    }).catch((e) => setError(e.message));
  }, [fromId, toId, profile.warehouse_id]);

  useEffect(() => { load(); }, [load]);

  async function dispatch(e: React.FormEvent) {
    e.preventDefault();
    if (!fromId || !toId || !materialId) { setError("Select source, destination, and product"); return; }
    setBusy(true);
    setError("");
    try {
      await api.post("/api/transfers/dispatch", {
        from_warehouse_id: fromId,
        to_warehouse_id: toId,
        material_id: materialId,
        quantity: Number(quantity),
        challan_no: challanNo.trim() || undefined,
        remarks: remarks.trim() || undefined,
      });
      setQuantity("");
      setChallanNo("");
      setRemarks("");
      load();
      onChanged?.();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function receive(id: string) {
    setError("");
    try {
      await api.post(`/api/transfers/${id}/receive`, {});
      load();
      onChanged?.();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      {canDispatch && (
        <form onSubmit={dispatch} className="panel grid gap-3 p-4 sm:grid-cols-3">
          <h3 className="font-bold sm:col-span-3">Dispatch Stock (Warehouse → Store)</h3>
          <label><span className="label">From</span>
            <select className="input" value={fromId} onChange={(e) => setFromId(e.target.value)} disabled={profile.role !== "owner"}>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.location_type ?? "warehouse"})</option>)}
            </select>
          </label>
          <label><span className="label">To (Destination)</span>
            <select className="input" value={toId} onChange={(e) => setToId(e.target.value)}>
              <option value="">Select destination</option>
              {locations.filter((l) => l.id !== fromId).map((l) => (
                <option key={l.id} value={l.id}>{l.name} ({l.location_type ?? "warehouse"})</option>
              ))}
            </select>
          </label>
          <div>
            <span className="label">Product</span>
            <div className="flex gap-1">
              <select className="input flex-1" value={materialId} onChange={(e) => setMaterialId(e.target.value)} required>
                <option value="">Select product</option>
                {materials.map((m) => <option key={m.id} value={m.id}>{m.sku_code} · {m.name}</option>)}
              </select>
              <button type="button" className="btn" onClick={() => setScanning(true)} title="Scan barcode"><Camera size={16} /></button>
            </div>
          </div>
          <label><span className="label">Quantity</span><input className="input num" type="number" min="0.01" step="0.01" required value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
          <label><span className="label">Challan No.</span><input className="input num" value={challanNo} onChange={(e) => setChallanNo(e.target.value)} placeholder="Optional" /></label>
          <div className="flex items-end">
            <button className="btn w-full border-ok text-ok" disabled={busy}><Send size={15} /> {busy ? "Dispatching..." : "Dispatch"}</button>
          </div>
        </form>
      )}

      {error && <p role="alert" className="text-sm text-crit">{error}</p>}

      <section className="panel overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>{["Dispatched", "Product", "Route", "Qty", "Challan", "Status", "Action"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {transfers.map((t) => {
              const canReceive = t.status === "DISPATCHED" && (profile.role === "owner" || profile.warehouse_id === t.to_warehouse_id);
              return (
                <tr key={t.id} className="hover:bg-field">
                  <td className="td num text-muted">{stamp(t.dispatched_at)}</td>
                  <td className="td"><span className="num">{t.materials.sku_code}</span> {t.materials.name}</td>
                  <td className="td">{t.from_wh.name} <ArrowRight size={12} className="inline text-muted" /> {t.to_wh.name}</td>
                  <td className="td num font-semibold">{qty(t.quantity)} {t.materials.unit}</td>
                  <td className="td num text-muted">{t.challan_no || "—"}</td>
                  <td className="td"><span className={`num text-xs font-semibold ${t.status === "RECEIVED" ? "text-ok" : "text-warn"}`}>{t.status}</span></td>
                  <td className="td">
                    {canReceive && (
                      <button type="button" className="btn border-ok text-ok" onClick={() => receive(t.id)}>
                        <CheckCircle2 size={14} /> Receive
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!transfers.length && <p className="p-3 text-sm text-muted">No stock transfers yet.</p>}
      </section>

      {scanning && (
        <BarcodeScannerModal
          onDetected={(code) => {
            setScanning(false);
            const m = materials.find((x) => x.barcode === code || x.sku_code === code);
            if (m) setMaterialId(m.id);
            else setError(`No product matched barcode '${code}'`);
          }}
          onClose={() => setScanning(false)}
        />
      )}
    </div>
  );
}
