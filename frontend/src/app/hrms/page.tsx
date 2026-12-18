"use client";
import { CalendarCheck, CheckCircle2, Clock, IndianRupee, LogIn, LogOut, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import KpiCard from "@/components/ui/KpiCard";
import { api, query, qty, stamp, today } from "@/lib/api";

type HrmsTab = "my" | "daily" | "shifts" | "salary";
type AttStatus = "PRESENT" | "HALF_DAY" | "ABSENT" | "LEAVE";

interface Shift { id: string; name: string; start_time: string; end_time: string; warehouse_id: string | null; warehouses?: { name: string } | null }
interface MyStatus {
  today: string;
  today_log: { work_date: string; check_in_at: string | null; check_out_at: string | null; status: string; shifts?: { name: string; start_time: string; end_time: string } | null } | null;
  config: { monthly_salary: number; working_days_per_month: number; shifts?: { name: string; start_time: string; end_time: string } | null } | null;
  recent_logs: { id: string; work_date: string; check_in_at: string | null; check_out_at: string | null; status: string }[];
  salary_slips: { id: string; month_key: string; present_days: number; base_salary: number; bonus: number; deductions: number; net_payable: number; status: string }[];
}
interface DailyRow {
  user_id: string; full_name: string; role: string; warehouse_id: string | null; warehouse_name: string;
  shift: { name: string; start_time: string; end_time: string } | null; shift_id: string | null;
  check_in_at: string | null; check_out_at: string | null; status: string;
}
interface SalaryRow {
  user_id: string; full_name: string; role: string; warehouse_name: string;
  shift: { name: string; start_time: string; end_time: string } | null; shift_id: string | null;
  monthly_salary: number; working_days_per_month: number;
  present_days: number; half_days: number; absent_days: number; leave_days: number;
  effective_days: number; calculated_earned: number;
  payment: { net_payable: number; bonus: number; deductions: number; status: string; paid_at: string | null } | null;
}

const STATUS_CLS: Record<string, string> = {
  PRESENT: "text-ok border-ok/40",
  HALF_DAY: "text-warn border-warn/40",
  ABSENT: "text-crit border-crit/40",
  LEAVE: "text-muted border-line",
  NOT_MARKED: "text-muted border-line",
};

function HrmsDesk() {
  const { profile, warehouses } = useSession();
  const isManager = profile.role === "manager" || profile.role === "owner";
  const isOwner = profile.role === "owner";

  const [tab, setTab] = useState<HrmsTab>("my");
  const [my, setMy] = useState<MyStatus | null>(null);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [dailyDate, setDailyDate] = useState(() => today());
  const [roleFilter, setRoleFilter] = useState("");
  const [whFilter, setWhFilter] = useState("");
  const [daily, setDaily] = useState<DailyRow[]>([]);
  const [monthKey, setMonthKey] = useState(() => today().slice(0, 7));
  const [salaryRows, setSalaryRows] = useState<SalaryRow[]>([]);
  const [editingCfg, setEditingCfg] = useState<SalaryRow | null>(null);
  const [cfgSalary, setCfgSalary] = useState("");
  const [cfgDays, setCfgDays] = useState("26");
  const [cfgShift, setCfgShift] = useState("");
  const [shiftName, setShiftName] = useState("");
  const [shiftStart, setShiftStart] = useState("09:00");
  const [shiftEnd, setShiftEnd] = useState("18:00");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const loadMy = useCallback(() => {
    api.get<MyStatus>("/api/hrms/my-status").then(setMy).catch((e) => setError(e.message));
  }, []);

  const loadShifts = useCallback(() => {
    api.get<Shift[]>("/api/hrms/shifts").then(setShifts).catch(() => {});
  }, []);

  const loadDaily = useCallback(() => {
    if (!isManager) return;
    api.get<{ items: DailyRow[] }>(`/api/hrms/attendance${query({ work_date: dailyDate, warehouse_id: whFilter || undefined })}`)
      .then((r) => setDaily(r.items))
      .catch((e) => setError(e.message));
  }, [isManager, dailyDate, whFilter]);

  const loadSalary = useCallback(() => {
    if (!isOwner) return;
    api.get<{ items: SalaryRow[] }>(`/api/hrms/salary${query({ month: monthKey, warehouse_id: whFilter || undefined })}`)
      .then((r) => setSalaryRows(r.items))
      .catch((e) => setError(e.message));
  }, [isOwner, monthKey, whFilter]);

  useEffect(() => { loadMy(); loadShifts(); }, [loadMy, loadShifts]);
  useEffect(() => { if (tab === "daily") loadDaily(); }, [tab, loadDaily]);
  useEffect(() => { if (tab === "salary") loadSalary(); }, [tab, loadSalary]);

  async function doCheckIn() {
    setError(""); setNotice("");
    try { await api.post("/api/hrms/check-in", {}); setNotice("Checked in for today"); loadMy(); }
    catch (e) { setError((e as Error).message); }
  }

  async function doCheckOut() {
    setError(""); setNotice("");
    try { await api.post("/api/hrms/check-out", {}); setNotice("Checked out for today"); loadMy(); }
    catch (e) { setError((e as Error).message); }
  }

  async function markEmployee(row: DailyRow, status: AttStatus) {
    setError("");
    try {
      await api.post("/api/hrms/attendance/mark", {
        user_id: row.user_id, work_date: dailyDate, status, shift_id: row.shift_id ?? undefined,
      });
      loadDaily();
    } catch (e) { setError((e as Error).message); }
  }

  async function addShift(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api.post("/api/hrms/shifts", { name: shiftName, start_time: shiftStart, end_time: shiftEnd });
      setShiftName("");
      loadShifts();
    } catch (err) { setError((err as Error).message); }
  }

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCfg) return;
    setError("");
    try {
      await api.put(`/api/hrms/salary/config/${editingCfg.user_id}`, {
        shift_id: cfgShift || null,
        monthly_salary: Number(cfgSalary) || 0,
        working_days_per_month: Number(cfgDays) || 26,
      });
      setEditingCfg(null);
      loadSalary();
    } catch (err) { setError((err as Error).message); }
  }

  async function payEmployee(row: SalaryRow) {
    setError(""); setNotice("");
    try {
      await api.post("/api/hrms/salary/pay", { user_id: row.user_id, month_key: monthKey, bonus: 0, deductions: 0 });
      setNotice(`Marked ${row.full_name} PAID for ${monthKey}`);
      loadSalary();
    } catch (err) { setError((err as Error).message); }
  }

  const shownDaily = daily.filter((d) => !roleFilter || d.role === roleFilter);
  const shownSalary = salaryRows.filter((s) => !roleFilter || s.role === roleFilter);
  const totalPayroll = shownSalary.reduce((s, r) => s + (r.payment ? r.payment.net_payable : r.calculated_earned), 0);
  const totalPaid = shownSalary.filter((r) => r.payment?.status === "PAID").reduce((s, r) => s + (r.payment?.net_payable ?? 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button className={`btn ${tab === "my" ? "border-ink" : "text-muted"}`} onClick={() => setTab("my")}><CalendarCheck size={15} /> My Attendance &amp; Shift</button>
        {isManager && <button className={`btn ${tab === "daily" ? "border-ink" : "text-muted"}`} onClick={() => setTab("daily")}>Daily Attendance Sheet</button>}
        {isManager && <button className={`btn ${tab === "shifts" ? "border-ink" : "text-muted"}`} onClick={() => setTab("shifts")}><Clock size={15} /> Shifts</button>}
        {isOwner && <button className={`btn ${tab === "salary" ? "border-ink" : "text-muted"}`} onClick={() => setTab("salary")}><IndianRupee size={15} /> Salary &amp; Payroll</button>}
      </div>

      {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      {notice && <p role="status" className="text-sm text-ok">{notice}</p>}

      {tab === "my" && my && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <KpiCard
              label="Assigned Shift"
              value={my.config?.shifts ? `${my.config.shifts.name}` : "Not Assigned"}
              tone="text-ink"
            />
            <KpiCard
              label="Shift Timing"
              value={my.config?.shifts ? `${my.config.shifts.start_time.slice(0, 5)} – ${my.config.shifts.end_time.slice(0, 5)}` : "—"}
            />
            <KpiCard
              label="Today Status"
              value={my.today_log?.status ?? "NOT CHECKED IN"}
              tone={my.today_log?.status === "PRESENT" ? "text-ok" : "text-warn"}
            />
          </div>

          <div className="panel flex flex-wrap items-center gap-3 p-4">
            <button type="button" className="btn min-h-[48px] border-ok text-ok" disabled={!!my.today_log?.check_in_at} onClick={doCheckIn}>
              <LogIn size={16} /> {my.today_log?.check_in_at ? `In: ${stamp(my.today_log.check_in_at)}` : "Check In Now"}
            </button>
            <button type="button" className="btn min-h-[48px] border-out text-out" disabled={!my.today_log?.check_in_at || !!my.today_log?.check_out_at} onClick={doCheckOut}>
              <LogOut size={16} /> {my.today_log?.check_out_at ? `Out: ${stamp(my.today_log.check_out_at)}` : "Check Out"}
            </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="panel overflow-x-auto">
              <div className="border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-muted">Last 14 Days Attendance</div>
              <table className="w-full">
                <thead><tr>{["Date", "Check In", "Check Out", "Status"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>
                  {my.recent_logs.map((l) => (
                    <tr key={l.id} className="hover:bg-field">
                      <td className="td num">{l.work_date}</td>
                      <td className="td num text-xs text-muted">{l.check_in_at ? stamp(l.check_in_at) : "—"}</td>
                      <td className="td num text-xs text-muted">{l.check_out_at ? stamp(l.check_out_at) : "—"}</td>
                      <td className="td"><span className={`num rounded border px-1.5 py-0.5 text-[11px] ${STATUS_CLS[l.status] ?? ""}`}>{l.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!my.recent_logs.length && <p className="p-4 text-sm text-muted">No attendance logs yet.</p>}
            </section>

            <section className="panel overflow-x-auto">
              <div className="border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-muted">My Salary Slips</div>
              <table className="w-full">
                <thead><tr>{["Month", "Present Days", "Net Paid", "Status"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>
                  {my.salary_slips.map((s) => (
                    <tr key={s.id} className="hover:bg-field">
                      <td className="td num font-semibold">{s.month_key}</td>
                      <td className="td num">{s.present_days}</td>
                      <td className="td num font-bold text-ok">₹{qty(s.net_payable)}</td>
                      <td className="td"><span className="num rounded border border-ok/40 px-1.5 py-0.5 text-[11px] text-ok">{s.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!my.salary_slips.length && <p className="p-4 text-sm text-muted">No salary slips generated yet.</p>}
            </section>
          </div>
        </div>
      )}

      {tab === "daily" && isManager && (
        <section className="panel space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            <input type="date" className="input num max-w-[170px]" value={dailyDate} onChange={(e) => setDailyDate(e.target.value)} />
            <select className="input max-w-[150px]" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="">All Roles</option>
              <option value="cashier">Cashier</option>
              <option value="supervisor">Supervisor</option>
              <option value="manager">Manager</option>
              <option value="owner">Owner</option>
            </select>
            {isOwner && (
              <select className="input max-w-[200px]" value={whFilter} onChange={(e) => setWhFilter(e.target.value)}>
                <option value="">All Stores &amp; Warehouses</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr>{["Employee", "Role", "Site", "Shift", "In / Out", "Status", "Mark"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>
                {shownDaily.map((r) => (
                  <tr key={r.user_id} className="hover:bg-field">
                    <td className="td font-medium">{r.full_name}</td>
                    <td className="td text-xs uppercase text-muted">{r.role}</td>
                    <td className="td text-xs text-muted">{r.warehouse_name}</td>
                    <td className="td num text-xs">{r.shift ? `${r.shift.name} (${r.shift.start_time.slice(0, 5)}–${r.shift.end_time.slice(0, 5)})` : "—"}</td>
                    <td className="td num text-xs text-muted">{r.check_in_at ? stamp(r.check_in_at) : "—"} / {r.check_out_at ? stamp(r.check_out_at) : "—"}</td>
                    <td className="td"><span className={`num rounded border px-1.5 py-0.5 text-[11px] ${STATUS_CLS[r.status] ?? ""}`}>{r.status}</span></td>
                    <td className="td">
                      <div className="flex gap-1">
                        {([["PRESENT", "P"], ["HALF_DAY", "H"], ["ABSENT", "A"], ["LEAVE", "L"]] as const).map(([st, lbl]) => (
                          <button key={st} type="button" className="btn min-h-[28px] px-2 text-xs" onClick={() => markEmployee(r, st)}>{lbl}</button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "shifts" && isManager && (
        <div className="space-y-4">
          <form onSubmit={addShift} className="panel grid gap-3 p-4 sm:grid-cols-4">
            <label><span className="label">Shift Name</span><input className="input" required value={shiftName} onChange={(e) => setShiftName(e.target.value)} placeholder="e.g. Night Shift" /></label>
            <label><span className="label">Start Time</span><input className="input num" type="time" required value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} /></label>
            <label><span className="label">End Time</span><input className="input num" type="time" required value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} /></label>
            <div className="flex items-end"><button className="btn w-full border-ok text-ok"><Plus size={15} /> Add Shift</button></div>
          </form>
          <section className="panel overflow-x-auto">
            <table className="w-full">
              <thead><tr>{["Shift Name", "Start", "End", "Scope"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>
                {shifts.map((s) => (
                  <tr key={s.id} className="hover:bg-field">
                    <td className="td font-medium">{s.name}</td>
                    <td className="td num">{s.start_time.slice(0, 5)}</td>
                    <td className="td num">{s.end_time.slice(0, 5)}</td>
                    <td className="td text-xs text-muted">{s.warehouses?.name ?? "All Locations"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {tab === "salary" && isOwner && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <KpiCard label="Total Monthly Payroll" value={`₹${qty(totalPayroll)}`} />
            <KpiCard label="Paid This Month" value={`₹${qty(totalPaid)}`} tone="text-ok" />
            <KpiCard label="Pending Payout" value={`₹${qty(Math.max(0, totalPayroll - totalPaid))}`} tone="text-warn" />
          </div>

          <section className="panel space-y-3 p-4">
            <div className="flex flex-wrap gap-2">
              <input type="month" className="input num max-w-[170px]" value={monthKey} onChange={(e) => setMonthKey(e.target.value)} />
              <select className="input max-w-[150px]" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                <option value="">All Roles</option>
                <option value="cashier">Cashier</option>
                <option value="supervisor">Supervisor</option>
                <option value="manager">Manager</option>
              </select>
              <select className="input max-w-[200px]" value={whFilter} onChange={(e) => setWhFilter(e.target.value)}>
                <option value="">All Stores &amp; Warehouses</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>

            {editingCfg && (
              <form onSubmit={saveConfig} className="grid gap-3 rounded border border-line bg-field p-3 sm:grid-cols-4">
                <div className="sm:col-span-4 text-xs font-bold">Configure Shift &amp; Salary: {editingCfg.full_name}</div>
                <label><span className="label">Shift</span>
                  <select className="input" value={cfgShift} onChange={(e) => setCfgShift(e.target.value)}>
                    <option value="">No Shift</option>
                    {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)})</option>)}
                  </select>
                </label>
                <label><span className="label">Monthly Salary (₹)</span><input className="input num" type="number" min="0" required value={cfgSalary} onChange={(e) => setCfgSalary(e.target.value)} /></label>
                <label><span className="label">Working Days</span><input className="input num" type="number" min="1" max="31" required value={cfgDays} onChange={(e) => setCfgDays(e.target.value)} /></label>
                <div className="flex items-end gap-2">
                  <button className="btn flex-1 border-ok text-ok">Save</button>
                  <button type="button" className="btn" onClick={() => setEditingCfg(null)}>Cancel</button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full">
                <thead><tr>{["Employee", "Role / Site", "Shift", "Base Salary", "P / H / A", "Earned", "Status", "Action"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>
                  {shownSalary.map((r) => (
                    <tr key={r.user_id} className="hover:bg-field">
                      <td className="td font-medium">{r.full_name}</td>
                      <td className="td text-xs text-muted"><span className="uppercase">{r.role}</span> · {r.warehouse_name}</td>
                      <td className="td text-xs">{r.shift ? r.shift.name : "—"}</td>
                      <td className="td num">₹{qty(r.monthly_salary)} <span className="text-xs text-muted">/ {r.working_days_per_month}d</span></td>
                      <td className="td num text-xs">{r.present_days}P / {r.half_days}H / {r.absent_days}A</td>
                      <td className="td num font-bold text-ok">₹{qty(r.payment ? r.payment.net_payable : r.calculated_earned)}</td>
                      <td className="td">
                        <span className={`num rounded border px-1.5 py-0.5 text-[11px] ${r.payment?.status === "PAID" ? "border-ok/40 text-ok" : "border-warn/40 text-warn"}`}>
                          {r.payment?.status ?? "PENDING"}
                        </span>
                      </td>
                      <td className="td">
                        <div className="flex gap-1.5">
                          <button type="button" className="btn min-h-[30px] px-2.5 text-xs" onClick={() => {
                            setEditingCfg(r); setCfgSalary(String(r.monthly_salary)); setCfgDays(String(r.working_days_per_month)); setCfgShift(r.shift_id ?? "");
                          }}>Edit</button>
                          {r.payment?.status !== "PAID" && (
                            <button type="button" className="btn min-h-[30px] border-ok px-2.5 text-xs text-ok" onClick={() => payEmployee(r)}>
                              <CheckCircle2 size={13} /> Mark Paid
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default function HrmsPage() {
  return <AppShell title="HRMS"><HrmsDesk /></AppShell>;
}
