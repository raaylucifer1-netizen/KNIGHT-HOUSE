"use client";
import { useEffect, useState } from "react";
import KpiCard from "@/components/ui/KpiCard";
import { api, query, qty } from "@/lib/api";

interface Analytics {
  total_bills: number;
  total_revenue: number;
  total_discount: number;
  total_profit: number;
  by_store: { warehouse_id: string; name: string; bills: number; revenue: number; profit: number }[];
  top_products: { material_id: string; sku_code: string; name: string; qty: number; revenue: number; profit: number }[];
}

export default function OwnerAnalyticsPanel({ warehouseId, version }: { warehouseId?: string; version: number }) {
  const [data, setData] = useState<Analytics | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get<Analytics>(`/api/reports/analytics${query({ warehouse_id: warehouseId })}`)
      .then((res) => { setData(res); setError(""); })
      .catch((e) => setError(e.message));
  }, [warehouseId, version]);

  if (error) return <p role="alert" className="text-xs text-crit">{error}</p>;
  if (!data) return null;

  const margin = data.total_revenue > 0 ? (data.total_profit / data.total_revenue) * 100 : 0;

  return (
    <section className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <KpiCard label="Total Revenue" value={`₹${qty(data.total_revenue)}`} tone="text-ok" />
        <KpiCard label="Net Profit" value={`₹${qty(data.total_profit)}`} tone={data.total_profit >= 0 ? "text-ok" : "text-crit"} />
        <KpiCard label="Margin / Discount" value={`${margin.toFixed(1)}% · ₹${qty(data.total_discount)}`} />
        <KpiCard label="Total Bills" value={data.total_bills} />
      </div>

      {(data.by_store.length > 0 || data.top_products.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="panel overflow-x-auto">
            <div className="border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-muted">Store-wise Sales &amp; Profit</div>
            <table className="w-full">
              <thead><tr>{["Store", "Bills", "Revenue", "Profit"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>
                {data.by_store.map((s) => (
                  <tr key={s.warehouse_id} className="hover:bg-field">
                    <td className="td font-medium">{s.name}</td>
                    <td className="td num">{s.bills}</td>
                    <td className="td num">₹{qty(s.revenue)}</td>
                    <td className={`td num font-semibold ${s.profit >= 0 ? "text-ok" : "text-crit"}`}>₹{qty(s.profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="panel overflow-x-auto">
            <div className="border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-muted">Top Products</div>
            <table className="w-full">
              <thead><tr>{["Product", "Qty", "Revenue", "Profit"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>
                {data.top_products.map((p) => (
                  <tr key={p.material_id} className="hover:bg-field">
                    <td className="td"><span className="num text-xs text-muted">{p.sku_code}</span> {p.name}</td>
                    <td className="td num">{qty(p.qty)}</td>
                    <td className="td num">₹{qty(p.revenue)}</td>
                    <td className={`td num font-semibold ${p.profit >= 0 ? "text-ok" : "text-crit"}`}>₹{qty(p.profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
