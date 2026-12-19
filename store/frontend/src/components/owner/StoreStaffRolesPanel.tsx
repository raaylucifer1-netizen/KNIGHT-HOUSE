"use client";
import { Shield, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Role, RoleMatrixResponse, StoreStaffMember, StoreSummary } from "@/types/wms";

const STORE_ROLES: { value: Role; label: string }[] = [
  { value: "owner", label: "Business Owner" },
  { value: "admin", label: "Admin" },
  { value: "manager", label: "Store Manager" },
  { value: "cashier", label: "Cashier" },
  { value: "inventory_staff", label: "Inventory Staff" },
];

export default function StoreStaffRolesPanel({
  stores,
  currentUserRole,
}: {
  stores: StoreSummary[];
  currentUserRole: Role;
}) {
  const [staff, setStaff] = useState<StoreStaffMember[]>([]);
  const [matrix, setMatrix] = useState<RoleMatrixResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("cashier");
  const [warehouseId, setWarehouseId] = useState(stores[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    Promise.all([
      api.get<StoreStaffMember[]>("/api/stores/staff"),
      api.get<RoleMatrixResponse>("/api/stores/permissions/matrix"),
    ]).then(([st, mx]) => {
      setStaff(st);
      setMatrix(mx);
      setError("");
    }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function addStaff(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.post("/api/stores/staff", {
        full_name: fullName.trim(),
        email: email.trim(),
        password,
        role,
        warehouse_id: role === "owner" || role === "admin" ? null : warehouseId,
      });
      setOpen(false);
      setFullName("");
      setEmail("");
      setPassword("");
      setNotice("Staff member created.");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function updateAssignment(member: StoreStaffMember, nextRole: Role, nextStoreId: string | null) {
    setError("");
    setNotice("");
    try {
      await api.patch(`/api/stores/staff/${member.id}`, {
        role: nextRole,
        warehouse_id: nextRole === "owner" || nextRole === "admin" ? null : nextStoreId,
      });
      setNotice(`Updated ${member.full_name}.`);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold">Store Staff ({staff.length})</h3>
          <p className="text-xs text-muted">Assign Business Owner, Admin, Store Manager, Cashier, and Inventory Staff permissions.</p>
        </div>
        <button type="button" className="btn border-ok text-ok" onClick={() => { setOpen(true); if (!warehouseId && stores.length) setWarehouseId(stores[0].id); }}>
          <UserPlus size={15} /> Add Staff Member
        </button>
      </div>

      {error && <p role="alert" className="text-xs text-crit">{error}</p>}
      {notice && <p role="status" className="text-xs text-ok">{notice}</p>}

      <section className="panel overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>{["Emp ID", "Name", "Email", "Role", "Assigned Store"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {staff.map((m) => (
              <tr key={m.id} className="hover:bg-field">
                <td className="td num text-xs text-muted">{m.employee_code ?? "—"}</td>
                <td className="td font-medium">{m.full_name}</td>
                <td className="td num text-xs text-muted">{m.email ?? "—"}</td>
                <td className="td">
                  <select
                    className="input min-h-[32px] py-1 text-xs"
                    value={m.role}
                    disabled={m.role === "owner" && currentUserRole !== "owner"}
                    onChange={(e) => {
                      const nr = e.target.value as Role;
                      updateAssignment(m, nr, m.warehouse_id ?? stores[0]?.id ?? null);
                    }}
                  >
                    {STORE_ROLES.filter((r) => r.value !== "owner" || currentUserRole === "owner" || m.role === "owner").map((r) => (
                      <option key={r.value} value={r.value}>{r.label}</option>
                    ))}
                    {!STORE_ROLES.some((r) => r.value === m.role) && <option value={m.role}>{m.role}</option>}
                  </select>
                </td>
                <td className="td">
                  {m.role === "owner" || m.role === "admin" ? (
                    <span className="num text-xs text-ok">ALL STORES</span>
                  ) : (
                    <select
                      className="input min-h-[32px] py-1 text-xs"
                      value={m.warehouse_id ?? ""}
                      onChange={(e) => updateAssignment(m, m.role, e.target.value)}
                    >
                      <option value="">Select store</option>
                      {stores.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.store_code ?? ""})</option>)}
                    </select>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {matrix && (
        <section className="panel space-y-3 p-4">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted">
            <Shield size={15} className="text-ok" /> Role Permission Matrix
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {matrix.roles.map((r) => (
              <div key={r.role} className="rounded border border-line bg-field p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-bold">{r.label}</p>
                  <span className="num text-[10px] text-muted">{r.scope}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {r.permissions.map((perm) => (
                    <span key={perm} className="num rounded border border-line bg-panel px-1.5 py-0.5 text-[10px] text-muted">
                      {perm}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {open && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-black/80 p-4">
          <form onSubmit={addStaff} className="panel w-full max-w-md space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-bold">Add Store Staff</h2>
              <button type="button" className="btn" onClick={() => setOpen(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <label><span className="label">Full Name *</span><input className="input" required value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
            <label><span className="label">Email *</span><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label><span className="label">Temporary Password (min 6) *</span><input className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <label><span className="label">Role *</span>
              <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {STORE_ROLES.filter((r) => r.value !== "owner" || currentUserRole === "owner").map((r) => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </label>
            {role !== "owner" && role !== "admin" && (
              <label><span className="label">Assigned Store *</span>
                <select className="input" required value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.store_code ?? ""})</option>)}
                </select>
              </label>
            )}
            <div className="flex gap-2 pt-1">
              <button type="button" className="btn flex-1" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn flex-1 border-ok text-ok" disabled={busy}>{busy ? "Creating..." : "Create Staff"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
