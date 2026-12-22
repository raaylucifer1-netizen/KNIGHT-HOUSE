"use client";
import { Building2, CheckCircle2, Crown, PackagePlus, QrCode, SlidersHorizontal, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import DeadStockPanel from "@/components/owner/DeadStockPanel";
import LocationsModal from "@/components/owner/LocationsModal";
import OwnerAnalyticsPanel from "@/components/owner/OwnerAnalyticsPanel";
import OwnerEmployeesPanel from "@/components/owner/OwnerEmployeesPanel";
import PlanUpgradeModal from "@/components/owner/PlanUpgradeModal";
import StaffModal from "@/components/owner/StaffModal";
import StockAdjustmentModal from "@/components/owner/StockAdjustmentModal";
import LedgerHistoryTable from "@/components/manager/LedgerHistoryTable";
import TransfersPanel from "@/components/manager/TransfersPanel";
import { useStock } from "@/lib/useStock";

type Tab = "overview" | "employees" | "transfers" | "audit";

function Control() {
  const { warehouses: allLocations } = useSession();
  const warehouses = allLocations.filter((w) => w.location_type !== "store");
  const [tab, setTab] = useState<Tab>("overview");
  const [warehouseId, setWarehouse] = useState("");
  const [modal, setModal] = useState(false);
  const [locModal, setLocModal] = useState(false);
  const [staffModal, setStaffModal] = useState(false);
  const [planModal, setPlanModal] = useState(false);
  const [empVersion, setEmpVersion] = useState(0);
  const { stock, materials, version, reload, error } = useStock(warehouseId || undefined);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <select className="input max-w-xs" value={warehouseId} onChange={(e) => setWarehouse(e.target.value)} aria-label="Warehouse">
          <option value="">All Warehouses</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name} · {w.location}</option>)}
        </select>
        <div className="ml-auto flex flex-wrap gap-2">
          <button className="btn border-ok/60 text-ok" onClick={() => setPlanModal(true)}><Crown size={16} /> Plan</button>
          <button className="btn" onClick={() => setStaffModal(true)}><UserPlus size={16} /> Add Staff</button>
          <button className="btn" onClick={() => setLocModal(true)}><Building2 size={16} /> Warehouses</button>
          <button className="btn border-warn text-warn" onClick={() => setModal(true)}><SlidersHorizontal size={16} /> Adjustment</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          ["overview", "Overview & Profit"],
          ["employees", "Warehouse Staff"],
          ["transfers", "Transfers"],
          ["audit", "Audit Log"],
        ] as const).map(([key, label]) => (
          <button key={key} className={`btn ${tab === key ? "border-ink" : "text-muted"}`} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="text-sm text-crit">{error}</p>}

      {(materials.length === 0 || warehouses.length <= 1) && (
        <section className="panel space-y-3 border-ok/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ok">Your KARGO Warehouse Ecosystem is Ready</h2>
              <p className="text-xs text-muted">Complete these quick steps to launch your warehouse network:</p>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <div className="rounded border border-ok/40 bg-field p-3">
              <p className="flex items-center gap-1.5 font-semibold text-ok"><CheckCircle2 size={14} /> 1. Main Warehouse</p>
              <p className="mt-1 text-muted">{warehouses[0]?.name ?? "Created"} · Starter shelf A-01-R1 ready</p>
            </div>
            <button type="button" onClick={() => setLocModal(true)} className="rounded border border-line bg-field p-3 text-left hover:border-muted">
              <p className="flex items-center gap-1.5 font-semibold"><Building2 size={14} className="text-ok" /> 2. Add Warehouse Hub</p>
              <p className="mt-1 text-muted">{warehouses.length > 1 ? `${warehouses.length} hubs active ✓` : "Add another warehouse hub"}</p>
            </button>
            <Link href="/manager" className="rounded border border-line bg-field p-3 hover:border-muted">
              <p className="flex items-center gap-1.5 font-semibold"><PackagePlus size={14} className="text-ok" /> 3. Add Products</p>
              <p className="mt-1 text-muted">{materials.length ? `${materials.length} SKUs added ✓` : "Add products, CP, MRP, SP & GST"}</p>
            </Link>
            <button type="button" onClick={() => setTab("employees")} className="rounded border border-line bg-field p-3 text-left hover:border-muted">
              <p className="flex items-center gap-1.5 font-semibold"><UserPlus size={14} className="text-ok" /> 4. Invite Staff</p>
              <p className="mt-1 text-muted">Create Gate, Supervisor &amp; Manager logins</p>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2 text-[11px] text-muted">
            <span>Dedicated Portals:</span>
            <a href="https://kargogate.vercel.app" target="_blank" rel="noreferrer" className="text-ok hover:underline">Gate (L1)</a> ·
            <a href="https://kargosupervisor.vercel.app" target="_blank" rel="noreferrer" className="text-ok hover:underline">Supervisor (L2)</a> ·
            <a href="https://kargomanager.vercel.app" target="_blank" rel="noreferrer" className="text-ok hover:underline">Manager</a> ·
            <Link href="/labels" className="inline-flex items-center gap-1 text-ok hover:underline"><QrCode size={11} /> Labels</Link>
          </div>
        </section>
      )}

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
      {planModal && <PlanUpgradeModal onClose={() => setPlanModal(false)} />}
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
