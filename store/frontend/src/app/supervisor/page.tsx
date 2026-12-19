"use client";
import AppShell from "@/components/layout/AppShell";

export default function StoreSupervisorPage() {
  return (
    <AppShell title="Store Supervisor">
      <div className="panel space-y-2 p-6">
        <h2 className="text-lg font-bold text-ok">Store Supervisor Dashboard</h2>
        <p className="text-sm text-muted">Dedicated Store Supervisor workspace — floor &amp; shelf checks for the retail store will live here.</p>
      </div>
    </AppShell>
  );
}
