"use client";
import { KeyRound, Lock, Mail, QrCode, ShieldAlert, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";

export interface DeletableEmployee {
  id: string;
  employee_code?: string | null;
  full_name: string;
  email: string | null;
  role: string;
}

export default function DeleteStaffModal({
  employee,
  ownerEmail,
  onClose,
  onDeleted,
}: {
  employee: DeletableEmployee;
  ownerEmail?: string | null;
  onClose: () => void;
  onDeleted: (freedCode?: string | null, fullName?: string) => void;
}) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [method, setMethod] = useState<"totp" | "email_otp">("totp");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [loadingFactors, setLoadingFactors] = useState(true);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.mfa
      .listFactors()
      .then(({ data }) => {
        const verified = data?.totp?.find((f) => f.status === "verified");
        if (verified) setFactorId(verified.id);
      })
      .finally(() => setLoadingFactors(false));
  }, []);

  async function setupAuthenticator() {
    setError("");
    setBusy(true);
    try {
      const supabase = createClient();
      const { data: existing } = await supabase.auth.mfa.listFactors();
      for (const f of existing?.totp ?? []) {
        if (f.status !== "verified") {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
      }
      const { data, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `KARGO Owner (${Date.now()})`,
      });
      if (enrollErr || !data) throw new Error(enrollErr?.message || "Could not start authenticator setup");
      setFactorId(data.id);
      setQrCode(data.totp.qr_code);
      setTotpSecret(data.totp.secret);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function sendEmailOtp() {
    if (!ownerEmail) {
      setError("Owner email not available");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await api.post("/api/auth/send-otp", { email: ownerEmail });
      setOtpSent(true);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function handleConfirmDelete(e: React.FormEvent) {
    e.preventDefault();
    const nextErr: Record<string, string> = {};
    if (!password) nextErr.password = "Owner password is required";
    if (method === "totp" && !factorId) {
      nextErr.code = "Set up your Authenticator App first or switch to Email OTP";
    } else if (!/^\d{6}$/.test(code.trim())) {
      nextErr.code = "Enter the 6-digit verification code";
    }
    if (Object.keys(nextErr).length > 0) {
      setFieldErrors(nextErr);
      return;
    }

    setFieldErrors({});
    setError("");
    setBusy(true);
    try {
      if (method === "totp") {
        const supabase = createClient();
        const { error: mfaErr } = await supabase.auth.mfa.challengeAndVerify({
          factorId: factorId!,
          code: code.trim(),
        });
        if (mfaErr) throw new Error(mfaErr.message || "Invalid authenticator code");
      }

      const res = await api.del<{ deleted: boolean; freed_employee_code?: string | null; full_name?: string }>(
        `/api/auth/staff/${employee.id}`,
        {
          password,
          auth_method: method,
          ...(method === "email_otp" ? { otp_code: code.trim() } : {}),
        },
      );
      onDeleted(res?.freed_employee_code ?? employee.employee_code, res?.full_name ?? employee.full_name);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/70 p-4">
      <div className="panel w-full max-w-md space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 font-bold text-crit">
              <ShieldAlert size={18} /> Remove Employee
            </h2>
            <p className="text-xs text-muted">
              <span className="num font-semibold text-ok">{employee.employee_code ?? "EMP"}</span>{" "}
              &middot; <span className="font-semibold text-ink">{employee.full_name}</span>{" "}
              <span className="uppercase">({employee.role})</span>
            </p>
          </div>
          <button type="button" className="btn px-2.5" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <p className="rounded-lg border border-line bg-field px-3 py-2 text-xs text-muted">
          Deleting removes this employee&apos;s login permanently. Other Employee IDs will{" "}
          <span className="font-semibold text-ink">not shift</span>, and{" "}
          <span className="num font-semibold text-ok">{employee.employee_code ?? "this ID"}</span>{" "}
          will be assigned to the next new employee.
        </p>

        <div className="flex gap-2 text-xs">
          <button
            type="button"
            onClick={() => { setMethod("totp"); setCode(""); setError(""); setFieldErrors({}); }}
            className={`btn flex-1 min-h-[36px] text-xs ${method === "totp" ? "border-ok text-ok" : "text-muted"}`}
          >
            <QrCode size={14} /> Authenticator App
          </button>
          <button
            type="button"
            onClick={() => { setMethod("email_otp"); setCode(""); setError(""); setFieldErrors({}); }}
            className={`btn flex-1 min-h-[36px] text-xs ${method === "email_otp" ? "border-ok text-ok" : "text-muted"}`}
          >
            <Mail size={14} /> Email OTP
          </button>
        </div>

        <form onSubmit={handleConfirmDelete} noValidate className="space-y-3">
          <label className="block space-y-1">
            <span className="label flex items-center gap-1.5">
              <Lock size={12} /> Owner Password
            </span>
            <input
              type="password"
              className="input"
              style={fieldErrors.password ? { borderColor: "#ef4444" } : undefined}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: "" }));
              }}
              placeholder="Enter your owner password"
            />
            {fieldErrors.password && <p className="text-[11px] text-crit">{fieldErrors.password}</p>}
          </label>

          {method === "totp" ? (
            <div className="space-y-2.5">
              {loadingFactors ? (
                <p className="text-xs text-muted">Checking authenticator status...</p>
              ) : !factorId ? (
                <div className="space-y-2 rounded-lg border border-line bg-field p-3 text-xs">
                  <p className="text-muted">No Authenticator App linked yet. Link Google Authenticator / Authy in one click:</p>
                  <button
                    type="button"
                    className="btn w-full min-h-[38px] border-ok text-ok text-xs"
                    onClick={setupAuthenticator}
                    disabled={busy}
                  >
                    <QrCode size={14} /> Setup Authenticator QR
                  </button>
                </div>
              ) : (
                <>
                  {qrCode && (
                    <div className="space-y-2 rounded-lg border border-line bg-field p-3 text-center">
                      <p className="text-xs text-muted">Scan in Google Authenticator / Authy, then enter the 6-digit code below:</p>
                      <img src={qrCode} alt="Authenticator QR Code" className="mx-auto h-36 w-36 rounded bg-white p-1.5" />
                      {totpSecret && (
                        <p className="num break-all text-[10px] text-muted">Secret: {totpSecret}</p>
                      )}
                    </div>
                  )}
                  <label className="block space-y-1">
                    <span className="label flex items-center gap-1.5">
                      <KeyRound size={12} /> 6-Digit Authenticator Code
                    </span>
                    <input
                      className="input num tracking-widest"
                      style={fieldErrors.code ? { borderColor: "#ef4444" } : undefined}
                      maxLength={6}
                      value={code}
                      onChange={(e) => {
                        setCode(e.target.value);
                        if (fieldErrors.code) setFieldErrors((p) => ({ ...p, code: "" }));
                      }}
                      placeholder="000000"
                    />
                    {fieldErrors.code && <p className="text-[11px] text-crit">{fieldErrors.code}</p>}
                  </label>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-field px-3 py-2 text-xs">
                <span className="truncate text-muted">{ownerEmail ?? "Owner email"}</span>
                <button
                  type="button"
                  className="btn min-h-[30px] px-2.5 text-xs border-ok text-ok"
                  onClick={sendEmailOtp}
                  disabled={busy}
                >
                  {otpSent ? "Resend OTP" : "Send OTP"}
                </button>
              </div>
              <label className="block space-y-1">
                <span className="label flex items-center gap-1.5">
                  <KeyRound size={12} /> 6-Digit Email OTP
                </span>
                <input
                  className="input num tracking-widest"
                  style={fieldErrors.code ? { borderColor: "#ef4444" } : undefined}
                  maxLength={6}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    if (fieldErrors.code) setFieldErrors((p) => ({ ...p, code: "" }));
                  }}
                  placeholder="000000"
                />
                {fieldErrors.code && <p className="text-[11px] text-crit">{fieldErrors.code}</p>}
              </label>
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-lg border border-crit/30 bg-crit/10 px-3 py-2 text-xs text-crit">
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button type="button" className="btn flex-1" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn flex-1 border-crit bg-crit/15 text-crit hover:bg-crit/25"
              disabled={busy}
            >
              <Trash2 size={14} /> {busy ? "Verifying..." : "Authorize & Delete"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
