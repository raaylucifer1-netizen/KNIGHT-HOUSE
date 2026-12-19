"use client";
import { Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { BusinessCategory, DynamicFieldDef, DynamicFieldType, StoreSummary } from "@/types/wms";

export default function BusinessConfigPanel({
  store,
  categories,
  canManageCategories,
  onSaved,
  onCategoriesChanged,
}: {
  store: StoreSummary;
  categories: BusinessCategory[];
  canManageCategories: boolean;
  onSaved: (updated: StoreSummary) => void;
  onCategoriesChanged: () => void;
}) {
  const [categoryId, setCategoryId] = useState(store.business_category_id ?? "");
  const [fields, setFields] = useState<DynamicFieldDef[]>(store.settings?.business_fields ?? []);

  // New custom field state
  const [newLabel, setNewLabel] = useState("");
  const [newType, setNewType] = useState<DynamicFieldType>("text");
  const [newRequired, setNewRequired] = useState(false);
  const [newOptions, setNewOptions] = useState("");

  // Admin: add new business category
  const [catName, setCatName] = useState("");
  const [catDesc, setCatDesc] = useState("");

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setCategoryId(store.business_category_id ?? "");
    setFields(store.settings?.business_fields ?? []);
  }, [store]);

  function toKey(label: string) {
    return label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "custom_field";
  }

  function addCustomField() {
    if (!newLabel.trim()) return;
    const key = toKey(newLabel);
    if (fields.some((f) => f.key === key)) {
      setError(`Field '${key}' already exists`);
      return;
    }
    setError("");
    setFields((prev) => [
      ...prev,
      {
        key,
        label: newLabel.trim(),
        type: newType,
        required: newRequired,
        enabled: true,
        options: newType === "select" ? newOptions.split(",").map((s) => s.trim()).filter(Boolean) : [],
      },
    ]);
    setNewLabel("");
    setNewOptions("");
    setNewRequired(false);
  }

  async function saveConfig(applyTemplate = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await api.put<StoreSummary>(`/api/stores/${store.id}/config`, {
        business_category_id: categoryId || null,
        business_fields: fields,
        apply_category_template: applyTemplate,
      });
      setFields(updated.settings?.business_fields ?? []);
      setNotice(applyTemplate ? "Business template applied to store." : "Dynamic business configuration saved.");
      onSaved(updated);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function createCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const created = await api.post<BusinessCategory>("/api/stores/business-categories", {
        name: catName.trim(),
        description: catDesc.trim() || undefined,
        default_fields: fields,
      });
      setCatName("");
      setCatDesc("");
      setCategoryId(created.id);
      setNotice(`Business category '${created.name}' added.`);
      onCategoriesChanged();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <section className="panel space-y-3 p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="flex-1 min-w-[220px]">
            <span className="label">Active Business Template</span>
            <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Select business category</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button type="button" className="btn" disabled={busy || !categoryId} onClick={() => saveConfig(true)}>
            <RefreshCw size={14} /> Apply Category Preset
          </button>
        </div>
        <p className="text-xs text-muted">
          Configure product attributes per store (e.g., Weight/Expiry for Grocery, Size/Colour for Garments, IMEI/Warranty for Mobile, Batch/Expiry for Medical, Dimensions for Hardware) — no separate install needed.
        </p>
      </section>

      <section className="panel space-y-3 p-4">
        <h3 className="font-bold">Configurable Product Fields ({fields.length})</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>{["Field Label", "Key", "Type", "Options", "Enabled", "Required", ""].map((h, i) => <th key={i} className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {fields.map((f, idx) => (
                <tr key={f.key} className="hover:bg-field">
                  <td className="td">
                    <input
                      className="input min-h-[34px] py-1 text-xs"
                      value={f.label}
                      onChange={(e) => setFields((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                    />
                  </td>
                  <td className="td num text-xs text-muted">{f.key}</td>
                  <td className="td num text-xs">{f.type}</td>
                  <td className="td text-xs text-muted">
                    {f.type === "select" ? (
                      <input
                        className="input min-h-[34px] py-1 text-xs"
                        value={(f.options ?? []).join(", ")}
                        onChange={(e) => setFields((p) => p.map((x, i) => (i === idx ? { ...x, options: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } : x)))}
                      />
                    ) : "—"}
                  </td>
                  <td className="td text-center">
                    <input type="checkbox" checked={f.enabled} onChange={(e) => setFields((p) => p.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x)))} />
                  </td>
                  <td className="td text-center">
                    <input type="checkbox" checked={f.required} onChange={(e) => setFields((p) => p.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x)))} />
                  </td>
                  <td className="td">
                    <button type="button" className="text-muted hover:text-crit" onClick={() => setFields((p) => p.filter((_, i) => i !== idx))} aria-label="Remove field">
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Add custom field */}
        <div className="grid gap-2 border-t border-line pt-3 sm:grid-cols-5">
          <input className="input sm:col-span-2" placeholder="New field label (e.g. Rack No, Shade)" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
          <select className="input" value={newType} onChange={(e) => setNewType(e.target.value as DynamicFieldType)}>
            <option value="text">text</option>
            <option value="number">number</option>
            <option value="date">date</option>
            <option value="select">select</option>
            <option value="boolean">boolean</option>
          </select>
          <label className="flex items-center gap-2 px-2 text-xs">
            <input type="checkbox" checked={newRequired} onChange={(e) => setNewRequired(e.target.checked)} />
            Required
          </label>
          <button type="button" className="btn" onClick={addCustomField}>
            <Plus size={14} /> Add Field
          </button>
          {newType === "select" && (
            <input className="input sm:col-span-5" placeholder="Comma-separated options (e.g. S, M, L, XL)" value={newOptions} onChange={(e) => setNewOptions(e.target.value)} />
          )}
        </div>

        {error && <p role="alert" className="text-xs text-crit">{error}</p>}
        {notice && <p role="status" className="text-xs text-ok">{notice}</p>}

        <button type="button" className="btn border-ok text-ok" disabled={busy} onClick={() => saveConfig(false)}>
          <Save size={15} /> {busy ? "Saving..." : "Save Configuration"}
        </button>
      </section>

      {canManageCategories && (
        <form onSubmit={createCategory} className="panel grid gap-3 p-4 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <h3 className="font-bold">Add Custom Business Category</h3>
            <p className="text-xs text-muted">Creates a reusable business template seeded from the fields configured above.</p>
          </div>
          <input className="input" required minLength={2} placeholder="Category name (e.g. Bakery, Optical)" value={catName} onChange={(e) => setCatName(e.target.value)} />
          <input className="input" placeholder="Short description (optional)" value={catDesc} onChange={(e) => setCatDesc(e.target.value)} />
          <button className="btn border-ok text-ok" disabled={busy}>
            <Plus size={15} /> Add Category
          </button>
        </form>
      )}
    </div>
  );
}
