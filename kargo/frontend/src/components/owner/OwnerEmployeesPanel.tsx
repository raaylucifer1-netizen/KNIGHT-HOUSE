"use client";
import { Copy, Link2, Trash2, UserPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/layout/AppShell";
import { api, stamp } from "@/lib/api";
import type { Role, Warehouse } from "@/types/wms";
import DeleteStaffModal from "./DeleteStaffModal";

interface Employee {
  id: string;
  employee_code?: string | null;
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
  const { profile } = useSession();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [invRole, setInvRole] = useState<"gate" | "supervisor" | "manager">("gate");
  const [invWh, setInvWh] = useState(locations[0]?.id ?? "");
  const [inviteUrl, setInviteUrl] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [notice, setNotice] = useState("");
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

  async function generateInvite() {
    if (!invWh) { setError("Select a store/warehouse for the invite"); return; }
    setError("");
    try {
      const inv = await api.post<{ token: string }>("/api/auth/invites", { role: invRole, warehouse_id: invWh });
      const baseMap: Record<string, string> = {
        gate: "https://knight-house-gate.vercel.app",
        supervisor: "https://knight-house-supervisor.vercel.app",
        manager: "https://knight-house-manager.vercel.app",
      };
      const base = window.location.hostname === "localhost" ? window.location.origin : baseMap[invRole];
      setInviteUrl(`${base}/join?token=${inv.token}`);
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
          <option value="gate">Gate (Level 1)</option>
          <option value="supervisor">Supervisor (Level 2)</option>
          <option value="manager">Manager</option>
          <option value="owner">Owner</option>
        </select>
        <span className="num text-xs text-muted">{shown.length} employees</span>
        <button type="button" className="btn ml-auto border-ok text-ok" onClick={onAddClick}>
          <UserPlus size={15} /> Add Warehouse Staff
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded border border-line bg-field p-3 text-xs">
        <span className="font-semibold text-muted">Self-Signup Invite Link:</span>
        <select className="input min-h-[34px] max-w-[130px] py-1 text-xs" value={invRole} onChange={(e) => setInvRole(e.target.value as "gate" | "supervisor" | "manager")}>
          <option value="gate">Gate (Level 1)</option>
          <option value="supervisor">Supervisor (Level 2)</option>
          <option value="manager">Manager</option>
        </select>
        <select className="input min-h-[34px] max-w-[180px] py-1 text-xs" value={invWh} onChange={(e) => setInvWh(e.target.value)}>
          {locations.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <button type="button" className="btn min-h-[34px] px-3 text-xs" onClick={generateInvite}><Link2 size={13} /> Generate Link</button>
        {inviteUrl && (
          <div className="flex w-full items-center gap-2 pt-1">
            <input className="input num min-h-[32px] flex-1 py-1 text-xs" readOnly value={inviteUrl} />
            <button type="button" className="btn min-h-[32px] border-ok px-2.5 text-xs text-ok" onClick={() => navigator.clipboard.writeText(inviteUrl)}>
              <Copy size={13} /> Copy
            </button>
          </div>
        )}
      </div>

      {notice && (
        <p className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-xs text-ok">
          {notice}
        </p>
      )}
      {error && <p role="alert" className="text-xs text-crit">{error}</p>}

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>{["Emp ID", "Name", "Login Email", "Role", "Assigned Store / Warehouse", "Last Login", "Actions"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map((emp) => (
              <tr key={emp.id} className="hover:bg-field">
                <td className="td num text-xs text-ok">{emp.employee_code ?? "—"}</td>
                <td className="td font-medium">{emp.full_name}</td>
                <td className="td num text-xs text-muted">{emp.email ?? "—"}</td>
                <td className="td">
                  <select
                    className="input min-h-[34px] max-w-[140px] py-1 text-xs uppercase"
                    value={emp.role}
                    aria-label={`Role for ${emp.full_name}`}
                    onChange={(e) => updateMember(emp.id, { role: e.target.value as Role })}
                  >
                    <option value="gate">gate</option>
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
                <td className="td">
                  {emp.id === profile.id ? (
                    <span className="num text-[11px] text-muted">YOU</span>
                  ) : (
                    <button
                      type="button"
                      className="btn min-h-[32px] border-crit/50 px-2.5 text-xs text-crit hover:bg-crit/10"
                      onClick={() => { setError(""); setNotice(""); setDeleteTarget(emp); }}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="p-3 text-sm text-muted">No matching employees.</p>}
      </div>

      {deleteTarget && (
        <DeleteStaffModal
          employee={deleteTarget}
          ownerEmail={profile.email}
          onClose={() => setDeleteTarget(null)}
          onDeleted={(freedCode, fullName) => {
            setDeleteTarget(null);
            setNotice(
              `Removed ${fullName ?? "employee"} (${freedCode ?? "EMP"}). Existing Employee IDs remain unchanged, and ${freedCode ?? "this ID"} will be assigned to the next new employee.`,
            );
            load();
          }}
        />
      )}
    </section>
  );
}
