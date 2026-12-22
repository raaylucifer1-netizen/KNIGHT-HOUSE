"use client";
import { ArrowRightLeft, CalendarCheck, CheckCircle2, Clock, IndianRupee, Lock, LogIn, LogOut, Plus, Trash2, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import AppShell, { useSession } from "@/components/layout/AppShell";
import KpiCard from "@/components/ui/KpiCard";
import { api, query, qty, stamp, today } from "@/lib/api";

type HrmsTab = "my" | "daily" | "shifts" | "requests" | "salary";
type AttStatus = "PRESENT" | "HALF_DAY" | "ABSENT" | "LEAVE";

interface ShiftEmp { user_id: string; full_name: string; role: string; employee_code?: string | null; willing_to_swap?: boolean }
interface Shift {
  id: string; name: string; start_time: string; end_time: string; warehouse_id: string | null;
  warehouses?: { name: string } | null; assigned_employees?: ShiftEmp[];
}
interface MyStatus {
  today: string;
  employee_code?: string | null;
  hours_summary?: { daily_hours: number; weekly_hours: number; monthly_hours: number };
  today_log: { work_date: string; check_in_at: string | null; check_out_at: string | null; hours?: number; status: string; shifts?: { name: string; start_time: string; end_time: string } | null } | null;
  config: { monthly_salary: number; working_days_per_month: number; willing_to_swap?: boolean; shifts?: { name: string; start_time: string; end_time: string } | null } | null;
  recent_logs: { id: string; work_date: string; check_in_at: string | null; check_out_at: string | null; hours?: number; status: string; shifts?: { name: string } | null }[];
  salary_slips: { id: string; month_key: string; present_days: number; base_salary: number; bonus: number; deductions: number; net_payable: number; status: string }[];
  assigned_swaps?: {
    id: string; work_date: string;
    requester?: { full_name: string; employee_code?: string | null };
    from_shift?: { name: string; start_time: string; end_time: string } | null;
    to_shift?: { name: string; start_time: string; end_time: string } | null;
  }[];
}
interface DailyRow {
  user_id: string; employee_code?: string | null; full_name: string; role: string; warehouse_id: string | null; warehouse_name: string;
  assigned_shift?: { name: string; start_time: string; end_time: string } | null;
  worked_shift?: { name: string; start_time: string; end_time: string } | null;
  shift_id: string | null; check_in_at: string | null; check_out_at: string | null;
  daily_hours?: number; weekly_hours?: number; monthly_hours?: number; status: string;
}

function fmtHours(hrs?: number | null) {
  if (!hrs || hrs <= 0) return "0h 00m";
  const totalMins = Math.round(hrs * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}
interface ShiftReq {
  id: string; user_id: string; work_date: string; reason: string | null; status: "PENDING" | "APPROVED" | "REJECTED";
  requester?: { id: string; full_name: string; role: string; employee_code?: string | null };
  replacement?: { id: string; full_name: string; employee_code?: string | null } | null;
  from_shift?: { name: string; start_time: string; end_time: string } | null;
  to_shift?: { name: string; start_time: string; end_time: string } | null;
}
interface Candidate { id: string; full_name: string; role: string; employee_code?: string | null; willing_to_swap?: boolean }
interface SalaryRow {
  user_id: string; employee_code?: string | null; full_name: string; role: string; warehouse_name: string;
  shift: { name: string; start_time: string; end_time: string } | null; shift_id: string | null;
  monthly_salary: number; working_days_per_month: number;
  present_days: number; half_days: number; absent_days: number; leave_days: number;
  effective_days: number; calculated_earned: number;
  payment: { net_payable: number; bonus: number; deductions: number; status: string; paid_at: string | null } | null;
}

const STATUS_CLS: Record<string, string> = {
  PRESENT: "text-ok border-ok/40", HALF_DAY: "text-warn border-warn/40",
  ABSENT: "text-crit border-crit/40", LEAVE: "text-muted border-line", NOT_MARKED: "text-muted border-line",
};

function HrmsDesk() {
  const { profile, warehouses } = useSession();
  const isManager = profile.role === "manager" || profile.role === "owner";
  const isOwner = profile.role === "owner";
  const hasHrms = profile.features?.feat_hrms_attendance !== false;
  const hasSwaps = profile.features?.feat_hrms_swaps !== false;
  const hasPayroll = profile.features?.feat_hrms_payroll !== false;

  const [tab, setTab] = useState<HrmsTab>("my");
  const [my, setMy] = useState<MyStatus | null>(null);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [dailyDate, setDailyDate] = useState(() => today());
  const [roleFilter, setRoleFilter] = useState("");
  const [whFilter, setWhFilter] = useState("");
  const [daily, setDaily] = useState<DailyRow[]>([]);
  const [requests, setRequests] = useState<ShiftReq[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [repPick, setRepPick] = useState<Record<string, string>>({});
  const [reqDate, setReqDate] = useState(() => today());
  const [reqToShift, setReqToShift] = useState("");
  const [reqReason, setReqReason] = useState("");
  const [assignUser, setAssignUser] = useState("");
  const [assignShiftId, setAssignShiftId] = useState("");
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
    if (!hasHrms) return;
    api.get<MyStatus>("/api/hrms/my-status").then(setMy).catch((e) => setError(e.message));
  }, [hasHrms]);
  const loadShifts = useCallback(() => {
    if (!hasHrms) return;
    api.get<Shift[]>("/api/hrms/shifts").then((s) => {
      setShifts(s);
      if (!reqToShift && s.length) setReqToShift(s[0].id);
      if (!assignShiftId && s.length) setAssignShiftId(s[0].id);
    }).catch(() => {});
  }, [hasHrms, reqToShift, assignShiftId]);
  const loadDaily = useCallback(() => {
    if (!isManager || !hasHrms) return;
    api.get<{ items: DailyRow[] }>(`/api/hrms/attendance${query({ work_date: dailyDate, warehouse_id: whFilter || undefined })}`)
      .then((r) => setDaily(r.items)).catch((e) => setError(e.message));
  }, [isManager, hasHrms, dailyDate, whFilter]);
  const loadRequests = useCallback(() => {
    if (!hasSwaps) return;
    api.get<{ items: ShiftReq[]; candidates: Candidate[] }>("/api/hrms/shift-requests")
      .then((r) => { setRequests(r.items); setCandidates(r.candidates); }).catch(() => {});
  }, [hasSwaps]);
  const loadSalary = useCallback(() => {
    if (!isOwner || !hasPayroll) return;
    api.get<{ items: SalaryRow[] }>(`/api/hrms/salary${query({ month: monthKey, warehouse_id: whFilter || undefined })}`)
      .then((r) => setSalaryRows(r.items)).catch((e) => setError(e.message));
  }, [isOwner, hasPayroll, monthKey, whFilter]);

  useEffect(() => { loadMy(); loadShifts(); loadRequests(); }, [loadMy, loadShifts, loadRequests]);
  useEffect(() => { if (tab === "daily" || tab === "shifts") loadDaily(); }, [tab, loadDaily]);
  useEffect(() => { if (tab === "requests") loadRequests(); }, [tab, loadRequests]);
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
  async function toggleWilling(val: boolean) {
    setError("");
    try { await api.post("/api/hrms/willing-to-swap", { willing_to_swap: val }); loadMy(); }
    catch (e) { setError((e as Error).message); }
  }
  async function submitShiftReq(e: React.FormEvent) {
    e.preventDefault();
    if (!reqToShift) return;
    setError(""); setNotice("");
    try {
      await api.post("/api/hrms/shift-requests", { work_date: reqDate, to_shift_id: reqToShift, reason: reqReason.trim() || undefined });
      setReqReason("");
      setNotice("Shift change request sent to Manager/Supervisor");
      loadRequests();
    } catch (err) { setError((err as Error).message); }
  }
  async function resolveReq(reqId: string, action: "APPROVE" | "REJECT", autoAssign = false) {
    setError(""); setNotice("");
    try {
      await api.post(`/api/hrms/shift-requests/${reqId}/resolve`, {
        action,
        replacement_user_id: repPick[reqId] || undefined,
        auto_assign: autoAssign,
      });
      setNotice(action === "APPROVE" ? "Shift request approved & updated" : "Shift request rejected");
      loadRequests(); loadDaily();
    } catch (err) { setError((err as Error).message); }
  }
  async function markEmployee(row: DailyRow, status: AttStatus) {
    setError("");
    try {
      await api.post("/api/hrms/attendance/mark", { user_id: row.user_id, work_date: dailyDate, status, shift_id: row.shift_id ?? undefined });
      loadDaily();
    } catch (e) { setError((e as Error).message); }
  }
  async function addShift(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try { await api.post("/api/hrms/shifts", { name: shiftName, start_time: shiftStart, end_time: shiftEnd }); setShiftName(""); loadShifts(); }
    catch (err) { setError((err as Error).message); }
  }
  async function removeShift(id: string) {
    setError("");
    try { await api.del(`/api/hrms/shifts/${id}`); loadShifts(); loadDaily(); }
    catch (err) { setError((err as Error).message); }
  }
  async function assignShiftToEmp(e: React.FormEvent) {
    e.preventDefault();
    if (!assignUser) return;
    setError(""); setNotice("");
    try {
      await api.post("/api/hrms/shifts/assign", { user_id: assignUser, shift_id: assignShiftId || null });
      setNotice("Shift assigned to employee");
      loadShifts(); loadDaily();
    } catch (err) { setError((err as Error).message); }
  }
  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCfg) return;
    setError("");
    try {
      await api.put(`/api/hrms/salary/config/${editingCfg.user_id}`, {
        shift_id: cfgShift || null, monthly_salary: Number(cfgSalary) || 0, working_days_per_month: Number(cfgDays) || 26,
      });
      setEditingCfg(null); loadSalary();
    } catch (err) { setError((err as Error).message); }
  }
  async function payEmployee(row: SalaryRow) {
    setError(""); setNotice("");
    try {
      await api.post("/api/hrms/salary/pay", { user_id: row.user_id, month_key: monthKey, bonus: 0, deductions: 0 });
      setNotice(`Marked ${row.full_name} PAID for ${monthKey}`); loadSalary();
    } catch (err) { setError((err as Error).message); }
  }

  const pendingReqs = requests.filter((r) => r.status === "PENDING").length;
  const shownDaily = daily.filter((d) => !roleFilter || d.role === roleFilter);
  const shownSalary = salaryRows.filter((s) => !roleFilter || s.role === roleFilter);
  const totalPayroll = shownSalary.reduce((s, r) => s + (r.payment ? r.payment.net_payable : r.calculated_earned), 0);
  const totalPaid = shownSalary.filter((r) => r.payment?.status === "PAID").reduce((s, r) => s + (r.payment?.net_payable ?? 0), 0);

  if (!hasHrms) {
    return (
      <div className="panel mx-auto max-w-lg p-6 text-center space-y-3">
        <Lock size={28} className="mx-auto text-warn" />
        <h2 className="text-lg font-bold">HRMS Unlocks at Tier 2 (Growth Warehouse)</h2>
        <p className="text-xs text-muted">
          Upgrade to Growth (₹1,299/mo) for Employee Attendance, Daily/Weekly/Monthly Working Hours, and Shifts — or Tier 3 (₹2,499/mo) for 30-Day Salary &amp; Payroll.
        </p>
        {isOwner && <a href="/owner" className="btn inline-flex border-ok text-ok">Go to Owner Plan Settings</a>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button className={`btn ${tab === "my" ? "border-ink" : "text-muted"}`} onClick={() => setTab("my")}><CalendarCheck size={15} /> My Attendance &amp; Shift</button>
        {isManager && <button className={`btn ${tab === "daily" ? "border-ink" : "text-muted"}`} onClick={() => setTab("daily")}>Daily Attendance Sheet</button>}
        {isManager && <button className={`btn ${tab === "shifts" ? "border-ink" : "text-muted"}`} onClick={() => setTab("shifts")}><Clock size={15} /> Shifts</button>}
        {isManager && (
          <button className={`btn ${tab === "requests" ? "border-ink" : "text-muted"}`} onClick={() => hasSwaps ? setTab("requests") : setError("Shift Swaps unlock at Tier 3 (Operations Pro — ₹2,499/mo).")}>
            <ArrowRightLeft size={15} /> Shift Requests {!hasSwaps && <Lock size={12} />} {hasSwaps && pendingReqs > 0 && <span className="num rounded bg-warn/20 px-1.5 text-xs text-warn">{pendingReqs}</span>}
          </button>
        )}
        {isOwner && <button className={`btn ${tab === "salary" ? "border-ink" : "text-muted"}`} onClick={() => hasPayroll ? setTab("salary") : setError("30-Day Salary & Payroll unlocks at Tier 3 (Operations Pro — ₹2,499/mo).")}><IndianRupee size={15} /> Salary &amp; Payroll {!hasPayroll && <Lock size={12} />}</button>}
      </div>

      {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      {notice && <p role="status" className="text-sm text-ok">{notice}</p>}

      {tab === "my" && my && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <KpiCard label="Employee ID" value={my.employee_code ?? "—"} tone="text-ok" />
            <KpiCard label="Assigned Shift" value={my.config?.shifts ? my.config.shifts.name : "Not Assigned"} />
            <KpiCard label="Shift Timing" value={my.config?.shifts ? `${my.config.shifts.start_time.slice(0, 5)} – ${my.config.shifts.end_time.slice(0, 5)}` : "—"} />
            <KpiCard label="Today Status" value={my.today_log?.status ?? "NOT CHECKED IN"} tone={my.today_log?.status === "PRESENT" ? "text-ok" : "text-warn"} />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <KpiCard label="Today Working Hours" value={fmtHours(my.hours_summary?.daily_hours)} tone="text-ok" />
            <KpiCard label="This Week Hours" value={fmtHours(my.hours_summary?.weekly_hours)} tone="text-out" />
            <KpiCard label="This Month Hours" value={fmtHours(my.hours_summary?.monthly_hours)} />
          </div>

          <div className="panel flex flex-wrap items-center gap-3 p-4">
            <button type="button" className="btn min-h-[48px] border-ok text-ok" disabled={!!my.today_log?.check_in_at} onClick={doCheckIn}>
              <LogIn size={16} /> {my.today_log?.check_in_at ? `In: ${stamp(my.today_log.check_in_at)}` : "Check In Now"}
            </button>
            <button type="button" className="btn min-h-[48px] border-out text-out" disabled={!my.today_log?.check_in_at || !!my.today_log?.check_out_at} onClick={doCheckOut}>
              <LogOut size={16} /> {my.today_log?.check_out_at ? `Out: ${stamp(my.today_log.check_out_at)}` : "Check Out"}
            </button>
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={!!my.config?.willing_to_swap} onChange={(e) => toggleWilling(e.target.checked)} />
              Willing to cover swapped shifts (Auto-Swap)
            </label>
          </div>

          {my.assigned_swaps && my.assigned_swaps.length > 0 && (
            <section className="panel border-ok/40 p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-ok">Shifts Assigned to You (Swap / Cover)</div>
              <ul className="divide-y divide-line text-xs">
                {my.assigned_swaps.map((sw) => {
                  const sh = sw.from_shift ?? sw.to_shift;
                  return (
                    <li key={sw.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="num font-semibold">{sw.work_date}</span>
                      <span className="font-semibold text-ok">
                        {sh ? `${sh.name} (${sh.start_time.slice(0, 5)} – ${sh.end_time.slice(0, 5)})` : "Assigned Shift"}
                      </span>
                      <span className="text-muted">
                        Covering for: {sw.requester?.employee_code ?? ""} {sw.requester?.full_name ?? "Colleague"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <form onSubmit={submitShiftReq} className="panel grid gap-3 p-4 sm:grid-cols-4">
            <div className="sm:col-span-4 text-xs font-bold uppercase tracking-wider text-muted">Request Shift Change / Swap (Morning / Afternoon / Evening / Night)</div>
            <label><span className="label">Date</span><input type="date" className="input num" required value={reqDate} onChange={(e) => setReqDate(e.target.value)} /></label>
            <label><span className="label">Requested Shift</span>
              <select className="input" value={reqToShift} onChange={(e) => setReqToShift(e.target.value)} required>
                {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)})</option>)}
              </select>
            </label>
            <label><span className="label">Reason</span><input className="input" value={reqReason} onChange={(e) => setReqReason(e.target.value)} placeholder="Emergency / personal reason" /></label>
            <div className="flex items-end"><button className="btn w-full border-warn text-warn"><ArrowRightLeft size={15} /> Send Request</button></div>
          </form>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="panel overflow-x-auto">
              <div className="border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-muted">Last 14 Days Attendance</div>
              <table className="w-full">
                <thead><tr>{["Date", "Worked Shift", "In / Out", "Hours", "Status"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>
                  {my.recent_logs.map((l) => (
                    <tr key={l.id} className="hover:bg-field">
                      <td className="td num">{l.work_date}</td>
                      <td className="td text-xs">{l.shifts?.name ?? "—"}</td>
                      <td className="td num text-xs text-muted">{l.check_in_at ? stamp(l.check_in_at) : "—"} / {l.check_out_at ? stamp(l.check_out_at) : "—"}</td>
                      <td className="td num text-xs text-ok">{l.hours && l.hours > 0 ? fmtHours(l.hours) : "—"}</td>
                      <td className="td"><span className={`num rounded border px-1.5 py-0.5 text-[11px] ${STATUS_CLS[l.status] ?? ""}`}>{l.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!my.recent_logs.length && <p className="p-4 text-sm text-muted">No attendance logs yet.</p>}
            </section>

            <section className="panel overflow-x-auto">
              <div className="border-b border-line px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-muted">My Shift Requests &amp; Salary Slips</div>
              <table className="w-full">
                <thead><tr>{["Date", "Requested Shift", "Replacement", "Status"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>
                  {requests.filter((r) => r.user_id === profile.id).map((r) => (
                    <tr key={r.id} className="hover:bg-field">
                      <td className="td num">{r.work_date}</td>
                      <td className="td text-xs">{r.to_shift?.name ?? "—"}</td>
                      <td className="td text-xs text-muted">{r.replacement ? `${r.replacement.employee_code ?? ""} ${r.replacement.full_name}` : "—"}</td>
                      <td className="td num text-xs">{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {my.salary_slips.length > 0 && (
                <div className="border-t border-line p-3 text-xs">
                  Latest Slip: <span className="num font-bold text-ok">{my.salary_slips[0].month_key} · ₹{qty(my.salary_slips[0].net_payable)} ({my.salary_slips[0].status})</span>
                </div>
              )}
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
              <option value="gate">Gate / Put-away</option>
              <option value="supervisor">Supervisor</option>
              <option value="manager">Manager</option>
              <option value="owner">Owner</option>
            </select>
            {isOwner && (
              <select className="input max-w-[200px]" value={whFilter} onChange={(e) => setWhFilter(e.target.value)}>
                <option value="">All Warehouses</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr>{["Emp ID", "Employee", "Role / Site", "Assigned & Worked Shift", "In / Out", "Hours (D / W / M)", "Status", "Mark"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>
                {shownDaily.map((r) => (
                  <tr key={r.user_id} className="hover:bg-field">
                    <td className="td num text-xs text-ok">{r.employee_code ?? "—"}</td>
                    <td className="td font-medium">{r.full_name}</td>
                    <td className="td text-xs text-muted"><span className="uppercase">{r.role}</span> · {r.warehouse_name}</td>
                    <td className="td text-xs">
                      <div>Assigned: <span className="font-semibold">{r.assigned_shift?.name ?? "—"}</span></div>
                      <div className="text-muted">Worked: <span className="text-ok">{r.worked_shift?.name ?? "—"}</span></div>
                    </td>
                    <td className="td num text-xs text-muted">{r.check_in_at ? stamp(r.check_in_at) : "—"} / {r.check_out_at ? stamp(r.check_out_at) : "—"}</td>
                    <td className="td num text-xs">
                      <div className="text-ok">D: {fmtHours(r.daily_hours)}</div>
                      <div className="text-muted">W: {fmtHours(r.weekly_hours)} · M: {fmtHours(r.monthly_hours)}</div>
                    </td>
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

          <form onSubmit={assignShiftToEmp} className="panel grid gap-3 p-4 sm:grid-cols-3">
            <label><span className="label">Assign Employee</span>
              <select className="input" value={assignUser} onChange={(e) => setAssignUser(e.target.value)} required>
                <option value="">Select Employee</option>
                {daily.map((d) => <option key={d.user_id} value={d.user_id}>{d.employee_code ?? ""} · {d.full_name} ({d.role})</option>)}
              </select>
            </label>
            <label><span className="label">Shift</span>
              <select className="input" value={assignShiftId} onChange={(e) => setAssignShiftId(e.target.value)}>
                <option value="">Unassigned</option>
                {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)})</option>)}
              </select>
            </label>
            <div className="flex items-end"><button className="btn w-full">Assign Shift to Employee</button></div>
          </form>

          <section className="panel overflow-x-auto">
            <table className="w-full">
              <thead><tr>{["Shift Name", "Timing", "Assigned Employees", "Delete"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>
                {shifts.map((s) => (
                  <tr key={s.id} className="hover:bg-field">
                    <td className="td font-medium">{s.name}</td>
                    <td className="td num">{s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}</td>
                    <td className="td">
                      {s.assigned_employees?.length ? (
                        <div className="flex flex-wrap gap-1.5">
                          {s.assigned_employees.map((e) => (
                            <span key={e.user_id} className="rounded border border-line bg-field px-2 py-0.5 text-xs">
                              <span className="num text-ok">{e.employee_code ?? ""}</span> {e.full_name} ({e.role})
                            </span>
                          ))}
                        </div>
                      ) : <span className="text-xs text-muted">No employees assigned</span>}
                    </td>
                    <td className="td">
                      <button type="button" className="btn min-h-[30px] border-crit/50 px-2.5 text-xs text-crit" onClick={() => removeShift(s.id)} title="Delete shift">
                        <Trash2 size={13} /> Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {tab === "requests" && isManager && (
        <section className="panel overflow-x-auto p-4">
          <div className="mb-3 text-xs font-bold uppercase tracking-wider text-muted">Shift Change &amp; Swap Requests</div>
          <table className="w-full">
            <thead><tr>{["Date", "Employee", "From → To Shift", "Reason", "Replacement / Action"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id} className="hover:bg-field">
                  <td className="td num">{r.work_date}</td>
                  <td className="td">
                    <span className="num text-xs text-ok">{r.requester?.employee_code ?? ""}</span>{" "}
                    <span className="font-medium">{r.requester?.full_name}</span>
                  </td>
                  <td className="td text-xs">
                    {r.from_shift?.name ?? "None"} <span className="text-muted">→</span> <span className="font-semibold text-warn">{r.to_shift?.name}</span>
                  </td>
                  <td className="td text-xs text-muted">{r.reason || "—"}</td>
                  <td className="td">
                    {r.status === "PENDING" ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select className="input min-h-[32px] max-w-[170px] py-1 text-xs" value={repPick[r.id] ?? ""} onChange={(e) => setRepPick((p) => ({ ...p, [r.id]: e.target.value }))}>
                          <option value="">Auto / Pick replacement</option>
                          {candidates.filter((c) => c.id !== r.user_id).map((c) => (
                            <option key={c.id} value={c.id}>{c.employee_code ?? ""} {c.full_name}{c.willing_to_swap ? " ★" : ""}</option>
                          ))}
                        </select>
                        <button type="button" className="btn min-h-[32px] border-ok px-2.5 text-xs text-ok" onClick={() => resolveReq(r.id, "APPROVE", !repPick[r.id])}>
                          <CheckCircle2 size={13} /> Accept (Auto-Swap)
                        </button>
                        <button type="button" className="btn min-h-[32px] border-crit/50 px-2.5 text-xs text-crit" onClick={() => resolveReq(r.id, "REJECT")}>
                          <XCircle size={13} /> Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs">
                        <span className={r.status === "APPROVED" ? "text-ok font-semibold" : "text-crit"}>{r.status}</span>
                        {r.replacement && <span className="ml-2 text-muted">· Cover: {r.replacement.employee_code ?? ""} {r.replacement.full_name}</span>}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!requests.length && <p className="p-3 text-sm text-muted">No shift change requests.</p>}
        </section>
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
                <option value="gate">Gate / Put-away</option>
                <option value="supervisor">Supervisor</option>
                <option value="manager">Manager</option>
              </select>
              <select className="input max-w-[200px]" value={whFilter} onChange={(e) => setWhFilter(e.target.value)}>
                <option value="">All Warehouses</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>

            {editingCfg && (
              <form onSubmit={saveConfig} className="grid gap-3 rounded border border-line bg-field p-3 sm:grid-cols-4">
                <div className="sm:col-span-4 text-xs font-bold">Configure Shift &amp; Salary: {editingCfg.employee_code} · {editingCfg.full_name}</div>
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
                <thead><tr>{["Emp ID", "Employee", "Role / Site", "Shift", "Base Salary", "P / H / A", "Earned", "Status", "Action"].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
                <tbody>
                  {shownSalary.map((r) => (
                    <tr key={r.user_id} className="hover:bg-field">
                      <td className="td num text-xs text-ok">{r.employee_code ?? "—"}</td>
                      <td className="td font-medium">{r.full_name}</td>
                      <td className="td text-xs text-muted"><span className="uppercase">{r.role}</span> · {r.warehouse_name}</td>
                      <td className="td text-xs">{r.shift ? r.shift.name : "—"}</td>
                      <td className="td num">₹{qty(r.monthly_salary)} <span className="text-xs text-muted">/ {r.working_days_per_month}d</span></td>
                      <td className="td num text-xs">{r.present_days}P / {r.half_days}H / {r.absent_days}A</td>
                      <td className="td num font-bold text-ok">₹{qty(r.payment ? r.payment.net_payable : r.calculated_earned)}</td>
                      <td className="td"><span className={`num rounded border px-1.5 py-0.5 text-[11px] ${r.payment?.status === "PAID" ? "border-ok/40 text-ok" : "border-warn/40 text-warn"}`}>{r.payment?.status ?? "PENDING"}</span></td>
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
  return <AppShell title="Workforce"><HrmsDesk /></AppShell>;
}
