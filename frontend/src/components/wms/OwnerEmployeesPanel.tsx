"use client";
import { UserPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, stamp } from "@/lib/api";
import type { Role, Warehouse } from "@/types/wms";

interface Employee {
  id: string;
  full_name: string;
  email: string | null;
  role: Role;
  warehouse_id: string | null;
  last_sign_in_at: string | null;
  warehouses?: { name: string } | null;
}

export default function OwnerEmployeesPanel({ locations, warehouseFilter, onAddClick }: {
  locations: Warehouse[];
  warehouseFilter?: string;
  onAddClick: () => void;
}) {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api.get<Employee[]>("/api/auth/staff").then(setEmployees).catch((e) => setError(e.message));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function updateMember(id: string, patch: { role?: Role; warehouse_id?: string | null }) {
    setError("");
    try {
      await api.patch(`/api/auth/staff/${id}`, patch);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const shown = employees.filter((e) => {
    if (warehouseFilter && e.warehouse_id !== warehouseFilter) return false;
    if (roleFilter && e.role !== roleFilter) return false;
    if (search && !`${e.full_name} ${e.email ?? ""}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <section className="panel space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input max-w-xs" placeholder="Search name or email..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input max-w-[160px]" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Filter by role">
          <option value="">All Roles</option>
          <option value="cashier">Cashier</option>
          <option value="supervisor">Supervisor</option>
          <option value="manager">Manager</option>
          <option value="owner">Owner</option>
        </select>
        <span className="num text-xs text-muted">{shown.length} employees</span>
        <button type="button" className="btn ml-auto border-ok text-ok" onClick={onAddClick}>
          <UserPlus size={15} /> Add Employee / Cashier
        </button>
      </div>

      {error && <p role="alert" className="text-xs text-crit">{error}</p>}

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>{["Name", "Login Email", "Role", "Assigned Store / Warehouse", "Last Login"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map((emp) => (
              <tr key={emp.id} className="hover:bg-field">
                <td className="td font-medium">{emp.full_name}</td>
                <td className="td num text-xs text-muted">{emp.email ?? "—"}</td>
                <td className="td">
                  <select
                    className="input min-h-[34px] max-w-[140px] py-1 text-xs uppercase"
                    value={emp.role}
                    aria-label={`Role for ${emp.full_name}`}
                    onChange={(e) => updateMember(emp.id, { role: e.target.value as Role })}
                  >
                    <option value="cashier">cashier</option>
                    <option value="supervisor">supervisor</option>
                    <option value="manager">manager</option>
                    <option value="owner">owner</option>
                  </select>
                </td>
                <td className="td">
                  {emp.role === "owner" ? (
                    <span className="num text-xs text-muted">ALL SITES</span>
                  ) : (
                    <select
                      className="input min-h-[34px] max-w-[190px] py-1 text-xs"
                      value={emp.warehouse_id ?? ""}
                      aria-label={`Location for ${emp.full_name}`}
                      onChange={(e) => updateMember(emp.id, { warehouse_id: e.target.value })}
                    >
                      {locations.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                  )}
                </td>
                <td className="td num text-xs text-muted">{emp.last_sign_in_at ? stamp(emp.last_sign_in_at) : "Never"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="p-3 text-sm text-muted">No matching employees.</p>}
      </div>
    </section>
  );
}
