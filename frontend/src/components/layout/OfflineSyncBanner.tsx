"use client";
import { CloudOff, X } from "lucide-react";
import { useEffect, useState } from "react";
import { discard, flush, queued, QUEUE_EVENT, type Queued } from "@/lib/offlineQueue";
import { useSession } from "./AppShell";

export default function OfflineSyncBanner() {
  const { profile } = useSession();
  const [online, setOnline] = useState(true);
  const [items, setItems] = useState<Queued[]>([]);

  useEffect(() => {
    const refresh = () => { setOnline(navigator.onLine); setItems(queued(profile.id)); };
    const sync = () => { refresh(); if (navigator.onLine) flush(profile.id); };
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", refresh);
    window.addEventListener(QUEUE_EVENT, refresh);
    const t = setInterval(sync, 30000);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", refresh);
      window.removeEventListener(QUEUE_EVENT, refresh);
      clearInterval(t);
    };
  }, [profile.id]);

  if (online && !items.length) return null;
  return (
    <div role="status" className="border-b border-warn/40 bg-field px-4 py-2 text-sm text-warn">
      <p className="flex items-center gap-2"><CloudOff size={16} />
        {online ? "Syncing" : "Offline"}: {items.filter((i) => !i.error).length} entries waiting. Not yet in stock.
      </p>
      {items.filter((i) => i.error).map((i) => (
        <p key={i.txn.client_txn_id} className="mt-1 flex items-center justify-between gap-2 text-crit">
          <span className="num">Rejected {i.txn.txn_type} {i.txn.quantity}: {i.error}</span>
          <button className="btn" onClick={() => discard(i.txn.client_txn_id)} aria-label="Dismiss"><X size={14} /></button>
        </p>
      ))}
    </div>
  );
}
