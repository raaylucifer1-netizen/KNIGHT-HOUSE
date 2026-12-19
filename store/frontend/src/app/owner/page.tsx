"use client";
import { History, LayoutDashboard, Settings, Sliders, Store, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import BusinessConfigPanel from "@/components/owner/BusinessConfigPanel";
import MultiStorePanel from "@/components/owner/MultiStorePanel";
import StoreAuditLogsPanel from "@/components/owner/StoreAuditLogsPanel";
import StoreDashboardPanel from "@/components/owner/StoreDashboardPanel";
import StoreProfileSettingsPanel from "@/components/owner/StoreProfileSettingsPanel";
import StoreStaffRolesPanel from "@/components/owner/StoreStaffRolesPanel";
import { api } from "@/lib/api";
import type { BusinessCategory, StoreSummary } from "@/types/wms";

type Tab = "dashboard" | "stores" | "settings" | "config" | "staff" | "audit";

function StoreOwnerWorkspace() {
  const { profile } = useSession();
  const [tab, setTab] = useState<Tab>("dashboard");
  const [stores, setStores] = useState<StoreSummary[]>([]);
  const [categories, setCategories] = useState<BusinessCategory[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [auditVersion, setAuditVersion] = useState(0);
  const [error, setError] = useState("");

  const loadCategories = useCallback(() => {
    api.get<BusinessCategory[]>("/api/stores/business-categories")
      .then(setCategories)
      .catch((e) => setError(e.message));
  }, []);

  const loadStores = useCallback(() => {
    api.get<StoreSummary[]>("/api/stores")
      .then((list) => {
        setStores(list);
        setSelectedId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? ""));
        setError("");
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    loadCategories();
    loadStores();
  }, [loadCategories, loadStores]);

  const activeStore = stores.find((s) => s.id === selectedId) ?? stores[0] ?? null;
  const canManage = profile.role === "owner" || profile.role === "admin";

  function handleStoreUpdated(updated: StoreSummary) {
    setStores((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    setAuditVersion((v) => v + 1);
  }

  function handleStoreCreated(created: StoreSummary) {
    setStores((prev) => [...prev, created]);
    setSelectedId(created.id);
    setTab("dashboard");
    setAuditVersion((v) => v + 1);
  }

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={14} /> },
    { id: "stores", label: `Stores (${stores.length})`, icon: <Store size={14} /> },
    { id: "settings", label: "Profile & Settings", icon: <Settings size={14} /> },
    { id: "config", label: "Business Config", icon: <Sliders size={14} /> },
    { id: "staff", label: "Staff & Roles", icon: <Users size={14} /> },
    { id: "audit", label: "Audit Log", icon: <History size={14} /> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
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

        {stores.length > 0 && (
          <select
            className="input min-h-[36px] w-full py-1 text-xs sm:w-64"
            aria-label="Active store"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.store_code ? `${s.store_code} · ` : ""}{s.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {error && <p role="alert" className="panel border-crit/40 p-3 text-xs text-crit">{error}</p>}

      {!activeStore && !error && (
        <div className="panel space-y-3 p-6">
          <h2 className="text-base font-bold">No stores configured yet</h2>
          <p className="text-xs text-muted">Create your first store in the Stores tab to start configuring categories, settings, and staff.</p>
          <button type="button" className="btn border-ok text-ok" onClick={() => setTab("stores")}>
            <Store size={15} /> Go to Stores
          </button>
        </div>
      )}

      {tab === "dashboard" && activeStore && (
        <StoreDashboardPanel
          store={activeStore}
          onNavigate={(next) => setTab(next)}
          canManageStores={canManage}
          canManageStaff={canManage}
        />
      )}

      {tab === "stores" && (
        <MultiStorePanel
          stores={stores}
          categories={categories}
          selectedStoreId={selectedId}
          onSelect={(id) => { setSelectedId(id); setTab("dashboard"); }}
          onCreated={handleStoreCreated}
        />
      )}

      {tab === "settings" && activeStore && (
        <StoreProfileSettingsPanel
          store={activeStore}
          categories={categories}
          onSaved={handleStoreUpdated}
        />
      )}

      {tab === "config" && activeStore && (
        <BusinessConfigPanel
          store={activeStore}
          categories={categories}
          canManageCategories={canManage}
          onSaved={handleStoreUpdated}
          onCategoriesChanged={loadCategories}
        />
      )}

      {tab === "staff" && (
        <StoreStaffRolesPanel stores={stores} currentUserRole={profile.role} />
      )}

      {tab === "audit" && activeStore && (
        <StoreAuditLogsPanel storeId={activeStore.id} version={auditVersion} />
      )}
    </div>
  );
}

export default function StoreOwnerPage() {
  return (
    <AppShell title="Store Foundation">
      <StoreOwnerWorkspace />
    </AppShell>
  );
}
