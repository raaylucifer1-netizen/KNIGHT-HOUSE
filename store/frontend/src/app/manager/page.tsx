"use client";
import { History, LayoutDashboard, Settings, Sliders } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import AppShell from "@/components/layout/AppShell";
import BusinessConfigPanel from "@/components/owner/BusinessConfigPanel";
import StoreAuditLogsPanel from "@/components/owner/StoreAuditLogsPanel";
import StoreDashboardPanel from "@/components/owner/StoreDashboardPanel";
import StoreProfileSettingsPanel from "@/components/owner/StoreProfileSettingsPanel";
import { api } from "@/lib/api";
import type { BusinessCategory, StoreSummary } from "@/types/wms";

type Tab = "dashboard" | "settings" | "config" | "audit";

function StoreManagerWorkspace() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [store, setStore] = useState<StoreSummary | null>(null);
  const [categories, setCategories] = useState<BusinessCategory[]>([]);
  const [auditVersion, setAuditVersion] = useState(0);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    Promise.all([
      api.get<StoreSummary[]>("/api/stores"),
      api.get<BusinessCategory[]>("/api/stores/business-categories"),
    ]).then(([stores, cats]) => {
      setStore(stores[0] ?? null);
      setCategories(cats);
      setError("");
    }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => { load(); }, [load]);

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={14} /> },
    { id: "settings", label: "Profile & Settings", icon: <Settings size={14} /> },
    { id: "config", label: "Business Config", icon: <Sliders size={14} /> },
    { id: "audit", label: "Audit Log", icon: <History size={14} /> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`btn min-h-[36px] px-3 text-xs ${tab === t.id ? "border-ok text-ok" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="panel border-crit/40 p-3 text-xs text-crit">{error}</p>}
      {!store && !error && <p className="text-sm text-muted">Loading assigned store...</p>}

      {tab === "dashboard" && store && (
        <StoreDashboardPanel
          store={store}
          onNavigate={(next) => { if (next === "settings" || next === "config" || next === "audit") setTab(next); }}
        />
      )}

      {tab === "settings" && store && (
        <StoreProfileSettingsPanel
          store={store}
          categories={categories}
          onSaved={(updated) => { setStore(updated); setAuditVersion((v) => v + 1); }}
        />
      )}

      {tab === "config" && store && (
        <BusinessConfigPanel
          store={store}
          categories={categories}
          canManageCategories={false}
          onSaved={(updated) => { setStore(updated); setAuditVersion((v) => v + 1); }}
          onCategoriesChanged={load}
        />
      )}

      {tab === "audit" && store && (
        <StoreAuditLogsPanel storeId={store.id} version={auditVersion} />
      )}
    </div>
  );
}

export default function StoreManagerPage() {
  return (
    <AppShell title="Store Manager">
      <StoreManagerWorkspace />
    </AppShell>
  );
}
