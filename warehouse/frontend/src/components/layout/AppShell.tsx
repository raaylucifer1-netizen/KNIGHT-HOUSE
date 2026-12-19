"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Profile, Warehouse } from "@/types/wms";
import OfflineSyncBanner from "./OfflineSyncBanner";
import TopTelemetryBar from "./TopTelemetryBar";

interface Session { profile: Profile; warehouses: Warehouse[] }
const Ctx = createContext<Session | null>(null);
export const useSession = () => useContext(Ctx)!;
const CACHE = "wos.session.v1";

export default function AppShell({ title, children }: { title: string; children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.get<Profile>("/api/auth/me"), api.get<Warehouse[]>("/api/auth/warehouses")])
      .then(([profile, warehouses]) => {
        localStorage.setItem(CACHE, JSON.stringify({ profile, warehouses }));
        setSession({ profile, warehouses });
      })
      .catch((e) => {
        const cached = localStorage.getItem(CACHE);
        if (cached && !e.status) setSession(JSON.parse(cached)); // network down only
        else setError(e.message);
      });
  }, []);

  if (error) return <p role="alert" className="p-6 text-crit">{error}</p>;
  if (!session) return <p className="num p-6 text-muted">Connecting</p>;
  return (
    <Ctx.Provider value={session}>
      <TopTelemetryBar title={title} />
      <OfflineSyncBanner />
      <main className="mx-auto max-w-7xl space-y-4 p-4">{children}</main>
    </Ctx.Provider>
  );
}
