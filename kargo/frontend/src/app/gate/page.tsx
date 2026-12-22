"use client";
import { AlertTriangle, Camera, MapPin, Minus, PackageCheck, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import BarcodeScannerModal from "@/components/shared/BarcodeScannerModal";
import { api, qty, stamp } from "@/lib/api";

interface ShelfSuggestion {
  shelf_id: string; shelf_code: string; zone?: string | null; rack?: string | null;
  warehouse_name?: string; shelved_qty: number;
}

interface DecodedBox {
  kind: "box" | "shelf";
  encrypted?: boolean;
  label_type?: "IN" | "OUT";
  payload?: {
    sn: string; mid: string; lt?: "IN" | "OUT"; sku: string; name: string; hsn?: string;
    price?: number; qty: number; unit: string; from?: string; to?: string; dest?: string; notes?: string;
  };
  box?: {
    id: string; status: string; gate_action: string; quantity: number; damaged_qty: number;
    gate_remarks?: string | null; inspection_remarks?: string | null;
    warehouse_shelves?: { shelf_code: string; zone?: string | null; rack?: string | null } | null;
  } | null;
  shelf?: { id: string; shelf_code: string; zone?: string | null; rack?: string | null };
}

interface MyActivityRow {
  id: string; serial_no: string; quantity: number; damaged_qty: number; gate_action: string;
  status: string; gate_at: string; putaway_at?: string | null;
  materials: { sku_code: string; name: string; unit: string };
}

function GateFloor() {
  const { profile, warehouses } = useSession();
  const whId = profile.warehouse_id ?? warehouses[0]?.id ?? "";
  const hasInspection = profile.features?.feat_supervisor_inspection !== false;

  const [scanMode, setScanMode] = useState<"box" | "putaway_box" | "putaway_shelf" | "out_pick_box" | "out_pick_shelf" | null>(null);
  const [decoded, setDecoded] = useState<DecodedBox | null>(null);
  const [gateAction, setGateAction] = useState<"IN" | "OUT" | "DAMAGE">("IN");
  const [quantity, setQuantity] = useState("");
  const [damagedQty, setDamagedQty] = useState("0");
  const [remarks, setRemarks] = useState("");
  const [mine, setMine] = useState<MyActivityRow[]>([]);
  const [putawayOpen, setPutawayOpen] = useState(false);
  const [putSerial, setPutSerial] = useState("");
  const [putShelf, setPutShelf] = useState("");
  const [outPickOpen, setOutPickOpen] = useState(false);
  const [outPickBox, setOutPickBox] = useState<DecodedBox["payload"] | null>(null);
  const [outPickShelf, setOutPickShelf] = useState("");
  const [outPickQty, setOutPickQty] = useState("");
  const [shelfHints, setShelfHints] = useState<ShelfSuggestion[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadMine = useCallback(() => {
    api.get<MyActivityRow[]>("/api/inward/gate-mine").then(setMine).catch((e) => setError(e.message));
  }, []);

  useEffect(() => { loadMine(); }, [loadMine]);

  function startGateAction(action: "IN" | "OUT" | "DAMAGE") {
    setError("");
    setNotice("");
    setDecoded(null);
    setPutawayOpen(false);
    setOutPickOpen(false);
    setGateAction(action);
    setScanMode("box");
  }

  function startPutaway() {
    setError("");
    setNotice("");
    setDecoded(null);
    setOutPickOpen(false);
    setPutawayOpen(true);
    setScanMode("putaway_box");
  }

  function startOutPick() {
    setError("");
    setNotice("");
    setDecoded(null);
    setPutawayOpen(false);
    setOutPickBox(null);
    setOutPickShelf("");
    setShelfHints([]);
    setOutPickOpen(true);
    setScanMode("out_pick_box");
  }

  async function handleScan(code: string) {
    const mode = scanMode;
    setScanMode(null);
    setError("");
    setNotice("");
    try {
      const trimmed = code.trim();
      if ((mode === "box" && gateAction === "OUT") || mode === "out_pick_box") {
        if (trimmed.startsWith("KNTIN1:") || trimmed.startsWith("KNT1:") || trimmed.startsWith("SN-IN-")) {
          setError("Encrypted Stock IN label cannot be scanned with Stock OUT scanner.");
          return;
        }
      }
      if (mode === "box" && gateAction === "IN" && (trimmed.startsWith("KNTOUT1:") || trimmed.startsWith("SN-OUT-"))) {
        setError("Encrypted Stock OUT label cannot be scanned with Stock IN scanner.");
        return;
      }
      const expectedType =
        mode === "out_pick_box"
          ? "OUT"
          : mode === "box" && (gateAction === "IN" || gateAction === "OUT")
            ? gateAction
            : undefined;
      const stage = mode === "out_pick_box" ? "pick" : "gate";
      const res = await api.post<DecodedBox>("/api/inward/decode", { code: trimmed, expected_type: expectedType, stage });
      if (mode === "box") {
        if (res.kind !== "box" || !res.payload) { setError("Scan a box QR/serial, not a shelf label"); return; }
        setDecoded(res);
        setQuantity(String(res.payload.qty));
        if (res.box?.status === "INSPECTED_APPROVED") {
          setPutSerial(res.payload.sn);
        }
      } else if (mode === "out_pick_box") {
        if (res.kind !== "box" || !res.payload) { setError("Scan a Stock OUT box QR/serial"); return; }
        if (res.box) {
          setError(`Box ${res.payload.sn} already recorded (Status: ${res.box.status})`);
          return;
        }
        setOutPickBox(res.payload);
        setOutPickQty(String(res.payload.qty));
        setOutPickOpen(true);
        api.get<ShelfSuggestion[]>(`/api/inward/shelf-locations?material_id=${res.payload.mid}`)
          .then((hints) => {
            setShelfHints(hints);
            if (hints.length === 1) setOutPickShelf(hints[0].shelf_code);
          })
          .catch(() => {});
      } else if (mode === "out_pick_shelf") {
        if (res.kind === "shelf" && res.shelf) setOutPickShelf(res.shelf.shelf_code);
        else setOutPickShelf(trimmed.replace(/^LOC:/i, "").trim().toUpperCase());
      } else if (mode === "putaway_box") {
        if (res.kind !== "box" || !res.payload) { setError("Scan a box QR/serial"); return; }
        if (res.box && res.box.status !== "INSPECTED_APPROVED") {
          setDecoded(res);
          setPutawayOpen(false);
          return;
        }
        setPutSerial(res.payload.sn);
        setPutawayOpen(true);
      } else if (mode === "putaway_shelf") {
        if (res.kind === "shelf" && res.shelf) setPutShelf(res.shelf.shelf_code);
        else setPutShelf(trimmed.replace(/^LOC:/i, "").trim());
      }
    } catch (err) {
      if (mode === "putaway_shelf") setPutShelf(code.replace(/^LOC:/i, "").trim());
      else if (mode === "out_pick_shelf") setOutPickShelf(code.replace(/^LOC:/i, "").trim().toUpperCase());
      else setError((err as Error).message);
    }
  }

  async function submitGate(e: React.FormEvent) {
    e.preventDefault();
    if (!decoded?.payload || !whId) return;
    setBusy(true);
    setError("");
    try {
      await api.post("/api/inward/gate-entry", {
        serial_no: decoded.payload.sn,
        warehouse_id: whId,
        material_id: decoded.payload.mid,
        quantity: Number(quantity),
        damaged_qty: Number(damagedQty) || 0,
        gate_action: gateAction,
        remarks: remarks.trim() || undefined,
      });
      setNotice(
        gateAction === "OUT"
          ? `Gate OUT dispatched for ${decoded.payload.sn} — stock deducted (no inspection needed)`
          : `Gate ${gateAction} recorded for ${decoded.payload.sn} — sent to Supervisor for inspection`,
      );
      setDecoded(null);
      setRemarks("");
      setDamagedQty("0");
      loadMine();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function submitOutPick(e: React.FormEvent) {
    e.preventDefault();
    if (!outPickBox || !whId || !outPickShelf.trim()) {
      setError("Scan both Stock OUT box and Shelf barcode");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.post("/api/inward/out-pick", {
        serial_no: outPickBox.sn,
        warehouse_id: whId,
        material_id: outPickBox.mid,
        shelf_code: outPickShelf.trim(),
        quantity: Number(outPickQty),
      });
      setNotice(`Picked ${outPickBox.sn} from shelf ${outPickShelf.trim().toUpperCase()} — sent to Supervisor for inspection`);
      setOutPickOpen(false);
      setOutPickBox(null);
      setOutPickShelf("");
      setShelfHints([]);
      loadMine();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function submitPutaway(e: React.FormEvent) {
    e.preventDefault();
    if (!putSerial || !putShelf) { setError("Scan both box serial and shelf barcode"); return; }
    setBusy(true);
    setError("");
    try {
      await api.post("/api/inward/putaway", { serial_no: putSerial, shelf_code: putShelf });
      setNotice(`Box ${putSerial} placed on shelf ${putShelf}`);
      setPutSerial("");
      setPutShelf("");
      setPutawayOpen(false);
      setDecoded(null);
      loadMine();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => startGateAction("IN")} className="btn min-h-[68px] border-2 border-ok text-base text-ok">
          <Plus size={20} /> Gate Stock IN
        </button>
        <button type="button" onClick={() => startGateAction("OUT")} className="btn min-h-[68px] border-2 border-out text-base text-out">
          <Minus size={20} /> Gate Stock OUT
        </button>
        <button type="button" onClick={() => startGateAction("DAMAGE")} className="btn min-h-[68px] border-2 border-crit text-base text-crit">
          <AlertTriangle size={20} /> Report Damage
        </button>
        {hasInspection ? (
          <>
            <button type="button" onClick={startPutaway} className="btn min-h-[68px] border-2 border-ink text-base">
              <MapPin size={20} /> Shelf Put-Away (IN)
            </button>
            <button type="button" onClick={startOutPick} className="btn col-span-2 min-h-[56px] border-2 border-out/70 text-base text-out">
              <MapPin size={20} /> Shelf Pick for Stock OUT (Step 1)
            </button>
          </>
        ) : (
          <div className="panel flex items-center justify-center p-3 text-center text-xs text-muted">
            Tier 1 Direct Gate Mode — Stock IN/OUT posts directly
          </div>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      {notice && <p role="status" className="panel border-ok/40 p-3 text-sm text-ok">{notice}</p>}

      {decoded?.payload && (
        <div className="panel space-y-3 p-4">
          <div className="flex items-center justify-between border-b border-line pb-2">
            <div>
              <p className="font-bold">{decoded.payload.name}</p>
              <p className="num text-xs text-ok">Serial: {decoded.payload.sn} · SKU: {decoded.payload.sku}</p>
            </div>
            {decoded.encrypted && <span className="rounded border border-ok/40 px-2 py-0.5 text-[10px] text-ok">ENCRYPTED</span>}
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs text-muted">
            <div>From: <span className="text-ink">{decoded.payload.from || "—"}</span></div>
            <div>Receiver: <span className="text-ink">{decoded.payload.to || "—"}</span></div>
            <div>Destination: <span className="text-ink">{decoded.payload.dest || "—"}</span></div>
            <div>HSN: <span className="num text-ink">{decoded.payload.hsn || "—"}</span></div>
          </div>

          {decoded.box && decoded.box.status !== "OUT_APPROVED" ? (
            <div className="space-y-3 rounded border border-line bg-field p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold uppercase">Current Status: {decoded.box.status}</span>
                <span className="num text-muted">Gate Action: {decoded.box.gate_action} · Qty: {qty(decoded.box.quantity)}</span>
              </div>
              {decoded.box.gate_remarks && <p className="text-muted">Gate Note: {decoded.box.gate_remarks}</p>}
              {decoded.box.inspection_remarks && <p className="text-muted">Inspection Note: {decoded.box.inspection_remarks}</p>}

              {decoded.box.status === "PENDING_INSPECTION" && (
                <p className="text-warn">Already checked in at gate. Waiting for Supervisor final inspection.</p>
              )}
              {decoded.box.status === "INSPECTED_APPROVED" && (
                <div className="space-y-2 pt-1">
                  <p className="font-semibold text-ok">Approved by Supervisor! Scan Shelf Barcode to place this box:</p>
                  <form onSubmit={submitPutaway} className="flex gap-2">
                    <input className="input num flex-1" required value={putShelf} onChange={(e) => setPutShelf(e.target.value)} placeholder="Scan shelf QR (e.g. A-01-R1)" />
                    <button type="button" className="btn" onClick={() => setScanMode("putaway_shelf")}><Camera size={16} /></button>
                    <button className="btn border-ok text-ok" disabled={busy}>Save Shelf</button>
                  </form>
                </div>
              )}
              {(decoded.box.status === "DAMAGED" || decoded.box.status === "REJECTED") && (
                <p className="text-crit">Marked {decoded.box.status} — do NOT place on main warehouse shelf.</p>
              )}
              {decoded.box.status === "SHELVED" && (
                <p className="text-ok">Already shelved and recorded in warehouse database.</p>
              )}
            </div>
          ) : (
            <form onSubmit={submitGate} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <label><span className="label">Action</span>
                  <select className="input" value={gateAction} onChange={(e) => setGateAction(e.target.value as "IN" | "OUT" | "DAMAGE")}>
                    {(decoded.label_type ?? decoded.payload.lt ?? "IN") === "OUT" ? (
                      <option value="OUT">OUT (Dispatch)</option>
                    ) : (
                      <>
                        <option value="IN">IN (Received)</option>
                        <option value="DAMAGE">DAMAGE</option>
                      </>
                    )}
                  </select>
                </label>
                <label><span className="label">Qty ({decoded.payload.unit})</span><input className="input num" type="number" step="0.01" required value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
                <label><span className="label">Damaged Qty</span><input className="input num" type="number" step="0.01" min="0" value={damagedQty} onChange={(e) => setDamagedQty(e.target.value)} /></label>
              </div>
              <label className="block"><span className="label">Gate Remarks</span><input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Condition / seal check notes" /></label>
              <button className="btn min-h-[48px] w-full border-ok text-ok" disabled={busy}>
                {busy ? "Saving..." : `Confirm Gate ${gateAction}`}
              </button>
            </form>
          )}
        </div>
      )}

      {outPickOpen && (
        <form onSubmit={submitOutPick} className="panel space-y-3 border-out/40 p-4">
          <h2 className="flex items-center gap-2 font-bold text-out">
            <MapPin size={18} /> Step 1: Shelf Pick for Stock OUT
          </h2>
          {outPickBox ? (
            <div className="rounded border border-line bg-field p-3 text-xs space-y-1">
              <p className="font-semibold text-ink">{outPickBox.name} · <span className="num text-out">{outPickBox.sn}</span></p>
              <p className="num text-muted">SKU: {outPickBox.sku}{outPickBox.hsn ? ` · HSN: ${outPickBox.hsn}` : ""} · Qty: {qty(outPickBox.qty)} {outPickBox.unit}</p>
            </div>
          ) : (
            <button type="button" className="btn w-full border-out text-out" onClick={() => setScanMode("out_pick_box")}>
              <Camera size={16} /> Scan Stock OUT Box QR
            </button>
          )}

          {shelfHints.length > 0 && (
            <div className="rounded border border-ok/30 bg-field p-2.5 text-xs space-y-1">
              <p className="font-semibold text-ok">Suggested Shelves (from prior SKU/HSN history):</p>
              <div className="flex flex-wrap gap-1.5">
                {shelfHints.map((h) => (
                  <button
                    key={h.shelf_id}
                    type="button"
                    onClick={() => setOutPickShelf(h.shelf_code)}
                    className={`btn min-h-[28px] px-2 text-xs ${outPickShelf === h.shelf_code ? "border-ok text-ok" : ""}`}
                  >
                    {h.shelf_code} ({qty(h.shelved_qty)})
                  </button>
                ))}
              </div>
            </div>
          )}

          {outPickBox && (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <label><span className="label">1. Shelf Barcode (LOC:...)</span>
                  <div className="flex gap-2">
                    <input className="input num flex-1 uppercase" required value={outPickShelf} onChange={(e) => setOutPickShelf(e.target.value)} placeholder="Scan shelf QR" />
                    <button type="button" className="btn border-out text-out" onClick={() => setScanMode("out_pick_shelf")}><Camera size={16} /></button>
                  </div>
                </label>
                <label><span className="label">2. Pick Qty ({outPickBox.unit})</span>
                  <input className="input num" type="number" step="0.01" min="0.01" required value={outPickQty} onChange={(e) => setOutPickQty(e.target.value)} />
                </label>
              </div>
              <button className="btn min-h-[48px] w-full border-out text-out" disabled={busy}>
                {busy ? "Recording Pick..." : "Confirm Shelf Pick → Send to Supervisor"}
              </button>
            </>
          )}
        </form>
      )}

      {putawayOpen && !decoded && (
        <form onSubmit={submitPutaway} className="panel space-y-3 p-4">
          <h2 className="flex items-center gap-2 font-bold"><PackageCheck size={18} className="text-ok" /> Shelf Put-Away (Scan Box &amp; Shelf)</h2>
          <div>
            <span className="label">1. Box Serial Number</span>
            <div className="flex gap-2">
              <input className="input num flex-1" required value={putSerial} onChange={(e) => setPutSerial(e.target.value)} placeholder="Scan box QR" />
              <button type="button" className="btn" onClick={() => setScanMode("putaway_box")}><Camera size={16} /></button>
            </div>
          </div>
          <div>
            <span className="label">2. Shelf Barcode (LOC:...)</span>
            <div className="flex gap-2">
              <input className="input num flex-1" required value={putShelf} onChange={(e) => setPutShelf(e.target.value)} placeholder="Scan shelf QR (e.g. A-01-R1)" />
              <button type="button" className="btn border-ok text-ok" onClick={() => setScanMode("putaway_shelf")}><Camera size={16} /></button>
            </div>
          </div>
          <button className="btn min-h-[48px] w-full border-ok text-ok" disabled={busy}>
            {busy ? "Updating..." : "Confirm Shelf Location"}
          </button>
        </form>
      )}

      <section className="panel overflow-x-auto">
        <div className="border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-muted">
          My Gate &amp; Put-Away Activity ({profile.full_name})
        </div>
        <table className="w-full">
          <thead><tr>{["Time", "Serial", "Product", "Action", "Qty", "Status"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {mine.map((m) => (
              <tr key={m.id} className="hover:bg-field">
                <td className="td num text-xs text-muted">{stamp(m.putaway_at || m.gate_at)}</td>
                <td className="td num text-xs text-ok">{m.serial_no}</td>
                <td className="td">{m.materials.name}</td>
                <td className="td num text-xs">{m.gate_action}</td>
                <td className="td num">{qty(m.quantity)} {m.materials.unit}</td>
                <td className="td num text-xs">{m.gate_action === "OUT" && m.status === "INSPECTED_APPROVED" ? "DISPATCHED" : m.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!mine.length && <p className="p-4 text-sm text-muted">No entries recorded under your login yet.</p>}
      </section>

      {scanMode && <BarcodeScannerModal onDetected={handleScan} onClose={() => setScanMode(null)} />}
    </div>
  );
}

export default function GatePage() {
  return <AppShell title="Gate & Put-Away"><GateFloor /></AppShell>;
}
