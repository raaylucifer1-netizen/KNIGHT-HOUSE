"use client";
import { useState } from "react";
import StatusBadge from "@/components/ui/StatusBadge";
import { qty, stamp } from "@/lib/api";
import type { StockRow } from "@/types/wms";

export default function LiveInventoryTable({ rows, live }: { rows: StockRow[]; live: boolean }) {
  const [search, setSearch] = useState("");
  const shown = rows.filter((r) => `${r.sku_code} ${r.name} ${r.category}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <section className="panel">
      <div className="flex flex-wrap items-center gap-3 p-3">
        <input className="input max-w-xs" placeholder="Filter SKU, name, category" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className={`num ml-auto text-xs ${live ? "text-ok" : "text-warn"}`}>{live ? "● LIVE" : "○ RECONNECTING"}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr>{["SKU", "Material", "Category", "Warehouse", "CP / MRP / SP", "Available", "Min", "Status", "Updated"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={`${r.warehouse_id}:${r.material_id}`} className="hover:bg-field">
                <td className="td num">{r.sku_code}</td>
                <td className="td">{r.name}</td>
                <td className="td text-muted">{r.category}</td>
                <td className="td text-muted">{r.warehouse_name}</td>
                <td className="td num text-xs text-muted">
                  {r.cost_price != null ? `₹${qty(r.cost_price)}` : "—"} / {r.mrp != null ? `₹${qty(r.mrp)}` : "—"} / <span className="text-ok">{r.selling_price != null ? `₹${qty(r.selling_price)}` : "—"}</span>
                </td>
                <td className={`td num text-right font-semibold ${r.is_low_stock ? "text-warn" : ""}`}>{qty(r.available_qty)} {r.unit}</td>
                <td className="td num text-right text-muted">{qty(r.min_stock_alert)}</td>
                <td className="td"><StatusBadge status={r.is_low_stock ? "LOW" : "OK"} /></td>
                <td className="td num text-muted">{stamp(r.last_updated)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="p-3 text-sm text-muted">No stock rows. Stock appears after the first transaction.</p>}
      </div>
    </section>
  );
}
