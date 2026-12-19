"use client";
import { Building2, SlidersHorizontal, UserPlus } from "lucide-react";
import { useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import DeadStockPanel from "@/components/warehouse/DeadStockPanel";
import LedgerHistoryTable from "@/components/warehouse/LedgerHistoryTable";
import LocationsModal from "@/components/warehouse/LocationsModal";
import OwnerAnalyticsPanel from "@/components/shared/OwnerAnalyticsPanel";
import OwnerEmployeesPanel from "@/components/shared/OwnerEmployeesPanel";
import StaffModal from "@/components/shared/StaffModal";
import StockAdjustmentModal from "@/components/warehouse/StockAdjustmentModal";
import TransfersPanel from "@/components/warehouse/TransfersPanel";
import { useStock } from "@/lib/useStock";

type Tab = "overview" | "employees" | "transfers" | "audit";

function Control() {
  const { warehouses } = useSession();
  const [tab, setTab] = useState<Tab>("overview");
  const [warehouseId, setWarehouse] = useState("");
  const [modal, setModal] = useState(false);
  const [locModal, setLocModal] = useState(false);
  const [staffModal, setStaffModal] = useState(false);
  const [empVersion, setEmpVersion] = useState(0);
  const { stock, materials, version, reload, error } = useStock(warehouseId || undefined);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <select className="input max-w-xs" value={warehouseId} onChange={(e) => setWarehouse(e.target.value)} aria-label="Warehouse">
          <option value="">All Warehouses &amp; Stores</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.location}</option>)}
        </select>
        <div className="ml-auto flex flex-wrap gap-2">
          <button className="btn" onClick={() => setStaffModal(true)}><UserPlus size={16} /> Add Staff</button>
          <button className="btn" onClick={() => setLocModal(true)}><Building2 size={16} /> Locations</button>
          <button className="btn border-warn text-warn" onClick={() => setModal(true)}><SlidersHorizontal size={16} /> Adjustment</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          ["overview", "Overview & Profit"],
          ["employees", "Employees & Cashiers"],
          ["transfers", "Transfers"],
          ["audit", "Audit Log"],
        ] as const).map(([key, label]) => (
          <button key={key} className={`btn ${tab === key ? "border-ink" : "text-muted"}`} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="text-sm text-crit">{error}</p>}

      {tab === "overview" && (
        <div className="space-y-4">
          <OwnerAnalyticsPanel warehouseId={warehouseId || undefined} version={version} />
          <DeadStockPanel warehouseId={warehouseId || undefined} version={version} />
        </div>
      )}
      {tab === "employees" && (
        <OwnerEmployeesPanel
          key={empVersion}
          locations={warehouses}
          warehouseFilter={warehouseId || undefined}
          onAddClick={() => setStaffModal(true)}
        />
      )}
      {tab === "transfers" && <TransfersPanel materials={materials} onChanged={reload} />}
      {tab === "audit" && <LedgerHistoryTable materials={materials} warehouseId={warehouseId || undefined} version={version} />}

      {locModal && (
        <LocationsModal locations={warehouses} onClose={() => setLocModal(false)} onCreated={() => window.location.reload()} />
      )}
      {staffModal && (
        <StaffModal
          locations={warehouses}
          onClose={() => { setStaffModal(false); setEmpVersion((v) => v + 1); }}
        />
      )}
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
