"use client";
import { Shield, Store, Upload, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { BusinessCategory } from "@/types/wms";

export default function SignupPage() {
  const [categories, setCategories] = useState<BusinessCategory[]>([]);
  const [businessName, setBusinessName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [storeAddress, setStoreAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [done, setDone] = useState<{ message: string; storeCode?: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<BusinessCategory[]>("/api/stores/business-categories")
      .then((list) => {
        setCategories(list);
        if (list.length) setCategoryId(list[0].id);
      })
      .catch(() => {});
  }, []);

  const selectedCat = categories.find((c) => c.id === categoryId);

  function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Logo must be PNG, JPEG, or WEBP");
      return;
    }
    if (file.size > 512 * 1024) {
      setError("Logo must be 512 KB or smaller");
      return;
    }
    setError("");
    const reader = new FileReader();
    reader.onload = () => setLogoDataUrl(String(reader.result));
    reader.readAsDataURL(file);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!categoryId) {
      setError("Select a business category");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await api.post<{ message: string; store?: { store_code?: string } }>("/api/stores/register", {
        business_name: businessName.trim(),
        owner_name: ownerName.trim(),
        email: email.trim(),
        password,
        phone: phone.trim(),
        business_category_id: categoryId,
        store_address: storeAddress.trim(),
        gstin: gstin.trim() || undefined,
        logo_data_url: logoDataUrl || undefined,
      });
      setDone({ message: res.message, storeCode: res.store?.store_code });
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <form onSubmit={submit} className="panel w-full max-w-2xl space-y-4 p-6">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-wider">
            <Shield className="text-ok" size={20} /> KNIGHT STORE
          </h1>
          <p className="text-xs text-muted">
            Register your store &amp; business workspace (real email verification required).
          </p>
        </div>

        {done ? (
          <div className="space-y-3 rounded border border-ok/40 bg-field p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold text-ok">
              <Store size={16} /> Store Registered{done.storeCode ? ` · ${done.storeCode}` : ""}
            </p>
            <p className="text-xs text-muted">{done.message}</p>
            <Link href="/login" className="btn w-full border-ok text-ok">Go to Sign in</Link>
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">Business / Store Name *</span>
                <input className="input" required minLength={2} value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="e.g. Sharma Kirana Mart" />
              </label>
              <label className="block">
                <span className="label">Owner Full Name *</span>
                <input className="input" required minLength={2} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="e.g. Rajesh Sharma" />
              </label>
              <label className="block">
                <span className="label">Real Email *</span>
                <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@company.com" />
              </label>
              <label className="block">
                <span className="label">Phone Number *</span>
                <input className="input num" type="tel" required minLength={7} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" />
              </label>
              <label className="block">
                <span className="label">Password (min 6 chars) *</span>
                <input className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              <label className="block">
                <span className="label">Business Category *</span>
                <select className="input" required value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  {!categories.length && <option value="">Loading categories...</option>}
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            </div>

            {selectedCat && selectedCat.default_fields?.length > 0 && (
              <div className="rounded border border-line bg-field p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Included {selectedCat.name} Fields
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {selectedCat.default_fields.map((f) => (
                    <span key={f.key} className="num rounded border border-line bg-panel px-2 py-0.5 text-[11px]">
                      {f.label}{f.required ? " *" : ""}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <label className="block">
              <span className="label">Store Address *</span>
              <input className="input" required minLength={5} value={storeAddress} onChange={(e) => setStoreAddress(e.target.value)} placeholder="Shop No, Street, Area, City, State, PIN" />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">GSTIN (Optional)</span>
                <input className="input num uppercase" maxLength={15} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="23ABCDE1234F1Z5" />
              </label>

              <div>
                <span className="label">Store Logo (Optional, ≤512 KB)</span>
                <div className="flex items-center gap-2">
                  <label className="btn flex-1 cursor-pointer">
                    <Upload size={14} /> {logoDataUrl ? "Change Logo" : "Upload Logo"}
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleLogoChange} />
                  </label>
                  {logoDataUrl && (
                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded border border-line bg-field">
                      <img src={logoDataUrl} alt="Logo preview" className="h-full w-full object-contain" />
                      <button type="button" onClick={() => setLogoDataUrl(null)} className="absolute right-0 top-0 bg-black/70 p-0.5 text-ink" aria-label="Remove logo">
                        <X size={10} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {error && <p role="alert" className="text-xs text-crit">{error}</p>}
            <button className="btn min-h-[48px] w-full border-ok text-ok" disabled={busy}>
              <UserPlus size={18} /> {busy ? "Registering Store..." : "Register Store Account"}
            </button>
          </>
        )}

        <p className="text-center text-xs text-muted">
          Already have an account? <Link href="/login" className="text-ok hover:underline">Sign in</Link>
        </p>
      </form>
    </main>
  );
}
