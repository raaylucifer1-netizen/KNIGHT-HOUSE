"use client";
import { History } from "lucide-react";
import { useEffect, useState } from "react";
import { api, stamp } from "@/lib/api";
import type { StoreAuditLog } from "@/types/wms";

export default function StoreAuditLogsPanel({ storeId, version }: { storeId: string; version: number }) {
  const [logs, setLogs] = useState<StoreAuditLog[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!storeId) return;
    api.get<StoreAuditLog[]>(`/api/stores/${storeId}/audit-logs?limit=100`)
      .then((res) => { setLogs(res); setError(""); })
      .catch((e) => setError(e.message));
  }, [storeId, version]);

  return (
    <section className="panel overflow-x-auto">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-xs font-bold uppercase tracking-wider text-muted">
        <History size={15} className="text-ok" /> Store Audit Logs ({logs.length})
      </div>
      {error && <p role="alert" className="p-3 text-xs text-crit">{error}</p>}
      <table className="w-full text-sm">
        <thead>
          <tr>{["Time", "Actor", "Action", "Entity", "Details"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
        </thead>
        <tbody>
          {logs.map((l) => (
            <tr key={l.id} className="hover:bg-field">
              <td className="td num whitespace-nowrap text-xs text-muted">{stamp(l.created_at)}</td>
              <td className="td text-xs">{l.actor_name ?? "System"}</td>
              <td className="td num text-xs font-semibold text-ok">{l.action}</td>
              <td className="td num text-xs text-muted">{l.entity_type}</td>
              <td className="td num max-w-[320px] truncate text-[11px] text-muted">{JSON.stringify(l.details)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!logs.length && !error && <p className="p-4 text-sm text-muted">No audit events recorded for this store yet.</p>}
    </section>
  );
}
