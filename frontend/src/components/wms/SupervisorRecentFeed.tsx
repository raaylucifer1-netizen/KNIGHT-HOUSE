"use client";
import { useCallback, useEffect, useState } from "react";
import StatusBadge from "@/components/ui/StatusBadge";
import { api, qty, query, stamp, today } from "@/lib/api";
import { SYNCED_EVENT } from "@/lib/offlineQueue";
import type { LedgerPage, LedgerRow } from "@/types/wms";

export default function SupervisorRecentFeed() {
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api.get<LedgerPage>(`/api/stock/ledger${query({ mine: true, start_date: today(), page_size: 10 })}`)
      .then((p) => { setRows(p.items); setError(""); })
      .catch((e) => setError(e.status ? e.message : "Offline. Feed will refresh on reconnect."));
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(SYNCED_EVENT, load);
    window.addEventListener("online", load);
    return () => { window.removeEventListener(SYNCED_EVENT, load); window.removeEventListener("online", load); };
  }, [load]);

  return (
    <section className="panel">
      <h2 className="label p-3">My entries today (last 10)</h2>
      {error && <p className="px-3 pb-3 text-sm text-warn">{error}</p>}
      {!rows.length && !error && <p className="px-3 pb-3 text-sm text-muted">No entries yet today.</p>}
      <ul>
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-3 border-t border-line p-3">
            <StatusBadge status={r.txn_type} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">{r.materials.name}</p>
              <p className="num text-xs text-muted">{r.materials.sku_code} · {stamp(r.created_at)}{r.challan_no && ` · ${r.challan_no}`}</p>
            </div>
            <span className="num font-semibold">{qty(r.quantity)} {r.materials.unit}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
