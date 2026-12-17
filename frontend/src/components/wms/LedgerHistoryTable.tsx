"use client";
import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import StatusBadge from "@/components/ui/StatusBadge";
import { api, qty, query, stamp, today } from "@/lib/api";
import type { LedgerPage, Material } from "@/types/wms";

export default function LedgerHistoryTable({ materials, warehouseId, version = 0 }: {
  materials: Material[]; warehouseId?: string; version?: number;
}) {
  const [filters, setFilters] = useState({ material_id: "", txn_type: "", start_date: "", end_date: "" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<LedgerPage | null>(null);
  const [error, setError] = useState("");
  const params = { ...filters, warehouse_id: warehouseId };
  const url = `/api/stock/ledger${query({ ...params, page })}`;

  useEffect(() => setPage(1), [warehouseId]);
  useEffect(() => {
    let stale = false;
    api.get<LedgerPage>(url)
      .then((d) => { if (!stale) { setData(d); setError(""); } })
      .catch((e) => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [url, version]);

  const set = (key: keyof typeof filters, value: string) => { setFilters((f) => ({ ...f, [key]: value })); setPage(1); };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <section className="panel">
      <div className="grid gap-2 p-3 sm:grid-cols-5">
        <select className="input" value={filters.material_id} onChange={(e) => set("material_id", e.target.value)} aria-label="Material">
          <option value="">All materials</option>
          {materials.map((m) => <option key={m.id} value={m.id}>{m.sku_code} {m.name}</option>)}
        </select>
        <select className="input" value={filters.txn_type} onChange={(e) => set("txn_type", e.target.value)} aria-label="Type">
          <option value="">All types</option>
          {["IN", "OUT", "DAMAGE", "ADJUSTMENT"].map((t) => <option key={t}>{t}</option>)}
        </select>
        <input className="input num" type="date" value={filters.start_date} onChange={(e) => set("start_date", e.target.value)} aria-label="From date" />
        <input className="input num" type="date" value={filters.end_date} onChange={(e) => set("end_date", e.target.value)} aria-label="To date" />
        <button className="btn min-h-[44px]" onClick={() => api.download(`/api/reports/export-csv${query(params)}`, `stock-ledger-${today()}.csv`).catch((e) => setError(e.message))}>
          <Download size={16} /> Export CSV
        </button>
      </div>
      {error && <p role="alert" className="px-3 pb-2 text-sm text-crit">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead><tr>{["Time", "Type", "SKU", "Material", "Qty", "Warehouse", "Party", "Vehicle", "Challan", "Remarks", "Created by"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {data?.items.map((r) => (
              <tr key={r.id} className="hover:bg-field">
                <td className="td num whitespace-nowrap">{stamp(r.created_at)}</td>
                <td className="td"><StatusBadge status={r.txn_type} /></td>
                <td className="td num">{r.materials.sku_code}</td>
                <td className="td">{r.materials.name}</td>
                <td className="td num text-right">{r.txn_type === "ADJUSTMENT" && "= "}{qty(r.quantity)} {r.materials.unit}</td>
                <td className="td text-muted">{r.warehouses.name}</td>
                <td className="td">{r.party_name}</td>
                <td className="td num">{r.vehicle_no}</td>
                <td className="td num">{r.challan_no}</td>
                <td className="td text-muted">{r.remarks}</td>
                <td className="td">{r.profiles.full_name}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !data.items.length && <p className="p-3 text-sm text-muted">No entries match these filters.</p>}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-line p-3">
        <span className="num text-xs text-muted">{data?.total ?? 0} entries · page {page}/{pages}</span>
        <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</button>
        <button className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </section>
  );
}
