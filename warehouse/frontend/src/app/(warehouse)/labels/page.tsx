"use client";
import { MapPin, Printer, QrCode } from "lucide-react";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import { api, qty } from "@/lib/api";
import type { Material } from "@/types/wms";

interface GeneratedLabel {
  id: string; serial_no: string; quantity: number; hsn_code: string | null; unit_price: number | null;
  sender_name: string | null; receiver_name: string | null; destination: string | null;
  encrypted_token: string; materials: { sku_code: string; name: string; unit: string };
}

interface Shelf {
  id: string; warehouse_id: string; shelf_code: string; zone: string | null; rack: string | null;
  description: string | null; warehouses?: { name: string };
}

function QrImg({ text }: { text: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    QRCode.toDataURL(text, { width: 220, margin: 2, errorCorrectionLevel: "M" }).then(setSrc).catch(() => {});
  }, [text]);
  return src ? <img src={src} alt="QR" className="h-32 w-32 shrink-0 rounded bg-white p-1" /> : null;
}

function LabelsDesk() {
  const { warehouses } = useSession();
  const [tab, setTab] = useState<"boxes" | "shelves">("boxes");
  const [materials, setMaterials] = useState<Material[]>([]);
  const [labels, setLabels] = useState<GeneratedLabel[]>([]);
  const [shelves, setShelves] = useState<Shelf[]>([]);

  const [matId, setMatId] = useState("");
  const [boxQty, setBoxQty] = useState("10");
  const [batchCount, setBatchCount] = useState("5");
  const [hsn, setHsn] = useState("");
  const [price, setPrice] = useState("");
  const [sender, setSender] = useState("");
  const [receiver, setReceiver] = useState("");
  const [dest, setDest] = useState("");
  const [notes, setNotes] = useState("");

  const [whId, setWhId] = useState(warehouses[0]?.id ?? "");
  const [shelfCode, setShelfCode] = useState("");
  const [zone, setZone] = useState("");
  const [rack, setRack] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    Promise.all([
      api.get<Material[]>("/api/materials"),
      api.get<GeneratedLabel[]>("/api/inward/labels"),
      api.get<Shelf[]>("/api/inward/shelves"),
    ]).then(([m, l, s]) => {
      setMaterials(m);
      setLabels(l);
      setShelves(s);
      if (!matId && m.length) {
        setMatId(m[0].id);
        setHsn(m[0].hsn_code ?? "");
        setPrice(String(m[0].selling_price ?? m[0].mrp ?? ""));
      }
      if (!whId && warehouses.length) setWhId(warehouses[0].id);
    }).catch((e) => setError(e.message));
  }, [matId, whId, warehouses]);

  useEffect(() => { load(); }, [load]);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const created = await api.post<GeneratedLabel[]>("/api/inward/labels/generate", {
        material_id: matId,
        quantity: Number(boxQty),
        batch_count: Number(batchCount),
        hsn_code: hsn.trim() || undefined,
        unit_price: price.trim() === "" ? undefined : Number(price),
        sender_name: sender.trim() || undefined,
        receiver_name: receiver.trim() || undefined,
        destination: dest.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      setLabels((prev) => [...created, ...prev]);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function addShelf(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/api/inward/shelves", {
        warehouse_id: whId,
        shelf_code: shelfCode.trim(),
        zone: zone.trim() || undefined,
        rack: rack.trim() || undefined,
      });
      setShelfCode("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 print:hidden">
        <button className={`btn ${tab === "boxes" ? "border-ink" : "text-muted"}`} onClick={() => setTab("boxes")}>
          <QrCode size={16} /> Encrypted Box Labels
        </button>
        <button className={`btn ${tab === "shelves" ? "border-ink" : "text-muted"}`} onClick={() => setTab("shelves")}>
          <MapPin size={16} /> Shelf Location Barcodes
        </button>
        <button type="button" className="btn ml-auto" onClick={() => window.print()}><Printer size={15} /> Print Labels</button>
      </div>

      {error && <p role="alert" className="text-sm text-crit print:hidden">{error}</p>}

      {tab === "boxes" && (
        <>
          <form onSubmit={generate} className="panel grid gap-3 p-4 sm:grid-cols-3 print:hidden">
            <label><span className="label">Product</span>
              <select className="input" value={matId} onChange={(e) => {
                setMatId(e.target.value);
                const m = materials.find((x) => x.id === e.target.value);
                if (m) { setHsn(m.hsn_code ?? ""); setPrice(String(m.selling_price ?? m.mrp ?? "")); }
              }} required>
                {materials.map((m) => <option key={m.id} value={m.id}>{m.sku_code} · {m.name}</option>)}
              </select>
            </label>
            <label><span className="label">Qty per Box</span><input className="input num" type="number" step="0.01" min="0.01" required value={boxQty} onChange={(e) => setBoxQty(e.target.value)} /></label>
            <label><span className="label">No. of Unique Boxes (1–50)</span><input className="input num" type="number" min="1" max="50" required value={batchCount} onChange={(e) => setBatchCount(e.target.value)} /></label>
            <label><span className="label">HSN Code</span><input className="input num" value={hsn} onChange={(e) => setHsn(e.target.value)} /></label>
            <label><span className="label">Price (₹)</span><input className="input num" type="number" step="0.01" min="0" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
            <label><span className="label">Sender (Isne Bheja)</span><input className="input" value={sender} onChange={(e) => setSender(e.target.value)} placeholder="Supplier / Hub" /></label>
            <label><span className="label">Receiver (Ye Receive Karega)</span><input className="input" value={receiver} onChange={(e) => setReceiver(e.target.value)} placeholder="Gate / Store" /></label>
            <label><span className="label">Destination (Yaha Jaa Raha)</span><input className="input" value={dest} onChange={(e) => setDest(e.target.value)} placeholder="Warehouse / Store" /></label>
            <label><span className="label">Extra Notes</span><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Batch / fragile" /></label>
            <div className="sm:col-span-3">
              <button className="btn w-full border-ok text-ok" disabled={busy}>
                <QrCode size={16} /> {busy ? "Generating..." : "Generate Encrypted Serial Labels"}
              </button>
            </div>
          </form>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {labels.map((l) => (
              <div key={l.id} className="panel flex items-center gap-3 p-3 print:border-black print:bg-white print:text-black">
                <QrImg text={l.encrypted_token} />
                <div className="min-w-0 flex-1 space-y-0.5 text-xs">
                  <p className="num font-bold text-ok print:text-black">{l.serial_no}</p>
                  <p className="truncate font-semibold">{l.materials.name}</p>
                  <p className="num text-muted print:text-black">Qty: {qty(l.quantity)} {l.materials.unit}{l.unit_price != null ? ` · ₹${qty(l.unit_price)}` : ""}</p>
                  {l.hsn_code && <p className="num text-[11px] text-muted print:text-black">HSN: {l.hsn_code}</p>}
                  {(l.sender_name || l.destination) && <p className="truncate text-[11px] text-muted print:text-black">{l.sender_name} → {l.destination}</p>}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "shelves" && (
        <>
          <form onSubmit={addShelf} className="panel grid gap-3 p-4 sm:grid-cols-4 print:hidden">
            <label><span className="label">Warehouse</span>
              <select className="input" value={whId} onChange={(e) => setWhId(e.target.value)} required>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
            <label><span className="label">Shelf Code</span><input className="input num uppercase" required value={shelfCode} onChange={(e) => setShelfCode(e.target.value)} placeholder="e.g. A-01-R1" /></label>
            <label><span className="label">Zone</span><input className="input" value={zone} onChange={(e) => setZone(e.target.value)} placeholder="e.g. Zone A" /></label>
            <label><span className="label">Rack</span><input className="input" value={rack} onChange={(e) => setRack(e.target.value)} placeholder="e.g. Rack 1" /></label>
            <div className="sm:col-span-4"><button className="btn w-full border-ok text-ok" disabled={busy}>Create Shelf Barcode</button></div>
          </form>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shelves.map((s) => (
              <div key={s.id} className="panel flex items-center gap-3 p-3 print:border-black print:bg-white print:text-black">
                <QrImg text={`LOC:${s.shelf_code}`} />
                <div className="space-y-0.5 text-xs">
                  <p className="num text-base font-bold text-ok print:text-black">{s.shelf_code}</p>
                  <p className="font-medium">{s.warehouses?.name}</p>
                  <p className="text-muted print:text-black">{[s.zone, s.rack].filter(Boolean).join(" · ") || "Warehouse Shelf"}</p>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function LabelsPage() {
  return <AppShell title="Encrypted Labels & Shelves"><LabelsDesk /></AppShell>;
}
