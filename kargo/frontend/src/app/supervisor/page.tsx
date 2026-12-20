"use client";
import { AlertTriangle, Camera, CheckCircle2, ClipboardCheck, MapPin, Minus, Plus, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import BarcodeScannerModal from "@/components/shared/BarcodeScannerModal";
import ProductLookupModal from "@/components/supervisor/ProductLookupModal";
import QuickTxnDrawer from "@/components/supervisor/QuickTxnDrawer";
import SupervisorRecentFeed from "@/components/supervisor/SupervisorRecentFeed";
import { api, qty, stamp } from "@/lib/api";
import type { Material, TxnType } from "@/types/wms";

interface PendingBox {
  id: string; serial_no: string; quantity: number; damaged_qty: number; gate_action: string;
  status: string; gate_remarks: string | null; gate_at: string;
  materials: { sku_code: string; name: string; unit: string; hsn_code?: string | null };
  warehouses: { name: string };
  warehouse_shelves?: { shelf_code: string; zone?: string | null; rack?: string | null } | null;
  gate_user?: { full_name: string; employee_code?: string | null };
}

interface ShelfBox {
  id: string; serial_no: string; quantity: number; putaway_at: string;
  materials: { sku_code: string; name: string; unit: string };
  warehouses: { name: string };
  warehouse_shelves?: { shelf_code: string; zone?: string | null; rack?: string | null } | null;
  putaway_user?: { full_name: string; employee_code?: string | null };
}

const ACTIONS = [
  { type: "IN" as const, label: "Stock IN", Icon: Plus, tone: "border-ok text-ok" },
  { type: "OUT" as const, label: "Stock OUT", Icon: Minus, tone: "border-out text-out" },
  { type: "DAMAGE" as const, label: "Report Damage", Icon: AlertTriangle, tone: "border-crit text-crit" },
];
const CACHE = "wos.materials.v1";

function SupervisorDesk() {
  const [tab, setTab] = useState<"inspect" | "shelves" | "floor">("inspect");
  const [pending, setPending] = useState<PendingBox[]>([]);
  const [shelved, setShelved] = useState<ShelfBox[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [open, setOpen] = useState<TxnType | null>(null);
  const [initialMat, setInitialMat] = useState<Material | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lookupCode, setLookupCode] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const loadInward = useCallback(() => {
    Promise.all([
      api.get<PendingBox[]>("/api/inward/pending-inspection"),
      api.get<ShelfBox[]>("/api/inward/shelf-stock"),
    ]).then(([p, s]) => { setPending(p); setShelved(s); }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    loadInward();
    setMaterials(JSON.parse(localStorage.getItem(CACHE) ?? "[]"));
    api.get<Material[]>("/api/materials")
      .then((m) => { setMaterials(m); localStorage.setItem(CACHE, JSON.stringify(m)); })
      .catch(() => {});
  }, [loadInward, open]);

  async function inspect(id: string, action: "APPROVE" | "DAMAGE" | "REJECT", gateAction?: string) {
    setError("");
    setNotice("");
    try {
      await api.post(`/api/inward/inspect/${id}`, { action });
      if (action === "APPROVE") {
        setNotice(gateAction === "OUT" ? "Approved for Gate Stock OUT dispatch" : "Box approved & entered into main warehouse stock");
      } else {
        setNotice(`Box marked ${action}`);
      }
      loadInward();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button className={`btn ${tab === "inspect" ? "border-ink" : "text-muted"}`} onClick={() => setTab("inspect")}>
          <ClipboardCheck size={16} /> Gate Inspection ({pending.length})
        </button>
        <button className={`btn ${tab === "shelves" ? "border-ink" : "text-muted"}`} onClick={() => setTab("shelves")}>
          <MapPin size={16} /> Warehouse Shelf Map ({shelved.length})
        </button>
        <button className={`btn ${tab === "floor" ? "border-ink" : "text-muted"}`} onClick={() => setTab("floor")}>
          Quick Floor Entry
        </button>
      </div>

      {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      {notice && <p role="status" className="panel border-ok/40 p-3 text-sm text-ok">{notice}</p>}

      {tab === "inspect" && (
        <section className="panel overflow-x-auto">
          <div className="border-b border-line px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted">
            Level 1 Gate Entries Pending Final Inspection
          </div>
          <table className="w-full">
            <thead>
              <tr>{["Time", "Serial No.", "Product", "Qty / Dmg", "Gate Staff", "Remarks", "Final Inspection"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {pending.map((b) => (
                <tr key={b.id} className="hover:bg-field">
                  <td className="td num text-xs text-muted">{stamp(b.gate_at)}</td>
                  <td className="td num text-xs font-semibold">
                    <span className={b.gate_action === "OUT" ? "text-out" : "text-ok"}>{b.serial_no}</span>
                    <span className={`ml-1.5 rounded border px-1 py-0.5 text-[10px] ${b.gate_action === "OUT" ? "border-out/40 text-out" : "border-ok/40 text-ok"}`}>
                      {b.gate_action}
                    </span>
                  </td>
                  <td className="td">
                    <span className="num text-xs text-muted">{b.materials.sku_code}</span> {b.materials.name}
                    {b.warehouse_shelves?.shelf_code && <span className="ml-2 num text-xs text-out">Shelf: {b.warehouse_shelves.shelf_code}</span>}
                  </td>
                  <td className="td num">{qty(b.quantity)} {b.materials.unit}{b.damaged_qty > 0 ? <span className="text-crit"> ({qty(b.damaged_qty)} dmg)</span> : ""}</td>
                  <td className="td text-xs">{b.gate_user?.employee_code ?? ""} {b.gate_user?.full_name}</td>
                  <td className="td text-xs text-muted">{b.gate_remarks || "—"}</td>
                  <td className="td">
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" className={`btn min-h-[32px] px-2.5 text-xs ${b.gate_action === "OUT" ? "border-out text-out" : "border-ok text-ok"}`} onClick={() => inspect(b.id, "APPROVE", b.gate_action)}>
                        <CheckCircle2 size={13} /> {b.gate_action === "OUT" ? "Approve for Gate OUT" : "Approve & Stock IN"}
                      </button>
                      <button type="button" className="btn min-h-[32px] border-crit/50 px-2.5 text-xs text-crit" onClick={() => inspect(b.id, "REJECT", b.gate_action)}>
                        <XCircle size={13} /> Reject
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!pending.length && <p className="p-4 text-sm text-muted">No pending gate entries for inspection.</p>}
        </section>
      )}

      {tab === "shelves" && (
        <section className="panel overflow-x-auto">
          <div className="border-b border-line px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted">
            Warehouse Shelf Locations (Level 2+ Only)
          </div>
          <table className="w-full">
            <thead>
              <tr>{["Shelf Code", "Zone / Rack", "Serial No.", "Product", "Qty", "Put-Away By", "Updated"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {shelved.map((s) => (
                <tr key={s.id} className="hover:bg-field">
                  <td className="td num font-bold text-ok">{s.warehouse_shelves?.shelf_code ?? "—"}</td>
                  <td className="td text-xs text-muted">{[s.warehouse_shelves?.zone, s.warehouse_shelves?.rack].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="td num text-xs">{s.serial_no}</td>
                  <td className="td"><span className="num text-xs text-muted">{s.materials.sku_code}</span> {s.materials.name}</td>
                  <td className="td num">{qty(s.quantity)} {s.materials.unit}</td>
                  <td className="td text-xs">{s.putaway_user?.employee_code ?? ""} {s.putaway_user?.full_name}</td>
                  <td className="td num text-xs text-muted">{stamp(s.putaway_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shelved.length && <p className="p-4 text-sm text-muted">No boxes shelved yet.</p>}
        </section>
      )}

      {tab === "floor" && (
        <div className="mx-auto max-w-lg space-y-3">
          <button onClick={() => { setNotice(""); setScanning(true); }} className="btn min-h-[64px] w-full border-2 border-ink text-lg">
            <Camera size={24} /> Scan Barcode (Product Lookup)
          </button>
          {ACTIONS.map(({ type, label, Icon, tone }) => (
            <button key={type} onClick={() => { setNotice(""); setInitialMat(null); setOpen(type); }} className={`btn min-h-[72px] w-full border-2 text-xl ${tone}`}>
              <Icon size={26} /> {label}
            </button>
          ))}
          <SupervisorRecentFeed />
        </div>
      )}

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
  return <AppShell title="Inspection & Warehouse"><SupervisorDesk /></AppShell>;
}
