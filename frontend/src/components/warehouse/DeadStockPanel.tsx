"use client";
import { AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";
import { api, qty, query, stamp } from "@/lib/api";
import type { DeadStockRow } from "@/types/wms";

export default function DeadStockPanel({ warehouseId, version }: { warehouseId?: string; version: number }) {
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<DeadStockRow[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let stale = false;
    api.get<DeadStockRow[]>(`/api/reports/dead-stock${query({ days, warehouse_id: warehouseId })}`)
      .then((d) => { if (!stale) { setRows(d); setError(""); } })
      .catch((e) => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [days, warehouseId, version]);

  return (
    <section className="panel">
      <div className="flex items-center gap-2 p-3">
        <AlertTriangle size={16} className="text-warn" />
        <h2 className="text-sm font-semibold">Dead stock: no OUT in {days} days</h2>
        <span className="num text-warn">{rows.length}</span>
        <select className="input ml-auto w-32" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Window">
          {[30, 60, 90, 180].map((d) => <option key={d} value={d}>{d} days</option>)}
        </select>
      </div>
      {error && <p role="alert" className="px-3 pb-2 text-sm text-crit">{error}</p>}
      <ul className="max-h-72 overflow-y-auto">
        {rows.map((r) => (
          <li key={`${r.warehouse_id}:${r.material_id}`} className="flex gap-3 border-t border-line px-3 py-2 text-sm">
            <span className="num w-32 truncate">{r.sku_code}</span>
            <span className="flex-1 truncate">{r.name} <span className="text-muted">· {r.warehouse_name}</span></span>
            <span className="num text-muted">{r.last_out_at ? `last OUT ${stamp(r.last_out_at)}` : "never dispatched"}</span>
            <span className="num w-28 text-right text-warn">{qty(r.available_qty)} {r.unit}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
