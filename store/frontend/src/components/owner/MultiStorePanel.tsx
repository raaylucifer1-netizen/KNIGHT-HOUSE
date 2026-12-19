"use client";
import { Plus, Store, X } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/api";
import type { BusinessCategory, StoreStatus, StoreSummary } from "@/types/wms";

export default function MultiStorePanel({
  stores,
  categories,
  selectedStoreId,
  onSelect,
  onCreated,
}: {
  stores: StoreSummary[];
  categories: BusinessCategory[];
  selectedStoreId: string;
  onSelect: (storeId: string) => void;
  onCreated: (created: StoreSummary) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [gstin, setGstin] = useState("");
  const [status, setStatus] = useState<StoreStatus>("ACTIVE");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function createStore(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const created = await api.post<StoreSummary>("/api/stores", {
        name: name.trim(),
        location: location.trim(),
        business_category_id: categoryId || categories[0]?.id,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        gstin: gstin.trim() || undefined,
        status,
      });
      setOpen(false);
      setName("");
      setLocation("");
      setPhone("");
      setEmail("");
      setGstin("");
      onCreated(created);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold">Stores &amp; Locations ({stores.length})</h3>
          <p className="text-xs text-muted">Each store has a unique Store ID, independent config, staff assignment, and inventory ownership.</p>
        </div>
        <button type="button" className="btn border-ok text-ok" onClick={() => { setOpen(true); setError(""); if (!categoryId && categories.length) setCategoryId(categories[0].id); }}>
          <Plus size={15} /> Add New Store
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {stores.map((s) => {
          const active = s.id === selectedStoreId;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelect(s.id)}
              className={`panel space-y-2 p-4 text-left transition-colors ${active ? "border-ok" : "hover:border-muted"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {s.logo_url ? (
                    <img src={s.logo_url} alt={s.name} className="h-8 w-8 rounded border border-line object-contain" />
                  ) : (
                    <Store size={18} className="shrink-0 text-ok" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-bold">{s.name}</p>
                    <p className="num text-[11px] text-muted">{s.store_code ?? "—"} · {s.location_type ?? "store"}</p>
                  </div>
                </div>
                <span className={`num shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                  s.status === "ACTIVE" ? "border-ok/40 text-ok" : s.status === "INACTIVE" ? "border-crit/40 text-crit" : "border-warn/40 text-warn"
                }`}>
                  {s.status}
                </span>
              </div>
              <p className="truncate text-xs text-muted">{s.location}</p>
              <div className="flex flex-wrap gap-2 text-[11px] text-muted">
                <span className="rounded border border-line bg-field px-1.5 py-0.5">{s.business_category?.name ?? "No category"}</span>
                <span className="num rounded border border-line bg-field px-1.5 py-0.5">{s.stocked_products} stocked</span>
                <span className="num rounded border border-line bg-field px-1.5 py-0.5">{s.config_completion_pct}% setup</span>
              </div>
            </button>
          );
        })}
      </div>

      {open && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-black/80 p-4">
          <form onSubmit={createStore} className="panel w-full max-w-lg space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-bold">Create New Store</h2>
              <button type="button" className="btn" onClick={() => setOpen(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2"><span className="label">Store Name *</span><input className="input" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Knight Retail - Indore West" /></label>
              <label className="sm:col-span-2"><span className="label">Store Address *</span><input className="input" required minLength={4} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Full address" /></label>
              <label><span className="label">Business Category *</span>
                <select className="input" required value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label><span className="label">Initial Status</span>
                <select className="input" value={status} onChange={(e) => setStatus(e.target.value as StoreStatus)}>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="SETUP">SETUP</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
              </label>
              <label><span className="label">Phone</span><input className="input num" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
              <label><span className="label">Email</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              <label className="sm:col-span-2"><span className="label">GSTIN (Optional)</span><input className="input num uppercase" maxLength={15} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="23ABCDE1234F1Z5" /></label>
            </div>
            {error && <p role="alert" className="text-xs text-crit">{error}</p>}
            <div className="flex gap-2 pt-1">
              <button type="button" className="btn flex-1" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn flex-1 border-ok text-ok" disabled={busy}>
                <Plus size={14} /> {busy ? "Creating..." : "Create Store"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
