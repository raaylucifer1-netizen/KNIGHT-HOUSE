"use client";
import AppShell from "@/components/layout/AppShell";

export default function StoreManagerPage() {
  return (
    <AppShell title="Store Manager">
      <div className="panel space-y-2 p-6">
        <h2 className="text-lg font-bold text-ok">Store Manager Dashboard</h2>
        <p className="text-sm text-muted">Dedicated Store Manager workspace — store stock receiving, pricing, and store operations will live here.</p>
      </div>
    </AppShell>
  );
}
