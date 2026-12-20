"use client";
import { AlertTriangle, Camera, CheckCircle2, ClipboardCheck, MapPin, Minus, Plus, X, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import BarcodeScannerModal from "@/components/shared/BarcodeScannerModal";
import ProductLookupModal from "@/components/supervisor/ProductLookupModal";
import QuickTxnDrawer from "@/components/supervisor/QuickTxnDrawer";
import SupervisorRecentFeed from "@/components/supervisor/SupervisorRecentFeed";
import { api, qty, stamp } from "@/lib/api";
import type { Material, TxnType } from "@/types/wms";

interface MaterialDetail {
  sku_code: string; name: string; unit: string; hsn_code?: string | null;
  barcode?: string | null; brand?: string | null; mrp?: number | null;
  selling_price?: number | null; cost_price?: number | null; gst_rate?: number | null;
}

interface LabelInfo {
  serial_no: string; hsn_code?: string | null; unit_price?: number | null;
  sender_name?: string | null; receiver_name?: string | null; destination?: string | null;
  notes?: string | null; created_at?: string | null;
}

interface PendingBox {
  id: string; serial_no: string; quantity: number; damaged_qty: number; gate_action: string;
  status: string; gate_remarks: string | null; gate_at: string;
  materials: MaterialDetail;
  warehouses: { name: string };
  warehouse_shelves?: { shelf_code: string; zone?: string | null; rack?: string | null } | null;
  gate_user?: { full_name: string; employee_code?: string | null };
  label_info?: LabelInfo | null;
}

interface ShelfBox {
  id: string; serial_no: string; quantity: number; putaway_at: string; gate_action?: string; status?: string;
  gate_remarks?: string | null; gate_at?: string;
  materials: MaterialDetail;
  warehouses: { name: string };
  warehouse_shelves?: { shelf_code: string; zone?: string | null; rack?: string | null } | null;
  putaway_user?: { full_name: string; employee_code?: string | null };
  label_info?: LabelInfo | null;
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
  const [selectedBox, setSelectedBox] = useState<((PendingBox | ShelfBox) & { isPending?: boolean }) | null>(null);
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
                    <button type="button" onClick={() => setSelectedBox({ ...b, isPending: true })} className="hover:underline text-left">
                      <span className={b.gate_action === "OUT" ? "text-out" : "text-ok"}>{b.serial_no}</span>
                    </button>
                    <span className={`ml-1.5 rounded border px-1 py-0.5 text-[10px] ${b.gate_action === "OUT" ? "border-out/40 text-out" : "border-ok/40 text-ok"}`}>
                      {b.gate_action}
                    </span>
                  </td>
                  <td className="td">
                    <button type="button" onClick={() => setSelectedBox({ ...b, isPending: true })} className="hover:underline text-left">
                      <span className="num text-xs text-muted">{b.materials.sku_code}</span> {b.materials.name}
                    </button>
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
                  <td className="td num text-xs">
                    <button type="button" onClick={() => setSelectedBox({ ...s, isPending: false })} className="text-ok hover:underline">
                      {s.serial_no}
                    </button>
                  </td>
                  <td className="td">
                    <button type="button" onClick={() => setSelectedBox({ ...s, isPending: false })} className="hover:underline text-left">
                      <span className="num text-xs text-muted">{s.materials.sku_code}</span> {s.materials.name}
                    </button>
                  </td>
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
      {selectedBox && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-black/70 p-4" onClick={() => setSelectedBox(null)}>
          <div className="panel max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <p className="num text-xs font-bold text-ok">{selectedBox.serial_no}</p>
                <h2 className="text-lg font-bold">{selectedBox.materials.name}</h2>
                <p className="num text-xs text-muted">SKU: {selectedBox.materials.sku_code}{selectedBox.materials.brand ? ` · ${selectedBox.materials.brand}` : ""}</p>
              </div>
              <button type="button" className="btn px-2.5" onClick={() => setSelectedBox(null)} aria-label="Close"><X size={16} /></button>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-field p-3 text-xs">
              <div><span className="text-muted">Action / Status:</span><p className="num font-semibold">{selectedBox.gate_action ?? "IN"} · {selectedBox.status ?? "SHELVED"}</p></div>
              <div><span className="text-muted">Quantity:</span><p className="num font-semibold">{qty(selectedBox.quantity)} {selectedBox.materials.unit}{"damaged_qty" in selectedBox && selectedBox.damaged_qty > 0 ? ` (${qty(selectedBox.damaged_qty)} dmg)` : ""}</p></div>
              <div><span className="text-muted">HSN Code:</span><p className="num">{selectedBox.label_info?.hsn_code || selectedBox.materials.hsn_code || "—"}</p></div>
              <div><span className="text-muted">Barcode:</span><p className="num">{selectedBox.materials.barcode || "—"}</p></div>
              <div><span className="text-muted">MRP / Selling / Cost:</span><p className="num">₹{qty(selectedBox.materials.mrp ?? 0)} / ₹{qty(selectedBox.materials.selling_price ?? 0)} / ₹{qty(selectedBox.materials.cost_price ?? 0)}</p></div>
              <div><span className="text-muted">GST Rate / Label Price:</span><p className="num">{selectedBox.materials.gst_rate ?? 0}% · ₹{qty(selectedBox.label_info?.unit_price ?? 0)}</p></div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-field p-3 text-xs">
              <div><span className="text-muted">Warehouse:</span><p className="font-medium">{selectedBox.warehouses?.name || "—"}</p></div>
              <div><span className="text-muted">Shelf Location:</span><p className="num font-semibold text-ok">{selectedBox.warehouse_shelves ? `${selectedBox.warehouse_shelves.shelf_code}${selectedBox.warehouse_shelves.zone ? ` (${selectedBox.warehouse_shelves.zone})` : ""}` : "—"}</p></div>
              <div><span className="text-muted">Sender (From):</span><p>{selectedBox.label_info?.sender_name || "—"}</p></div>
              <div><span className="text-muted">Receiver / Dest:</span><p>{[selectedBox.label_info?.receiver_name, selectedBox.label_info?.destination].filter(Boolean).join(" → ") || "—"}</p></div>
              <div><span className="text-muted">Staff:</span><p>{"gate_user" in selectedBox && selectedBox.gate_user ? `${selectedBox.gate_user.employee_code ?? ""} ${selectedBox.gate_user.full_name}` : "putaway_user" in selectedBox && selectedBox.putaway_user ? `${selectedBox.putaway_user.employee_code ?? ""} ${selectedBox.putaway_user.full_name}` : "—"}</p></div>
              <div><span className="text-muted">Recorded At:</span><p className="num">{stamp(("gate_at" in selectedBox ? selectedBox.gate_at : undefined) || ("putaway_at" in selectedBox ? selectedBox.putaway_at : undefined) || "")}</p></div>
              {(selectedBox.gate_remarks || selectedBox.label_info?.notes) && (
                <div className="col-span-2"><span className="text-muted">Remarks / Notes:</span><p>{[selectedBox.gate_remarks, selectedBox.label_info?.notes].filter(Boolean).join(" · ")}</p></div>
              )}
            </div>

            {selectedBox.isPending && (
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  className={`btn flex-1 ${selectedBox.gate_action === "OUT" ? "border-out text-out" : "border-ok text-ok"}`}
                  onClick={() => { const b = selectedBox; setSelectedBox(null); inspect(b.id, "APPROVE", b.gate_action); }}
                >
                  <CheckCircle2 size={15} /> {selectedBox.gate_action === "OUT" ? "Approve for Gate OUT" : "Approve & Stock IN"}
                </button>
                <button
                  type="button"
                  className="btn border-crit/50 text-crit"
                  onClick={() => { const b = selectedBox; setSelectedBox(null); inspect(b.id, "REJECT", b.gate_action); }}
                >
                  <XCircle size={15} /> Reject
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function SupervisorPage() {
  return <AppShell title="Inspection & Warehouse"><SupervisorDesk /></AppShell>;
}
