"use client";
import {
  AlertTriangle, CheckCircle2, Clock, Package, Settings, ShoppingBag,
  Sliders, Store, Users,
} from "lucide-react";
import Link from "next/link";
import KpiCard from "@/components/ui/KpiCard";
import type { StoreSummary } from "@/types/wms";

export default function StoreDashboardPanel({
  store,
  onNavigate,
  canManageStores = false,
  canManageStaff = false,
}: {
  store: StoreSummary;
  onNavigate: (tab: "stores" | "settings" | "config" | "staff" | "audit") => void;
  canManageStores?: boolean;
  canManageStaff?: boolean;
}) {
  const statusTone =
    store.status === "ACTIVE" ? "border-ok/40 text-ok" :
    store.status === "INACTIVE" ? "border-crit/40 text-crit" :
    "border-warn/40 text-warn";

  const cfgTone =
    store.config_status === "READY" ? "text-ok" :
    store.config_status === "PARTIAL" ? "text-warn" :
    "text-crit";

  return (
    <div className="space-y-4">
      {/* Header identity card */}
      <section className="panel flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-field">
            {store.logo_url ? (
              <img src={store.logo_url} alt={store.name} className="h-full w-full object-contain" />
            ) : (
              <Store size={24} className="text-ok" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-lg font-bold">{store.name}</h2>
              {store.store_code && (
                <span className="num rounded border border-line bg-field px-2 py-0.5 text-[11px] text-muted">
                  {store.store_code}
                </span>
              )}
              <span className={`num rounded border px-2 py-0.5 text-[11px] font-semibold ${statusTone}`}>
                {store.status}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted">
              {store.business_category?.name ?? "Unassigned Category"} · {store.location}
              {store.gstin ? ` · GSTIN ${store.gstin}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link href="/pos" className="btn border-ok text-ok">
            <ShoppingBag size={15} /> Open POS
          </Link>
          <button type="button" className="btn" onClick={() => onNavigate("settings")}>
            <Settings size={15} /> Store Settings
          </button>
        </div>
      </section>

      {/* Real KPIs only — zero fake sales or profit numbers */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Total Products" value={store.total_products} />
        <KpiCard label="Stocked SKUs Here" value={store.stocked_products} />
        <KpiCard label="Low Stock Alerts" value={store.low_stock_count} tone={store.low_stock_count > 0 ? "text-warn" : "text-ok"} />
        <KpiCard label="Config Status" value={`${store.config_completion_pct}%`} tone={cfgTone} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Configuration completeness checklist */}
        <section className="panel space-y-3 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted">
              <Sliders size={15} className="text-ok" /> Store Configuration Status
            </h3>
            <span className={`num text-xs font-semibold ${cfgTone}`}>{store.config_status.replace("_", " ")}</span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded bg-field">
            <div
              className={`h-full transition-all ${store.config_status === "READY" ? "bg-ok" : store.config_status === "PARTIAL" ? "bg-warn" : "bg-crit"}`}
              style={{ width: `${store.config_completion_pct}%` }}
            />
          </div>

          {store.missing_config_items.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-ok">
              <CheckCircle2 size={16} /> Store profile, currency, invoice prefix, and business fields are configured.
            </p>
          ) : (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1.5 text-xs text-warn">
                <AlertTriangle size={14} /> Complete these items:
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {store.missing_config_items.map((item) => (
                  <li key={item} className="rounded border border-warn/40 bg-field px-2 py-0.5 text-xs text-warn">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1 text-xs text-muted">
            <span className="num rounded border border-line bg-field px-2 py-1">
              Currency: {store.settings?.currency_code ?? "INR"} ({store.settings?.currency_symbol ?? "₹"})
            </span>
            <span className="num rounded border border-line bg-field px-2 py-1">
              Invoice Prefix: {store.settings?.invoice_prefix ?? "KNT"}
            </span>
            <span className="num rounded border border-line bg-field px-2 py-1">
              Active Fields: {(store.settings?.business_fields ?? []).filter((f) => f.enabled).length}
            </span>
            <span className="num rounded border border-line bg-field px-2 py-1">
              Assigned Staff: {store.staff_count}
            </span>
          </div>
        </section>

        {/* Quick Navigation */}
        <section className="panel space-y-3 p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">Quick Navigation</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <Link href="/pos" className="flex items-center gap-2 rounded-lg border border-line bg-field p-3 text-sm font-medium hover:border-muted">
              <ShoppingBag size={16} className="text-ok" /> POS Billing Desk
            </Link>
            <Link href="/supervisor" className="flex items-center gap-2 rounded-lg border border-line bg-field p-3 text-sm font-medium hover:border-muted">
              <Package size={16} className="text-ok" /> Inventory Check
            </Link>
            <button type="button" onClick={() => onNavigate("settings")} className="flex items-center gap-2 rounded-lg border border-line bg-field p-3 text-left text-sm font-medium hover:border-muted">
              <Settings size={16} className="text-warn" /> Profile &amp; Settings
            </button>
            <button type="button" onClick={() => onNavigate("config")} className="flex items-center gap-2 rounded-lg border border-line bg-field p-3 text-left text-sm font-medium hover:border-muted">
              <Sliders size={16} className="text-warn" /> Business Fields
            </button>
            {canManageStores && (
              <button type="button" onClick={() => onNavigate("stores")} className="flex items-center gap-2 rounded-lg border border-line bg-field p-3 text-left text-sm font-medium hover:border-muted">
                <Store size={16} className="text-ok" /> Multi-Store Manager
              </button>
            )}
            {canManageStaff && (
              <button type="button" onClick={() => onNavigate("staff")} className="flex items-center gap-2 rounded-lg border border-line bg-field p-3 text-left text-sm font-medium hover:border-muted">
                <Users size={16} className="text-ok" /> Staff &amp; Roles
              </button>
            )}
            <Link href="/hrms" className="flex items-center gap-2 rounded-lg border border-line bg-field p-3 text-sm font-medium hover:border-muted">
              <Clock size={16} className="text-muted" /> HRMS &amp; Shifts
            </Link>
            <button type="button" onClick={() => onNavigate("audit")} className="flex items-center gap-2 rounded-lg border border-line bg-field p-3 text-left text-sm font-medium hover:border-muted">
              <AlertTriangle size={16} className="text-muted" /> Audit Logs
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
