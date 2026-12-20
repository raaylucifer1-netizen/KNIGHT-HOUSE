"use client";
import { AlertTriangle, BellRing, Send, Truck, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, qty } from "@/lib/api";

interface WarehouseAlert {
  warehouse_id: string;
  warehouse_name: string;
  source_warehouse_id: string | null;
  source_warehouse_name: string | null;
  material_id: string;
  sku_code: string;
  name: string;
  unit: string;
  current_qty: number;
  min_stock_alert: number;
  suggested_dispatch: number;
  source_qty: number;
  needs_supplier_reorder: boolean;
}

interface WarehouseReorder {
  warehouse_id: string;
  warehouse_name: string;
  material_id: string;
  sku_code: string;
  name: string;
  unit: string;
  available_qty: number;
  min_stock_alert: number;
}

interface ReplenishmentData {
  warehouse_alerts: WarehouseAlert[];
  warehouse_reorders: WarehouseReorder[];
}

export default function ReplenishmentPanel({ version, onDispatched, showTable = true }: { version: number; onDispatched: () => void; showTable?: boolean }) {
  const [data, setData] = useState<ReplenishmentData>({ warehouse_alerts: [], warehouse_reorders: [] });
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [popupDismissed, setPopupDismissed] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    api.get<ReplenishmentData>("/api/transfers/replenishment")
      .then((res) => {
        setData({ warehouse_alerts: res.warehouse_alerts ?? [], warehouse_reorders: res.warehouse_reorders ?? [] });
        setPopupDismissed(false);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => { load(); }, [load, version]);

  async function oneClickDispatch(a: WarehouseAlert) {
    if (!a.source_warehouse_id) { setError("No source warehouse available"); return; }
    const key = `${a.warehouse_id}:${a.material_id}`;
    const dispatchQty = Number(qtys[key] ?? a.suggested_dispatch);
    if (!dispatchQty || dispatchQty <= 0) return;
    setBusyKey(key);
    setError("");
    setNotice("");
    try {
      await api.post("/api/transfers/dispatch", {
        from_warehouse_id: a.source_warehouse_id,
        to_warehouse_id: a.warehouse_id,
        material_id: a.material_id,
        quantity: dispatchQty,
        remarks: "Auto-replenishment dispatch",
      });
      setNotice(`Dispatched ${qty(dispatchQty)} ${a.unit} of ${a.name} to ${a.warehouse_name}`);
      load();
      onDispatched();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusyKey(null);
  }

  const topAlert = data.warehouse_alerts[0];

  return (
    <div className="space-y-4">
      {!popupDismissed && topAlert && (
        <div role="status" className="fixed bottom-4 right-4 z-30 w-full max-w-sm rounded-lg border border-warn bg-panel p-4 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-warn">
              <BellRing size={16} /> Warehouse Low-Stock Alert ({data.warehouse_alerts.length})
            </div>
            <button type="button" className="text-muted hover:text-ink" onClick={() => setPopupDismissed(true)} aria-label="Dismiss"><X size={15} /></button>
          </div>
          <p className="mt-1.5 text-xs text-ink">
            <span className="font-semibold">{topAlert.warehouse_name}</span> has only{" "}
            <span className="num font-bold text-crit">{qty(topAlert.current_qty)} {topAlert.unit}</span> of{" "}
            <span className="font-semibold">{topAlert.name}</span> (Min {qty(topAlert.min_stock_alert)}).
          </p>
          <p className="mt-1 text-[11px] text-muted">
            Source hub stock: <span className="num font-semibold">{qty(topAlert.source_qty)} {topAlert.unit}</span>
          </p>
          {topAlert.source_qty > 0 && topAlert.source_warehouse_id && (
            <button
              type="button"
              className="btn mt-2.5 w-full border-ok text-ok"
              disabled={busyKey === `${topAlert.warehouse_id}:${topAlert.material_id}`}
              onClick={() => oneClickDispatch(topAlert)}
            >
              <Send size={14} /> Dispatch {qty(Math.min(topAlert.suggested_dispatch, topAlert.source_qty))} {topAlert.unit} Now
            </button>
          )}
        </div>
      )}

      {showTable && (
        <>
          {error && <p role="alert" className="text-sm text-crit">{error}</p>}
          {notice && <p role="status" className="text-sm text-ok">{notice}</p>}

          <section className="panel overflow-x-auto">
            <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted">
              <Truck size={15} className="text-warn" /> Hub-to-Warehouse Replenishment ({data.warehouse_alerts.length})
            </div>
            <table className="w-full">
              <thead>
                <tr>{["Destination Hub", "Product", "Current / Min", "Source Hub Qty", "Dispatch Qty", "Action"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {data.warehouse_alerts.map((a) => {
                  const key = `${a.warehouse_id}:${a.material_id}`;
                  const val = qtys[key] ?? String(a.suggested_dispatch);
                  const canSend = a.source_qty > 0 && !!a.source_warehouse_id;
                  return (
                    <tr key={key} className="hover:bg-field">
                      <td className="td font-medium">{a.warehouse_name}</td>
                      <td className="td"><span className="num text-xs text-muted">{a.sku_code}</span> {a.name}</td>
                      <td className="td num text-crit font-semibold">{qty(a.current_qty)} / {qty(a.min_stock_alert)} {a.unit}</td>
                      <td className="td num">
                        <span className={a.source_qty < a.suggested_dispatch ? "text-warn font-semibold" : "text-ok"}>
                          {qty(a.source_qty)} {a.unit}
                        </span>
                        {a.needs_supplier_reorder && (
                          <span className="ml-2 rounded border border-warn/40 px-1.5 py-0.5 text-[10px] text-warn">ORDER SUPPLIER</span>
                        )}
                      </td>
                      <td className="td">
                        <input
                          type="number" min="0.01" step="0.01"
                          className="input num min-h-[34px] w-24 py-1 text-xs"
                          value={val}
                          onChange={(e) => setQtys((p) => ({ ...p, [key]: e.target.value }))}
                        />
                      </td>
                      <td className="td">
                        <button
                          type="button"
                          className="btn min-h-[34px] border-ok px-3 text-xs text-ok"
                          disabled={!canSend || busyKey === key}
                          onClick={() => oneClickDispatch(a)}
                        >
                          <Send size={13} /> {busyKey === key ? "Sending..." : "Dispatch"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!data.warehouse_alerts.length && <p className="p-4 text-sm text-muted">All warehouse hubs are above minimum stock levels.</p>}
          </section>

          <section className="panel overflow-x-auto">
            <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted">
              <AlertTriangle size={15} className="text-crit" /> Warehouse Procurement / Reorder From Supplier ({data.warehouse_reorders.length})
            </div>
            <table className="w-full">
              <thead>
                <tr>{["Warehouse", "Product", "Available", "Min Alert", "Status"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {data.warehouse_reorders.map((w) => (
                  <tr key={`${w.warehouse_id}:${w.material_id}`} className="hover:bg-field">
                    <td className="td">{w.warehouse_name}</td>
                    <td className="td"><span className="num text-xs text-muted">{w.sku_code}</span> {w.name}</td>
                    <td className="td num font-bold text-crit">{qty(w.available_qty)} {w.unit}</td>
                    <td className="td num text-muted">{qty(w.min_stock_alert)} {w.unit}</td>
                    <td className="td"><span className="rounded border border-crit/40 px-2 py-0.5 text-[11px] font-semibold text-crit">BUY FROM SUPPLIER</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.warehouse_reorders.length && <p className="p-4 text-sm text-muted">Warehouse stock is healthy for all active SKUs.</p>}
          </section>
        </>
      )}
    </div>
  );
}
