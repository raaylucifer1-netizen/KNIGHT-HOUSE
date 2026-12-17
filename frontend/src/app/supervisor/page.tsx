"use client";
import { AlertTriangle, Camera, Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import BarcodeScannerModal from "@/components/wms/BarcodeScannerModal";
import ProductLookupModal from "@/components/wms/ProductLookupModal";
import QuickTxnDrawer from "@/components/wms/QuickTxnDrawer";
import SupervisorRecentFeed from "@/components/wms/SupervisorRecentFeed";
import { api } from "@/lib/api";
import type { Material, TxnType } from "@/types/wms";

const ACTIONS = [
  { type: "IN" as const, label: "Stock IN", Icon: Plus, tone: "border-ok text-ok" },
  { type: "OUT" as const, label: "Stock OUT", Icon: Minus, tone: "border-out text-out" },
  { type: "DAMAGE" as const, label: "Report Damage", Icon: AlertTriangle, tone: "border-crit text-crit" },
];
const CACHE = "wos.materials.v1";

function Floor() {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [open, setOpen] = useState<TxnType | null>(null);
  const [initialMat, setInitialMat] = useState<Material | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lookupCode, setLookupCode] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setMaterials(JSON.parse(localStorage.getItem(CACHE) ?? "[]"));
    api.get<Material[]>("/api/materials")
      .then((m) => { setMaterials(m); localStorage.setItem(CACHE, JSON.stringify(m)); })
      .catch((e) => { if (e.status) setNotice(e.message); });
  }, [open]);

  return (
    <div className="mx-auto max-w-lg space-y-3">
      <button onClick={() => { setNotice(""); setScanning(true); }} className="btn min-h-[64px] w-full border-2 border-ink text-lg">
        <Camera size={24} /> Scan Barcode (Product Lookup)
      </button>
      {ACTIONS.map(({ type, label, Icon, tone }) => (
        <button key={type} onClick={() => { setNotice(""); setInitialMat(null); setOpen(type); }} className={`btn min-h-[72px] w-full border-2 text-xl ${tone}`}>
          <Icon size={26} /> {label}
        </button>
      ))}
      {notice && <p role="status" className="panel p-3 text-sm">{notice}</p>}
      <SupervisorRecentFeed />
      {open && (
        <QuickTxnDrawer
          type={open}
          materials={materials}
          initialMaterial={initialMat}
          onClose={(m) => { setOpen(null); setInitialMat(null); if (m) setNotice(m); }}
        />
      )}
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
          onAction={(type, mat) => { setLookupCode(null); setInitialMat(mat); setOpen(type); }}
        />
      )}
    </div>
  );
}

export default function SupervisorPage() {
  return <AppShell title="Floor Entry"><Floor /></AppShell>;
}
