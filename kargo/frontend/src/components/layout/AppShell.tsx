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
    const savedTheme = localStorage.getItem("kargo-theme");
    if (savedTheme) document.documentElement.dataset.theme = savedTheme;

    const cached = localStorage.getItem(CACHE);
    if (cached) {
      try { setSession(JSON.parse(cached)); } catch {}
    }

    Promise.all([api.get<Profile>("/api/auth/me"), api.get<Warehouse[]>("/api/auth/warehouses")])
      .then(([profile, warehouses]) => {
        localStorage.setItem(CACHE, JSON.stringify({ profile, warehouses }));
        setSession({ profile, warehouses });
      })
      .catch((e) => {
        if (!cached) setError(e.message);
        else if (e.status === 401 || e.status === 403) setError(e.message);
      });
  }, []);

  if (error) return <p role="alert" className="p-6 text-crit">{error}</p>;
  if (!session) {
    return (
      <div className="min-h-screen bg-canvas">
        <header className="h-14 border-b border-line bg-panel/90 px-4" />
        <main className="mx-auto max-w-7xl space-y-4 p-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-panel" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="h-24 animate-pulse rounded-xl bg-panel" />
            <div className="h-24 animate-pulse rounded-xl bg-panel" />
            <div className="h-24 animate-pulse rounded-xl bg-panel" />
            <div className="h-24 animate-pulse rounded-xl bg-panel" />
          </div>
        </main>
      </div>
    );
  }
  return (
    <Ctx.Provider value={session}>
      <TopTelemetryBar title={title} />
      <OfflineSyncBanner />
      <main className="mx-auto max-w-7xl space-y-4 p-4">{children}</main>
    </Ctx.Provider>
  );
}
