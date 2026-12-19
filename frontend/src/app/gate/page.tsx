"use client";
import { ArrowDownToLine, Camera, MapPin, PackageCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import BarcodeScannerModal from "@/components/wms/BarcodeScannerModal";
import { api, qty, stamp } from "@/lib/api";

interface DecodedBox {
  kind: "box" | "shelf";
  encrypted?: boolean;
  payload?: {
    sn: string; mid: string; sku: string; name: string; hsn?: string;
    price?: number; qty: number; unit: string; from?: string; to?: string; dest?: string; notes?: string;
  };
  box?: { id: string; status: string } | null;
  shelf?: { id: string; shelf_code: string; zone?: string | null; rack?: string | null };
}

interface GateBoxRow {
  id: string; serial_no: string; quantity: number; damaged_qty: number; gate_action: string;
  status: string; gate_at: string; materials: { sku_code: string; name: string; unit: string };
}

interface PutawayRow {
  id: string; serial_no: string; quantity: number;
  materials: { sku_code: string; name: string; unit: string };
}

function GateFloor() {
  const { profile, warehouses } = useSession();
  const whId = profile.warehouse_id ?? warehouses[0]?.id ?? "";

  const [tab, setTab] = useState<"gate" | "putaway">("gate");
  const [scanMode, setScanMode] = useState<"box" | "putaway_box" | "putaway_shelf" | null>(null);
  const [decoded, setDecoded] = useState<DecodedBox | null>(null);
  const [gateAction, setGateAction] = useState<"IN" | "OUT" | "DAMAGE">("IN");
  const [quantity, setQuantity] = useState("");
  const [damagedQty, setDamagedQty] = useState("0");
  const [remarks, setRemarks] = useState("");
  const [mine, setMine] = useState<GateBoxRow[]>([]);
  const [ready, setReady] = useState<PutawayRow[]>([]);
  const [putSerial, setPutSerial] = useState("");
  const [putShelf, setPutShelf] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    Promise.all([
      api.get<GateBoxRow[]>("/api/inward/gate-mine"),
      api.get<PutawayRow[]>("/api/inward/ready-for-putaway"),
    ]).then(([m, r]) => { setMine(m); setReady(r); }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleScan(code: string) {
    const mode = scanMode;
    setScanMode(null);
    setError("");
    setNotice("");
    try {
      const res = await api.post<DecodedBox>("/api/inward/decode", { code });
      if (mode === "box") {
        if (res.kind !== "box" || !res.payload) { setError("Scan a box QR/serial, not a shelf label"); return; }
        setDecoded(res);
        setQuantity(String(res.payload.qty));
      } else if (mode === "putaway_box") {
        if (res.kind !== "box" || !res.payload) { setError("Scan a box QR/serial"); return; }
        setPutSerial(res.payload.sn);
      } else if (mode === "putaway_shelf") {
        if (res.kind === "shelf" && res.shelf) setPutShelf(res.shelf.shelf_code);
        else setPutShelf(code.replace(/^LOC:/i, "").trim());
      }
    } catch (err) {
      if (mode === "putaway_shelf") setPutShelf(code.replace(/^LOC:/i, "").trim());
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
      setNotice(`Gate entry recorded for ${decoded.payload.sn} — sent to Supervisor for inspection`);
      setDecoded(null);
      setRemarks("");
      setDamagedQty("0");
      load();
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
      load();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex gap-2">
        <button className={`btn flex-1 ${tab === "gate" ? "border-ink" : "text-muted"}`} onClick={() => setTab("gate")}>
          <ArrowDownToLine size={16} /> 1. Gate Entry (Level 1)
        </button>
        <button className={`btn flex-1 ${tab === "putaway" ? "border-ink" : "text-muted"}`} onClick={() => setTab("putaway")}>
          <MapPin size={16} /> 2. Shelf Put-Away ({ready.length})
        </button>
      </div>

      {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      {notice && <p role="status" className="panel border-ok/40 p-3 text-sm text-ok">{notice}</p>}

      {tab === "gate" && (
        <>
          <button type="button" className="btn min-h-[60px] w-full border-2 border-ok text-lg text-ok" onClick={() => setScanMode("box")}>
            <Camera size={22} /> Scan Encrypted Box QR / Serial
          </button>

          {decoded?.payload && (
            <form onSubmit={submitGate} className="panel space-y-3 p-4">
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

              {decoded.box ? (
                <p className="text-xs text-warn">Already recorded at gate (Status: {decoded.box.status})</p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <label><span className="label">Action</span>
                      <select className="input" value={gateAction} onChange={(e) => setGateAction(e.target.value as "IN" | "OUT" | "DAMAGE")}>
                        <option value="IN">IN (Received)</option>
                        <option value="OUT">OUT</option>
                        <option value="DAMAGE">DAMAGE</option>
                      </select>
                    </label>
                    <label><span className="label">Qty ({decoded.payload.unit})</span><input className="input num" type="number" step="0.01" required value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
                    <label><span className="label">Damaged Qty</span><input className="input num" type="number" step="0.01" min="0" value={damagedQty} onChange={(e) => setDamagedQty(e.target.value)} /></label>
                  </div>
                  <label className="block"><span className="label">Gate Remarks</span><input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Condition / seal check notes" /></label>
                  <button className="btn min-h-[48px] w-full border-ok text-ok" disabled={busy}>
                    {busy ? "Saving..." : "Submit Gate Entry"}
                  </button>
                </>
              )}
            </form>
          )}

          <section className="panel overflow-x-auto">
            <div className="border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-muted">My Gate Entries (Only Yours)</div>
            <table className="w-full">
              <thead><tr>{["Time", "Serial", "Product", "Qty", "Status"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>
                {mine.map((m) => (
                  <tr key={m.id} className="hover:bg-field">
                    <td className="td num text-xs text-muted">{stamp(m.gate_at)}</td>
                    <td className="td num text-xs text-ok">{m.serial_no}</td>
                    <td className="td">{m.materials.name}</td>
                    <td className="td num">{qty(m.quantity)} {m.materials.unit}</td>
                    <td className="td num text-xs">{m.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!mine.length && <p className="p-4 text-sm text-muted">No gate entries recorded by you yet.</p>}
          </section>
        </>
      )}

      {tab === "putaway" && (
        <div className="space-y-4">
          <form onSubmit={submitPutaway} className="panel space-y-3 p-4">
            <h2 className="flex items-center gap-2 font-bold"><PackageCheck size={18} className="text-ok" /> Scan Box &amp; Shelf Barcode</h2>
            <div>
              <span className="label">1. Box Serial Number</span>
              <div className="flex gap-2">
                <input className="input num flex-1" required value={putSerial} onChange={(e) => setPutSerial(e.target.value)} placeholder="Scan or select approved box below" />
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

          <section className="panel overflow-x-auto">
            <div className="border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-muted">Approved Boxes Ready for Shelf</div>
            <ul className="divide-y divide-line">
              {ready.map((r) => (
                <li key={r.id} className="flex items-center justify-between p-3 text-sm">
                  <div>
                    <p className="num text-xs font-bold text-ok">{r.serial_no}</p>
                    <p>{r.materials.name} · <span className="num">{qty(r.quantity)} {r.materials.unit}</span></p>
                  </div>
                  <button type="button" className="btn text-xs" onClick={() => setPutSerial(r.serial_no)}>Select</button>
                </li>
              ))}
            </ul>
            {!ready.length && <p className="p-4 text-sm text-muted">No inspected boxes waiting for put-away.</p>}
          </section>
        </div>
      )}

      {scanMode && <BarcodeScannerModal onDetected={handleScan} onClose={() => setScanMode(null)} />}
    </div>
  );
}

export default function GatePage() {
  return <AppShell title="Gate & Put-Away"><GateFloor /></AppShell>;
}
