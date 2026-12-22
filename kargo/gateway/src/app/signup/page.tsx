"use client";

import { ArrowLeft, KeyRound, Mail, ShieldCheck, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import ThemeToggle from "@/components/ThemeToggle";
import { createClient } from "@/lib/supabase/client";

export default function KargoSignupPage() {
  const [step, setStep] = useState<"details" | "otp">("details");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [location, setLocation] = useState("");
  const [otp, setOtp] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function continueWithGoogle() {
    setError("");
    const supabase = createClient();
    const { error: oauthErr } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (oauthErr) setError(oauthErr.message);
  }

  async function sendOtp(e: React.FormEvent) {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!fullName.trim()) nextErrors.fullName = "Full name is required";
    if (!email.trim()) {
      nextErrors.email = "Email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = "Enter a valid email address";
    }
    if (!password) {
      nextErrors.password = "Password is required";
    } else if (password.length < 6) {
      nextErrors.password = "Password must be at least 6 characters";
    }
    if (!businessName.trim()) nextErrors.businessName = "Warehouse name is required";
    if (!location.trim()) nextErrors.location = "City is required";

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || body.message || `Request failed (${res.status})`);
      setStep("otp");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send verification code");
    }
    setBusy(false);
  }

  async function submitSignup(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(otp.trim())) {
      setFieldErrors({ otp: "Enter the 6-digit verification code" });
      return;
    }
    setFieldErrors({});
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/signup-owner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName,
          email,
          password,
          business_name: businessName,
          location,
          otp: otp.trim(),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || body.message || `Request failed (${res.status})`);
      setDone(body.message || "Ecosystem created with 3 free trial uses!");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create account");
    }
    setBusy(false);
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <ThemeToggle />
      <div
        className="w-full max-w-md rounded-2xl border p-6 sm:p-8 space-y-4"
        style={{ backgroundColor: "var(--kg-panel)", borderColor: "var(--kg-border)" }}
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-wider">
              <ShieldCheck className="text-emerald-500" size={20} /> KARGO
            </h1>
            <Link href="/" className="inline-flex items-center gap-1 text-xs hover:opacity-80" style={{ color: "var(--kg-muted)" }}>
              <ArrowLeft size={13} /> Back to Sign in
            </Link>
          </div>
          <p className="text-xs" style={{ color: "var(--kg-muted)" }}>
            Create your KARGO Ecosystem — starts with 3 Free Trial uses (no card or plan needed upfront)
          </p>
        </div>

        {done ? (
          <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
            <p className="font-medium text-emerald-500">{done}</p>
            <Link href="/" className="block w-full text-center py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium">
              Go to KARGO Sign in
            </Link>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={continueWithGoogle}
              className="w-full min-h-[44px] rounded-lg border font-medium text-sm flex items-center justify-center gap-2 hover:border-emerald-500/60 transition"
              style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }}
            >
              <Mail size={16} className="text-emerald-500" />
              Continue with Google
            </button>

            <div className="flex items-center gap-2 text-[11px]" style={{ color: "var(--kg-muted)" }}>
              <span className="h-px flex-1" style={{ backgroundColor: "var(--kg-border)" }} />
              <span>OR</span>
              <span className="h-px flex-1" style={{ backgroundColor: "var(--kg-border)" }} />
            </div>

            {step === "details" ? (
              <form onSubmit={sendOtp} noValidate className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>Full Name</span>
                  <input
                    className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    style={{ backgroundColor: "var(--kg-field)", borderColor: fieldErrors.fullName ? "#ef4444" : "var(--kg-border)", color: "var(--kg-ink)" }}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: "" }));
                    }}
                  />
                  {fieldErrors.fullName && <p className="text-[11px] text-red-500">{fieldErrors.fullName}</p>}
                </label>

                <label className="block space-y-1">
                  <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>Email</span>
                  <input
                    className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    style={{ backgroundColor: "var(--kg-field)", borderColor: fieldErrors.email ? "#ef4444" : "var(--kg-border)", color: "var(--kg-ink)" }}
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: "" }));
                    }}
                  />
                  {fieldErrors.email && <p className="text-[11px] text-red-500">{fieldErrors.email}</p>}
                </label>

                <label className="block space-y-1">
                  <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>Password</span>
                  <input
                    className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    style={{ backgroundColor: "var(--kg-field)", borderColor: fieldErrors.password ? "#ef4444" : "var(--kg-border)", color: "var(--kg-ink)" }}
                    type="password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: "" }));
                    }}
                  />
                  {fieldErrors.password && <p className="text-[11px] text-red-500">{fieldErrors.password}</p>}
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>Main Warehouse</span>
                    <input
                      className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                      style={{ backgroundColor: "var(--kg-field)", borderColor: fieldErrors.businessName ? "#ef4444" : "var(--kg-border)", color: "var(--kg-ink)" }}
                      value={businessName}
                      onChange={(e) => {
                        setBusinessName(e.target.value);
                        if (fieldErrors.businessName) setFieldErrors((p) => ({ ...p, businessName: "" }));
                      }}
                    />
                    {fieldErrors.businessName && <p className="text-[11px] text-red-500">{fieldErrors.businessName}</p>}
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>City</span>
                    <input
                      className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                      style={{ backgroundColor: "var(--kg-field)", borderColor: fieldErrors.location ? "#ef4444" : "var(--kg-border)", color: "var(--kg-ink)" }}
                      value={location}
                      onChange={(e) => {
                        setLocation(e.target.value);
                        if (fieldErrors.location) setFieldErrors((p) => ({ ...p, location: "" }));
                      }}
                    />
                    {fieldErrors.location && <p className="text-[11px] text-red-500">{fieldErrors.location}</p>}
                  </label>
                </div>

                {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">{error}</p>}

                <button className="w-full min-h-[46px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-medium text-sm flex items-center justify-center gap-2 transition" disabled={busy}>
                  <Mail size={16} />
                  {busy ? "Sending OTP..." : "Send Verification Code"}
                </button>
              </form>
            ) : (
              <form onSubmit={submitSignup} noValidate className="space-y-3">
                <p className="text-xs" style={{ color: "var(--kg-muted)" }}>
                  Enter the 6-digit code sent to <span className="font-semibold text-emerald-500">{email}</span>:
                </p>
                <label className="block space-y-1">
                  <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>6-Digit OTP Code</span>
                  <div className="relative">
                    <KeyRound size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-500" />
                    <input
                      className="w-full rounded-lg border pl-10 pr-3.5 py-2.5 font-mono text-sm tracking-widest focus:border-emerald-500 focus:outline-none"
                      style={{ backgroundColor: "var(--kg-field)", borderColor: fieldErrors.otp ? "#ef4444" : "var(--kg-border)", color: "var(--kg-ink)" }}
                      maxLength={6}
                      value={otp}
                      onChange={(e) => {
                        setOtp(e.target.value);
                        if (fieldErrors.otp) setFieldErrors((p) => ({ ...p, otp: "" }));
                      }}
                    />
                  </div>
                  {fieldErrors.otp && <p className="text-[11px] text-red-500">{fieldErrors.otp}</p>}
                </label>

                {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">{error}</p>}

                <button className="w-full min-h-[46px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-medium text-sm flex items-center justify-center gap-2 transition" disabled={busy}>
                  <UserPlus size={16} />
                  {busy ? "Verifying & creating..." : "Verify & Create Free Trial Ecosystem"}
                </button>
                <button type="button" onClick={() => setStep("details")} className="w-full text-center text-xs underline" style={{ color: "var(--kg-muted)" }}>
                  Change email or resend code
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  );
}
