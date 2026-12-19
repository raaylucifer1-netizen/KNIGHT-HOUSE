"use client";
import { Camera, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, qty } from "@/lib/api";
import type { Category, Material } from "@/types/wms";
import BarcodeScannerModal from "@/components/shared/BarcodeScannerModal";

export default function MaterialModal({ materials, onClose, onSaved }: {
  materials: Material[]; onClose: () => void; onSaved: () => void;
}) {
  const [editing, setEditing] = useState<Material | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCat, setSelectedCat] = useState("");
  const [newCat, setNewCat] = useState("");
  const [addingCat, setAddingCat] = useState(false);
  const [barcode, setBarcode] = useState("");
  const [hsnCode, setHsnCode] = useState("");
  const [skuCode, setSkuCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadCategories() {
    try {
      const list = await api.get<Category[]>("/api/categories");
      setCategories(list);
      setSelectedCat((prev) => prev || list[0]?.name || "");
    } catch {
      // fallback to existing material categories if categories table not migrated yet
      const unique = Array.from(new Set(materials.map((m) => m.category).filter(Boolean))).sort();
      setCategories(unique.map((name, i) => ({ id: String(i), name })));
      setSelectedCat((prev) => prev || unique[0] || "");
    }
  }

  useEffect(() => {
    loadCategories();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setBarcode(editing?.barcode ?? "");
    setHsnCode(editing?.hsn_code ?? "");
    setSkuCode(editing?.sku_code ?? "");
    if (editing?.category) setSelectedCat(editing.category);
  }, [editing]);

  async function addCategory() {
    const name = newCat.trim();
    if (!name) return;
    setError("");
    try {
      const created = await api.post<Category>("/api/categories", { name });
      setCategories((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedCat(created.name);
      setNewCat("");
      setAddingCat(false);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function removeCategory(cat: Category) {
    setError("");
    try {
      await api.del(`/api/categories/${cat.id}`);
      const next = categories.filter((c) => c.id !== cat.id);
      setCategories(next);
      if (selectedCat === cat.name) setSelectedCat(next[0]?.name ?? "");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedCat.trim()) { setError("Select or add a category first"); return; }
    setBusy(true);
    setError("");
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v));
    const common = {
      name: f.name,
      category: selectedCat.trim(),
      min_stock_alert: Number(f.min_stock_alert),
      barcode: barcode.trim() || null,
      brand: f.brand.trim() || null,
      cost_price: numOrNull(f.cost_price),
      mrp: numOrNull(f.mrp),
      selling_price: numOrNull(f.selling_price),
      gst_rate: f.gst_rate.trim() === "" ? 0 : Number(f.gst_rate),
      hsn_code: hsnCode.trim() || null,
    };
    try {
      if (editing) await api.patch(`/api/materials/${editing.id}`, common);
      else await api.post("/api/materials", { ...common, sku_code: skuCode.trim(), unit: f.unit });
      form.reset();
      setBarcode("");
      setHsnCode("");
      setSkuCode("");
      setEditing(null);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-black/70 p-4">
      <div className="panel max-h-[90vh] w-full max-w-2xl overflow-y-auto p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-bold">Master Product / Material</h2>
          <button className="btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <form key={editing?.id ?? "new"} onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className="label">SKU code</span>
            <div className="flex gap-1">
              <input className="input num flex-1" value={skuCode} onChange={(e) => setSkuCode(e.target.value)} required maxLength={64} disabled={!!editing} placeholder="e.g. KNT-1042" />
              {!editing && (
                <button type="button" className="btn px-2.5" title="Auto-generate SKU" onClick={() => setSkuCode(`KNT-${Math.floor(1000 + Math.random() * 9000)}`)}>
                  <Sparkles size={15} />
                </button>
              )}
            </div>
          </div>
          <label><span className="label">Name</span><input className="input" name="name" required maxLength={200} defaultValue={editing?.name} /></label>

          <div>
            <span className="label">Barcode</span>
            <div className="flex gap-1">
              <input className="input num flex-1" value={barcode} onChange={(e) => setBarcode(e.target.value)} maxLength={64} placeholder="Scan or type barcode" />
              <button type="button" className="btn" onClick={() => setScanning(true)} title="Scan with camera"><Camera size={16} /></button>
            </div>
          </div>

          <label><span className="label">Brand</span><input className="input" name="brand" maxLength={100} defaultValue={editing?.brand ?? ""} placeholder="Optional" /></label>

          <div className="sm:col-span-2">
            <span className="label">Category</span>
            <div className="flex flex-wrap gap-2">
              <select className="input flex-1" value={selectedCat} onChange={(e) => setSelectedCat(e.target.value)}>
                {!categories.length && <option value="">No categories yet — add one</option>}
                {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
              </select>
              <button type="button" className="btn" onClick={() => setAddingCat((v) => !v)}><Plus size={16} /> Add Category</button>
            </div>
            {addingCat && (
              <div className="mt-2 flex gap-2">
                <input className="input flex-1" placeholder="New category name (e.g. Beverages, Dairy, Snacks)" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
                <button type="button" className="btn border-ok text-ok" onClick={addCategory}>Save</button>
              </div>
            )}
            {categories.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {categories.map((c) => (
                  <span key={c.id} className="inline-flex items-center gap-1 rounded border border-line bg-field px-2 py-0.5 text-xs">
                    {c.name}
                    <button type="button" className="text-muted hover:text-crit" onClick={() => removeCategory(c)} title={`Remove ${c.name}`}><Trash2 size={11} /></button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <label><span className="label">Unit</span>
            <select className="input" name="unit" defaultValue={editing?.unit ?? "piece"} disabled={!!editing}>
              {["kg", "box", "piece", "litre"].map((u) => <option key={u}>{u}</option>)}
            </select></label>
          <label><span className="label">Min stock alert</span><input className="input num" name="min_stock_alert" type="number" min="0" step="0.01" required defaultValue={editing?.min_stock_alert ?? 0} /></label>
          <label><span className="label">Cost Price / CP (₹)</span><input className="input num" name="cost_price" type="number" min="0" step="0.01" defaultValue={editing?.cost_price ?? ""} placeholder="Purchase cost" /></label>
          <label><span className="label">MRP (₹)</span><input className="input num" name="mrp" type="number" min="0" step="0.01" defaultValue={editing?.mrp ?? ""} placeholder="Max retail price" /></label>
          <label><span className="label">Selling Price / SP (₹)</span><input className="input num" name="selling_price" type="number" min="0" step="0.01" defaultValue={editing?.selling_price ?? ""} placeholder="Defaults to MRP" /></label>
          <label><span className="label">GST %</span><input className="input num" name="gst_rate" type="number" min="0" max="100" step="0.01" defaultValue={editing?.gst_rate ?? 0} /></label>
          <div>
            <span className="label">HSN Code</span>
            <div className="flex gap-1">
              <input className="input num flex-1" value={hsnCode} onChange={(e) => setHsnCode(e.target.value)} maxLength={20} placeholder="e.g. 210690" />
              <button type="button" className="btn px-2.5" title="Generate HSN" onClick={() => setHsnCode(String(Math.floor(100000 + Math.random() * 899999)))}>
                <Sparkles size={15} />
              </button>
            </div>
          </div>

          <div className="flex items-end gap-2 sm:col-span-2">
            <button className="btn flex-1" disabled={busy}>{editing ? "Save changes" : "Add Product"}</button>
            {editing && <button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button>}
          </div>
        </form>

        {error && <p role="alert" className="mt-2 text-sm text-crit">{error}</p>}

        <ul className="mt-4">
          {materials.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 border-t border-line py-2 text-sm">
              <span className="num w-28 truncate">{m.sku_code}</span>
              <span className="min-w-[140px] flex-1 truncate">{m.name}</span>
              {m.barcode && <span className="num text-xs text-muted">#{m.barcode}</span>}
              {m.cost_price != null && <span className="num text-xs text-muted">CP ₹{qty(m.cost_price)}</span>}
              {m.mrp != null && <span className="num text-xs text-muted">MRP ₹{qty(m.mrp)}</span>}
              {m.selling_price != null && <span className="num text-xs text-ok">SP ₹{qty(m.selling_price)}</span>}
              <span className="num text-xs text-muted">min {m.min_stock_alert} {m.unit}</span>
              <button className="btn" onClick={() => setEditing(m)}>Edit</button>
            </li>
          ))}
        </ul>
      </div>

      {scanning && (
        <BarcodeScannerModal
          title="Scan Product Barcode"
          onDetected={(code) => { setBarcode(code); setScanning(false); }}
          onClose={() => setScanning(false)}
        />
      )}
    </div>
  );
}
