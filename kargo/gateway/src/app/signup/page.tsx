"use client";

import { ArrowLeft, ShieldCheck, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import ThemeToggle from "@/components/ThemeToggle";

export default function KargoSignupPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [location, setLocation] = useState("");
  const [tier, setTier] = useState("tier_1");
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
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
          tier,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.detail || body.message || `Request failed (${res.status})`);
      }
      setDone(body.message || "Owner account created! You can now sign in.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create account");
    }
    setBusy(false);
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <ThemeToggle />
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border p-6 sm:p-8 space-y-4"
        style={{ backgroundColor: "var(--kg-panel)", borderColor: "var(--kg-border)" }}
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-wider">
              <ShieldCheck className="text-emerald-500" size={20} /> KARGO
            </h1>
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-xs hover:opacity-80"
              style={{ color: "var(--kg-muted)" }}
            >
              <ArrowLeft size={13} /> Back to Sign in
            </Link>
          </div>
          <p className="text-xs" style={{ color: "var(--kg-muted)" }}>
            Create New Ecosystem Owner Account (Real Gmail / Outlook / Yahoo / Work Email Required)
          </p>
        </div>

        {done ? (
          <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
            <p className="font-medium text-emerald-500">{done}</p>
            <Link
              href="/"
              className="block w-full text-center py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
            >
              Go to KARGO Sign in
            </Link>
          </div>
        ) : (
          <>
            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>Your Full Name</span>
              <input
                className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }}
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>
                Real Email (Gmail / Outlook / Yahoo / Work)
              </span>
              <input
                className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>Password</span>
              <input
                className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }}
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>
                  Main Warehouse / Business
                </span>
                <input
                  className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                  style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }}
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g. Knight Central"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>City</span>
                <input
                  className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                  style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }}
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Indore"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>Subscription Plan</span>
              <select
                className="w-full rounded-lg border px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }}
                value={tier}
                onChange={(e) => setTier(e.target.value)}
              >
                <option value="tier_1">Tier 1: Micro / Starter (₹499/mo · 5 seats · Gate IN/OUT)</option>
                <option value="tier_2">Tier 2: Growth (₹1,299/mo · 15 seats · +Supervisor &amp; Basic HRMS)</option>
                <option value="tier_3">Tier 3: Operations Pro (₹2,499/mo · 40 seats · +Manager &amp; 30-Day Payroll)</option>
                <option value="tier_4">Tier 4: Enterprise Suite (₹4,499/mo · Unlimited · Full Automation)</option>
              </select>
            </label>

            {error && (
              <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">
                {error}
              </p>
            )}

            <button
              className="w-full min-h-[48px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-medium text-sm flex items-center justify-center gap-2 transition"
              disabled={busy}
            >
              <UserPlus size={17} />
              {busy ? "Creating ecosystem..." : "Create Owner Account"}
            </button>
          </>
        )}
      </form>
    </main>
  );
}
