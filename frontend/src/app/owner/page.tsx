"use client";
import { Building2, SlidersHorizontal, UserPlus } from "lucide-react";
import { useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import DeadStockPanel from "@/components/wms/DeadStockPanel";
import LedgerHistoryTable from "@/components/wms/LedgerHistoryTable";
import LocationsModal from "@/components/wms/LocationsModal";
import OwnerAnalyticsPanel from "@/components/wms/OwnerAnalyticsPanel";
import StaffModal from "@/components/wms/StaffModal";
import StockAdjustmentModal from "@/components/wms/StockAdjustmentModal";
import TransfersPanel from "@/components/wms/TransfersPanel";
import { useStock } from "@/lib/useStock";

function Control() {
  const { warehouses } = useSession();
  const [warehouseId, setWarehouse] = useState("");
  const [modal, setModal] = useState(false);
  const [locModal, setLocModal] = useState(false);
  const [staffModal, setStaffModal] = useState(false);
  const { stock, materials, version, reload, error } = useStock(warehouseId || undefined);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <select className="input max-w-xs" value={warehouseId} onChange={(e) => setWarehouse(e.target.value)} aria-label="Warehouse">
          <option value="">All Warehouses</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.location}</option>)}
        </select>
        <button className="btn ml-auto" onClick={() => setStaffModal(true)}><UserPlus size={16} /> Staff</button>
        <button className="btn" onClick={() => setLocModal(true)}><Building2 size={16} /> Warehouses &amp; Stores</button>
        <button className="btn border-warn text-warn" onClick={() => setModal(true)}><SlidersHorizontal size={16} /> Stock Adjustment</button>
      </div>
      {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      <OwnerAnalyticsPanel warehouseId={warehouseId || undefined} version={version} />
      <DeadStockPanel warehouseId={warehouseId || undefined} version={version} />
      <h2 className="label">Warehouse → Store Transfers</h2>
      <TransfersPanel materials={materials} onChanged={reload} />
      <h2 className="label">Immutable audit log</h2>
      <LedgerHistoryTable materials={materials} warehouseId={warehouseId || undefined} version={version} />
      {locModal && (
        <LocationsModal locations={warehouses} onClose={() => setLocModal(false)} onCreated={() => window.location.reload()} />
      )}
      {staffModal && <StaffModal locations={warehouses} onClose={() => setStaffModal(false)} />}
      {modal && (
        <StockAdjustmentModal warehouses={warehouses} materials={materials} stock={stock}
          initialWarehouse={warehouseId || undefined} onClose={() => setModal(false)} onSaved={reload} />
      )}
    </>
  );
}

export default function OwnerPage() {
  return <AppShell title="Executive & Audit"><Control /></AppShell>;
}
