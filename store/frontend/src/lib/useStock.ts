"use client";
import { useCallback, useEffect, useState } from "react";
import type { Material, StockRow } from "@/types/wms";
import { api, query } from "./api";
import { createClient } from "./supabase/client";

/** Materials + live stock. Refetches on every current_stock change. */
export function useStock(warehouseId?: string) {
  const [stock, setStock] = useState<StockRow[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [live, setLive] = useState(false);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let stale = false;
    Promise.all([
      api.get<StockRow[]>(`/api/stock/current${query({ warehouse_id: warehouseId })}`),
      api.get<Material[]>("/api/materials"),
    ])
      .then(([s, m]) => { if (!stale) { setStock(s); setMaterials(m); setError(""); } })
      .catch((e) => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [warehouseId, version]);

  useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout>;
    let channel: ReturnType<typeof supabase.channel> | undefined;
    let cancelled = false;
    // authenticate the socket first, otherwise RLS filters out every event
    supabase.auth.getSession().then(async ({ data }) => {
      await supabase.realtime.setAuth(data.session?.access_token);
      if (cancelled) return;
      channel = supabase
        .channel(`stock-${crypto.randomUUID()}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "current_stock",
          ...(warehouseId ? { filter: `warehouse_id=eq.${warehouseId}` } : {}) },
          () => { clearTimeout(timer); timer = setTimeout(reload, 250); })
        .subscribe((status) => {
          setLive(status === "SUBSCRIBED");
          if (status === "SUBSCRIBED") reload(); // catch up on anything missed
        });
    });
    return () => { cancelled = true; clearTimeout(timer); if (channel) supabase.removeChannel(channel); };
  }, [warehouseId, reload]);

  return { stock, materials, live, version, reload, error };
}
