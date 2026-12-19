"use client";
import { Camera, PackagePlus } from "lucide-react";
import { useEffect, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import KpiCard from "@/components/ui/KpiCard";
import BarcodeScannerModal from "@/components/shared/BarcodeScannerModal";
import LedgerHistoryTable from "@/components/warehouse/LedgerHistoryTable";
import LiveInventoryTable from "@/components/warehouse/LiveInventoryTable";
import MaterialModal from "@/components/warehouse/MaterialModal";
import ProductLookupModal from "@/components/warehouse/ProductLookupModal";
import ReplenishmentPanel from "@/components/warehouse/ReplenishmentPanel";
import TransfersPanel from "@/components/warehouse/TransfersPanel";
import { api, query, today } from "@/lib/api";
import { useStock } from "@/lib/useStock";
import type { LedgerPage } from "@/types/wms";

function Operations() {
  const { stock, materials, live, version, reload, error } = useStock();
  const [tab, setTab] = useState<"inventory" | "replenishment" | "transfers" | "ledger">("inventory");
  const [modal, setModal] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [lookupCode, setLookupCode] = useState<string | null>(null);
  const [counts, setCounts] = useState({ in: 0, out: 0 });

  useEffect(() => {
    const count = (txn_type: string) =>
      api.get<LedgerPage>(`/api/stock/ledger${query({ txn_type, start_date: today(), page_size: 1 })}`).then((p) => p.total);
    Promise.all([count("IN"), count("OUT")]).then(([i, o]) => setCounts({ in: i, out: o })).catch(() => {});
  }, [version]);

  const low = stock.filter((s) => s.is_low_stock).length;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <KpiCard label="Total active SKUs" value={materials.length} />
        <KpiCard label="Low-stock alerts" value={low} tone={low ? "text-crit" : "text-ink"} />
        <KpiCard label="Today IN / OUT entries" value={<><span className="text-ok">{counts.in}</span> / <span className="text-out">{counts.out}</span></>} />
      </div>
      {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {(["inventory", "replenishment", "transfers", "ledger"] as const).map((t) => (
          <button key={t} className={`btn capitalize ${tab === t ? "border-ink" : "text-muted"}`} onClick={() => setTab(t)}>{t}</button>
        ))}
        <button className="btn ml-auto" onClick={() => setScanning(true)}><Camera size={16} /> Scan</button>
        <button className="btn" onClick={() => setModal(true)}><PackagePlus size={16} /> Materials</button>
      </div>
      {tab === "inventory" && <LiveInventoryTable rows={stock} live={live} />}
      <ReplenishmentPanel version={version} onDispatched={reload} showTable={tab === "replenishment"} />
      {tab === "transfers" && <TransfersPanel materials={materials} onChanged={reload} />}
      {tab === "ledger" && <LedgerHistoryTable materials={materials} version={version} />}
      {modal && <MaterialModal materials={materials} onClose={() => setModal(false)} onSaved={reload} />}
      {scanning && (
        <BarcodeScannerModal
          onDetected={(code) => { setScanning(false); setLookupCode(code); }}
          onClose={() => setScanning(false)}
        />
      )}
      {lookupCode && (
        <ProductLookupModal
          code={lookupCode}
          materials={materials}
          onClose={() => setLookupCode(null)}
        />
      )}
    </>
  );
}

export default function ManagerPage() {
  return <AppShell title="Operations"><Operations /></AppShell>;
}
