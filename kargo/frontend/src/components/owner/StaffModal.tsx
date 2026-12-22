"use client";
import { UserPlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useSession } from "@/components/layout/AppShell";
import { api } from "@/lib/api";
import type { Role, Warehouse } from "@/types/wms";

interface StaffMember {
  id: string;
  full_name: string;
  role: Role;
  warehouse_id: string | null;
  warehouses?: { name: string } | null;
}

export default function StaffModal({ locations, onClose }: { locations: Warehouse[]; onClose: () => void }) {
  const { profile } = useSession();
  const canSupervisor = profile.features?.feat_supervisor_inspection !== false;
  const canManager = profile.features?.feat_manager_ops !== false;
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<Role>("gate");
  const [warehouseId, setWarehouseId] = useState(locations[0]?.id ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function load() {
    api.get<StaffMember[]>("/api/auth/staff").then(setStaff).catch((e) => setError(e.message));
  }

  useEffect(() => { load(); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/api/auth/staff", {
        email: email.trim(),
        password,
        full_name: fullName.trim(),
        role,
        warehouse_id: role === "owner" ? null : warehouseId,
      });
      setEmail("");
      setPassword("");
      setFullName("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-black/70 p-4">
      <div className="panel max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto p-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="flex items-center gap-2 font-bold"><UserPlus size={18} className="text-ok" /> Warehouse Staff</h2>
            <p className="num text-[11px] text-muted">
              Seats Used: {staff.length} / {profile.seat_limit ?? "∞"} ({(profile.subscription_tier ?? "tier_4").replace("_", " ").toUpperCase()})
            </p>
          </div>
          <button className="btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <label><span className="label">Full Name</span><input className="input" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Nitin" /></label>
          <label><span className="label">Email</span><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="staff@company.com" /></label>
          <label><span className="label">Password</span><input className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Min 6 chars" /></label>
          <label><span className="label">Role</span>
            <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="gate">Gate / Put-away (Level 1)</option>
              <option value="supervisor" disabled={!canSupervisor}>Supervisor (Level 2){!canSupervisor ? " 🔒 Tier 2+" : ""}</option>
              <option value="manager" disabled={!canManager}>Manager (Operations){!canManager ? " 🔒 Tier 3+" : ""}</option>
              <option value="owner">Owner (Admin)</option>
            </select>
          </label>
          {role !== "owner" && (
            <label className="sm:col-span-2"><span className="label">Assigned Warehouse</span>
              <select className="input" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required>
                {locations.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.location_type ?? "warehouse"})</option>)}
              </select>
            </label>
          )}
          <div className="sm:col-span-2">
            <button className="btn w-full border-ok text-ok" disabled={busy}>{busy ? "Creating..." : "Create Staff Account"}</button>
          </div>
        </form>

        {error && <p role="alert" className="text-sm text-crit">{error}</p>}

        <ul className="divide-y divide-line text-sm">
          {staff.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2">
              <span className="font-semibold">{s.full_name}</span>
              <span className="rounded border border-line bg-field px-2 py-0.5 text-xs uppercase">{s.role}</span>
              <span className="ml-auto text-xs text-muted">{s.warehouses?.name ?? "All Sites"}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
