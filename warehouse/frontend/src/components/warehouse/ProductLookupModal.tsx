"use client";
import { AlertTriangle, Minus, Package, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useSession } from "@/components/layout/AppShell";
import { api, qty } from "@/lib/api";
import type { BarcodeLookupResult, Material, TxnType } from "@/types/wms";

export default function ProductLookupModal({ code, materials, onClose, onAction }: {
  code: string;
  materials: Material[];
  onClose: () => void;
  onAction?: (type: TxnType, material: Material) => void;
}) {
  const [data, setData] = useState<BarcodeLookupResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    api
      .get<BarcodeLookupResult>(`/api/materials/barcode/${encodeURIComponent(code)}`)
      .then((res) => { if (!cancelled) setData(res); })
      .catch((err) => {
        if (cancelled) return;
        const local = materials.find((m) => m.barcode === code || m.sku_code === code);
        if (local) setData({ material: local, stock: [] });
        else setError((err as Error).message);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [code, materials]);

  const { profile } = useSession();
  const showPricing = profile.role !== "supervisor";
  const m = data?.material;
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/75 p-4">
      <div className="panel w-full max-w-md space-y-4 p-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-bold"><Package size={18} className="text-ok" /> Product Details</h2>
          <button type="button" className="btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        {loading && <p className="num text-sm text-muted">Looking up {code}...</p>}
        {error && <p role="alert" className="text-sm text-crit">{error}</p>}

        {m && (
          <>
            <div className="space-y-2 rounded border border-line bg-field p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-lg font-bold">{m.name}</p>
                  {m.brand && <p className="text-xs text-muted">{m.brand}</p>}
                </div>
                <span className="rounded border border-line px-2 py-0.5 text-xs">{m.category}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 text-xs">
                <div><span className="text-muted">SKU:</span> <span className="num font-semibold">{m.sku_code}</span></div>
                <div><span className="text-muted">Barcode:</span> <span className="num font-semibold">{m.barcode || "—"}</span></div>
                {showPricing && (
                  <>
                    <div><span className="text-muted">CP:</span> <span className="num font-semibold">{m.cost_price != null ? `₹${qty(m.cost_price)}` : "—"}</span></div>
                    <div><span className="text-muted">MRP:</span> <span className="num font-semibold">{m.mrp != null ? `₹${qty(m.mrp)}` : "—"}</span></div>
                    <div><span className="text-muted">SP:</span> <span className="num font-semibold text-ok">{m.selling_price != null ? `₹${qty(m.selling_price)}` : "—"}</span></div>
                  </>
                )}
                <div><span className="text-muted">Unit:</span> <span className="num">{m.unit}</span></div>
                <div><span className="text-muted">Min Alert:</span> <span className="num">{qty(m.min_stock_alert)} {m.unit}</span></div>
              </div>
            </div>

            <div>
              <p className="label mb-1">Live Stock</p>
              {data.stock.length ? (
                <ul className="space-y-1 text-sm">
                  {data.stock.map((s) => (
                    <li key={s.warehouse_id} className="flex justify-between rounded border border-line px-3 py-2">
                      <span>{s.warehouse_name}</span>
                      <span className="num font-bold">{qty(s.available_qty)} {m.unit}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted">No stock recorded yet (appears after first IN transaction).</p>
              )}
            </div>

            {onAction && (
              <div className="grid grid-cols-3 gap-2 pt-1">
                <button type="button" className="btn min-h-[48px] border-ok text-ok" onClick={() => onAction("IN", m)}>
                  <Plus size={16} /> IN
                </button>
                <button type="button" className="btn min-h-[48px] border-out text-out" onClick={() => onAction("OUT", m)}>
                  <Minus size={16} /> OUT
                </button>
                <button type="button" className="btn min-h-[48px] border-crit text-crit" onClick={() => onAction("DAMAGE", m)}>
                  <AlertTriangle size={16} /> Damage
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
