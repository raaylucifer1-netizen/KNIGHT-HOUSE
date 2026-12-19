"use client";
import { Camera, X } from "lucide-react";
import { useState } from "react";
import { useSession } from "@/components/layout/AppShell";
import { submitTxn } from "@/lib/offlineQueue";
import type { Material, TxnType } from "@/types/wms";
import BarcodeScannerModal from "@/components/shared/BarcodeScannerModal";

const TITLES: Partial<Record<TxnType, string>> = { IN: "Stock IN", OUT: "Stock OUT", DAMAGE: "Report Damage" };

export default function QuickTxnDrawer({ type, materials, initialMaterial = null, onClose }: {
  type: TxnType; materials: Material[]; initialMaterial?: Material | null; onClose: (message?: string) => void;
}) {
  const { profile } = useSession();
  const [search, setSearch] = useState("");
  const [material, setMaterial] = useState<Material | null>(initialMaterial);
  const [scanning, setScanning] = useState(false);
  const [clientId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const needle = search.toLowerCase();
  const matches = materials.filter((m) => `${m.sku_code} ${m.name} ${m.barcode ?? ""}`.toLowerCase().includes(needle)).slice(0, 8);

  function handleScan(code: string) {
    setScanning(false);
    const found = materials.find((m) => m.barcode === code || m.sku_code === code);
    if (found) {
      setMaterial(found);
      setError("");
    } else {
      setSearch(code);
      setError(`No product matched barcode '${code}'`);
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!material) { setError("Select a material"); return; }
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim() || undefined;
    try {
      const result = await submitTxn(profile.id, {
        client_txn_id: clientId, warehouse_id: profile.warehouse_id!, material_id: material.id, txn_type: type,
        quantity: Number(f.get("quantity")), party_name: text("party_name"), vehicle_no: text("vehicle_no")?.toUpperCase(),
        challan_no: text("challan_no"), remarks: text("remarks"),
      });
      onClose(result === "sent" ? "Entry recorded" : "Saved on this device. Will sync when online.");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/70">
      <form onSubmit={submit} className="panel max-h-[92vh] w-full max-w-lg space-y-3 overflow-y-auto p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">{TITLES[type]}</h2>
          <button type="button" className="btn min-h-[56px]" onClick={() => onClose()} aria-label="Close"><X size={20} /></button>
        </div>
        {material ? (
          <button type="button" className="btn min-h-[56px] w-full justify-between" onClick={() => setMaterial(null)}>
            <span><span className="num">{material.sku_code}</span> {material.name}</span><span className="text-muted">Change</span>
          </button>
        ) : (
          <div>
            <span className="label">Material</span>
            <div className="flex gap-2">
              <input className="input min-h-[56px] flex-1" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search SKU, name, or barcode" autoFocus />
              <button type="button" className="btn min-h-[56px]" onClick={() => setScanning(true)} aria-label="Scan barcode"><Camera size={22} /></button>
            </div>
            <ul className="mt-1">
              {matches.map((m) => (
                <li key={m.id}><button type="button" className="btn mt-1 min-h-[56px] w-full justify-start" onClick={() => setMaterial(m)}>
                  <span className="num">{m.sku_code}</span><span className="truncate">{m.name}</span>
                </button></li>
              ))}
              {!matches.length && <li className="py-2 text-sm text-muted">No matching material</li>}
            </ul>
          </div>
        )}
        <label className="block"><span className="label">Quantity {material && `(${material.unit})`}</span>
          <input className="input num min-h-[56px] text-2xl" name="quantity" type="number" inputMode="decimal" min="0.01" step="0.01" max="9999999999.99" required /></label>
        <label className="block"><span className="label">Party / Vendor</span><input className="input min-h-[56px]" name="party_name" maxLength={200} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label><span className="label">Vehicle No.</span><input className="input num min-h-[56px] uppercase" name="vehicle_no" maxLength={32} /></label>
          <label><span className="label">Challan No.</span><input className="input num min-h-[56px]" name="challan_no" maxLength={64} /></label>
        </div>
        <label className="block"><span className="label">Remarks</span><input className="input min-h-[56px]" name="remarks" maxLength={500} /></label>
        {error && <p role="alert" className="text-sm text-crit">{error}</p>}
        <button className="btn min-h-[56px] w-full text-base" disabled={busy}>{busy ? "Saving" : `Confirm ${TITLES[type]}`}</button>
      </form>
      {scanning && <BarcodeScannerModal onDetected={handleScan} onClose={() => setScanning(false)} />}
    </div>
  );
}
