"use client";
import { Building2, X } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import type { Warehouse } from "@/types/wms";

export default function LocationsModal({ locations, onClose, onCreated }: {
  locations: Warehouse[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const warehouseList = locations.filter((w) => w.location_type !== "store");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/api/auth/locations", { name, location, location_type: "warehouse" });
      setName("");
      setLocation("");
      onCreated();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-black/70 p-4">
      <div className="panel max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">Warehouses</h2>
          <button className="btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
          <label><span className="label">Warehouse Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Bhopal Hub 2" /></label>
          <label><span className="label">City / Address</span><input className="input" value={location} onChange={(e) => setLocation(e.target.value)} required placeholder="e.g. MP Nagar, Bhopal" /></label>
          <div className="flex items-end">
            <button className="btn w-full" disabled={busy}>{busy ? "Adding..." : "Add Warehouse"}</button>
          </div>
        </form>
        {error && <p role="alert" className="text-sm text-crit">{error}</p>}

        <ul className="divide-y divide-line text-sm">
          {warehouseList.map((w) => (
            <li key={w.id} className="flex items-center gap-3 py-2">
              <Building2 size={16} className="text-warn" />
              <span className="font-semibold">{w.name}</span>
              <span className="text-muted">{w.location}</span>
              <span className="ml-auto rounded border border-line px-2 py-0.5 text-xs uppercase">warehouse</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
