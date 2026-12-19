"use client";
import AppShell from "@/components/layout/AppShell";

export default function StoreOwnerPage() {
  return (
    <AppShell title="Store Owner">
      <div className="panel space-y-2 p-6">
        <h2 className="text-lg font-bold text-ok">Store Owner Dashboard</h2>
        <p className="text-sm text-muted">Dedicated Store Owner workspace — separate from Warehouse. Store-level analytics, staff, and multi-store controls will live here.</p>
      </div>
    </AppShell>
  );
}
