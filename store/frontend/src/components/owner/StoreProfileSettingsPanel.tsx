"use client";
import { Save, Trash2, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { BusinessCategory, StoreStatus, StoreSummary } from "@/types/wms";

const CURRENCIES = [
  { code: "INR", symbol: "₹", label: "INR (₹)" },
  { code: "USD", symbol: "$", label: "USD ($)" },
  { code: "EUR", symbol: "€", label: "EUR (€)" },
  { code: "GBP", symbol: "£", label: "GBP (£)" },
  { code: "AED", symbol: "د.إ", label: "AED" },
];

export default function StoreProfileSettingsPanel({
  store,
  categories,
  onSaved,
}: {
  store: StoreSummary;
  categories: BusinessCategory[];
  onSaved: (updated: StoreSummary) => void;
}) {
  const [name, setName] = useState(store.name);
  const [location, setLocation] = useState(store.location);
  const [phone, setPhone] = useState(store.phone ?? "");
  const [email, setEmail] = useState(store.email ?? "");
  const [gstin, setGstin] = useState(store.gstin ?? store.settings?.gst_number ?? "");
  const [categoryId, setCategoryId] = useState(store.business_category_id ?? "");
  const [status, setStatus] = useState<StoreStatus>(store.status ?? "ACTIVE");
  const [currencyCode, setCurrencyCode] = useState(store.settings?.currency_code ?? "INR");
  const [currencySymbol, setCurrencySymbol] = useState(store.settings?.currency_symbol ?? "₹");
  const [taxEnabled, setTaxEnabled] = useState(store.settings?.tax_enabled ?? true);
  const [taxInclusive, setTaxInclusive] = useState(store.settings?.tax_inclusive ?? true);
  const [defaultGstRate, setDefaultGstRate] = useState(String(store.settings?.default_gst_rate ?? 0));
  const [invoicePrefix, setInvoicePrefix] = useState(store.settings?.invoice_prefix ?? "KNT");
  const [invoiceFooter, setInvoiceFooter] = useState(store.settings?.invoice_footer ?? "Thank you for shopping with us!");
  const [showGstOnReceipt, setShowGstOnReceipt] = useState(store.settings?.show_gst_on_receipt ?? true);
  const [showLogoOnReceipt, setShowLogoOnReceipt] = useState(store.settings?.show_logo_on_receipt ?? true);
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(store.settings?.auto_print_receipt ?? false);
  const [preferences, setPreferences] = useState<Record<string, boolean | string | number>>(store.settings?.preferences ?? {});
  const [logoUrl, setLogoUrl] = useState<string | null>(store.logo_url ?? null);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setName(store.name);
    setLocation(store.location);
    setPhone(store.phone ?? "");
    setEmail(store.email ?? "");
    setGstin(store.gstin ?? store.settings?.gst_number ?? "");
    setCategoryId(store.business_category_id ?? "");
    setStatus(store.status ?? "ACTIVE");
    setCurrencyCode(store.settings?.currency_code ?? "INR");
    setCurrencySymbol(store.settings?.currency_symbol ?? "₹");
    setTaxEnabled(store.settings?.tax_enabled ?? true);
    setTaxInclusive(store.settings?.tax_inclusive ?? true);
    setDefaultGstRate(String(store.settings?.default_gst_rate ?? 0));
    setInvoicePrefix(store.settings?.invoice_prefix ?? "KNT");
    setInvoiceFooter(store.settings?.invoice_footer ?? "Thank you for shopping with us!");
    setShowGstOnReceipt(store.settings?.show_gst_on_receipt ?? true);
    setShowLogoOnReceipt(store.settings?.show_logo_on_receipt ?? true);
    setAutoPrintReceipt(store.settings?.auto_print_receipt ?? false);
    setPreferences(store.settings?.preferences ?? {});
    setLogoUrl(store.logo_url ?? null);
  }, [store]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await api.patch<StoreSummary>(`/api/stores/${store.id}`, {
        name: name.trim(),
        location: location.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        gstin: gstin.trim() || null,
        business_category_id: categoryId || null,
        status,
        currency_code: currencyCode,
        currency_symbol: currencySymbol,
        tax_enabled: taxEnabled,
        tax_inclusive: taxInclusive,
        default_gst_rate: Number(defaultGstRate) || 0,
        invoice_prefix: invoicePrefix.trim().toUpperCase(),
        invoice_footer: invoiceFooter.trim(),
        show_gst_on_receipt: showGstOnReceipt,
        show_logo_on_receipt: showLogoOnReceipt,
        auto_print_receipt: autoPrintReceipt,
        preferences,
      });
      setNotice("Store profile & settings saved.");
      onSaved(updated);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function uploadLogo(e: React.ChangeEvent<HTMLInputElement>) {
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
    const reader = new FileReader();
    reader.onload = async () => {
      setLogoBusy(true);
      setError("");
      try {
        const res = await api.post<{ logo_url: string | null }>(`/api/stores/${store.id}/logo`, {
          logo_data_url: String(reader.result),
        });
        setLogoUrl(res.logo_url);
        setNotice("Store logo updated.");
        onSaved({ ...store, logo_url: res.logo_url });
      } catch (err) {
        setError((err as Error).message);
      }
      setLogoBusy(false);
    };
    reader.readAsDataURL(file);
  }

  async function removeLogo() {
    setLogoBusy(true);
    setError("");
    try {
      await api.post(`/api/stores/${store.id}/logo`, { logo_data_url: null });
      setLogoUrl(null);
      setNotice("Store logo removed.");
      onSaved({ ...store, logo_url: null });
    } catch (err) {
      setError((err as Error).message);
    }
    setLogoBusy(false);
  }

  const prefEntries: { key: string; label: string }[] = [
    { key: "low_stock_alerts", label: "Enable low-stock alerts" },
    { key: "enable_customer_phone_lookup", label: "Enable customer phone lookup at POS" },
    { key: "barcode_auto_add", label: "Auto-add scanned barcode items to cart" },
    { key: "enable_expiry_alerts", label: "Track expiry date alerts" },
    { key: "allow_loose_quantity", label: "Allow loose/fractional quantities" },
    { key: "track_serial_numbers", label: "Track IMEI / serial numbers" },
  ];

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="panel space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div>
            <h3 className="font-bold">Store Profile &amp; Contact</h3>
            <p className="num text-xs text-muted">ID: {store.store_code ?? store.id}</p>
          </div>
          <div className="flex items-center gap-2">
            {logoUrl && (
              <img src={logoUrl} alt="Store logo" className="h-10 w-10 rounded border border-line bg-field object-contain" />
            )}
            <label className="btn cursor-pointer text-xs">
              <Upload size={14} /> {logoBusy ? "Uploading..." : "Upload Logo"}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={uploadLogo} disabled={logoBusy} />
            </label>
            {logoUrl && (
              <button type="button" className="btn border-crit/50 px-2 text-crit" onClick={removeLogo} disabled={logoBusy} aria-label="Remove logo">
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label><span className="label">Store Name *</span><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label><span className="label">Business Category</span>
            <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Select category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label><span className="label">Store Status</span>
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value as StoreStatus)}>
              <option value="ACTIVE">ACTIVE</option>
              <option value="SETUP">SETUP</option>
              <option value="INACTIVE">INACTIVE</option>
            </select>
          </label>
          <label className="sm:col-span-2 lg:col-span-3"><span className="label">Store Address *</span><input className="input" required value={location} onChange={(e) => setLocation(e.target.value)} /></label>
          <label><span className="label">Contact Phone</span><input className="input num" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" /></label>
          <label><span className="label">Contact Email</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="store@company.com" /></label>
          <label><span className="label">GSTIN (Optional)</span><input className="input num uppercase" maxLength={15} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="23ABCDE1234F1Z5" /></label>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="panel space-y-3 p-4">
          <h3 className="font-bold">Currency &amp; Tax / GST</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className="label">Currency</span>
              <select
                className="input"
                value={currencyCode}
                onChange={(e) => {
                  const found = CURRENCIES.find((c) => c.code === e.target.value);
                  setCurrencyCode(e.target.value);
                  if (found) setCurrencySymbol(found.symbol);
                }}
              >
                {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
              </select>
            </label>
            <label><span className="label">Default GST Rate (%)</span><input className="input num" type="number" min="0" max="100" step="0.01" value={defaultGstRate} onChange={(e) => setDefaultGstRate(e.target.value)} /></label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={taxEnabled} onChange={(e) => setTaxEnabled(e.target.checked)} />
            Enable Tax / GST calculation on bills
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={taxInclusive} onChange={(e) => setTaxInclusive(e.target.checked)} />
            Prices are Tax / GST inclusive
          </label>
        </div>

        <div className="panel space-y-3 p-4">
          <h3 className="font-bold">Invoice Settings</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className="label">Invoice Prefix</span><input className="input num uppercase" maxLength={10} required value={invoicePrefix} onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())} /></label>
            <label><span className="label">Receipt Footer</span><input className="input" value={invoiceFooter} onChange={(e) => setInvoiceFooter(e.target.value)} /></label>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showGstOnReceipt} onChange={(e) => setShowGstOnReceipt(e.target.checked)} /> Show GST breakdown on receipt</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showLogoOnReceipt} onChange={(e) => setShowLogoOnReceipt(e.target.checked)} /> Show store logo on receipt</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={autoPrintReceipt} onChange={(e) => setAutoPrintReceipt(e.target.checked)} /> Auto-open print dialog after sale</label>
        </div>
      </div>

      <div className="panel space-y-3 p-4">
        <h3 className="font-bold">Business Preferences</h3>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {prefEntries.map((p) => (
            <label key={p.key} className="flex items-center gap-2 rounded border border-line bg-field px-3 py-2 text-xs">
              <input
                type="checkbox"
                checked={Boolean(preferences[p.key])}
                onChange={(e) => setPreferences((prev) => ({ ...prev, [p.key]: e.target.checked }))}
              />
              {p.label}
            </label>
          ))}
        </div>
      </div>

      {error && <p role="alert" className="text-xs text-crit">{error}</p>}
      {notice && <p role="status" className="text-xs text-ok">{notice}</p>}

      <button className="btn border-ok text-ok" disabled={busy}>
        <Save size={15} /> {busy ? "Saving..." : "Save Store Profile & Settings"}
      </button>
    </form>
  );
}
