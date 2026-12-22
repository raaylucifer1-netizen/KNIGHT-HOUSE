"use client";

import { ArrowRight, Boxes, Lock, LogIn, Mail, ShieldCheck, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import ThemeToggle from "@/components/ThemeToggle";
import { createClient } from "@/lib/supabase/client";

const ROLE_TARGETS: Record<string, { origin: string; next: string }> = {
  owner: {
    origin: process.env.NEXT_PUBLIC_OWNER_URL || "https://kargoowner.vercel.app",
    next: "/owner",
  },
  manager: {
    origin: process.env.NEXT_PUBLIC_MANAGER_URL || "https://kargomanager.vercel.app",
    next: "/manager",
  },
  supervisor: {
    origin: process.env.NEXT_PUBLIC_SUPERVISOR_URL || "https://kargosupervisor.vercel.app",
    next: "/supervisor",
  },
  gate: {
    origin: process.env.NEXT_PUBLIC_GATE_URL || "https://kargogate.vercel.app",
    next: "/gate",
  },
  cashier: {
    origin: process.env.NEXT_PUBLIC_POS_URL || "https://kargobilling.vercel.app",
    next: "/cashier",
  },
};

export default function KargoGatewayPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!email.trim()) {
      nextErrors.email = "Email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = "Enter a valid email address";
    }
    if (!password) {
      nextErrors.password = "Password is required";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setBusy(true);
    setError("");

    try {
      const supabase = createClient();
      const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (authErr || !authData.session) {
        setError(authErr?.message || "Invalid email or password");
        setBusy(false);
        return;
      }

      const { access_token, refresh_token } = authData.session;

      // Fast direct role lookup from Supabase profiles
      let role = "owner";
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", authData.user.id)
        .single();

      if (profile?.role) {
        role = String(profile.role).toLowerCase();
      } else {
        const meRes = await fetch("/api/auth/me", {
          headers: { Authorization: `Bearer ${access_token}` },
        });
        if (meRes.ok) {
          const me = await meRes.json();
          if (me?.role) role = String(me.role).toLowerCase();
        }
      }

      const target = ROLE_TARGETS[role] || ROLE_TARGETS.owner;
      const hash = new URLSearchParams({
        access_token,
        refresh_token,
        next: target.next,
      }).toString();

      window.location.replace(`${target.origin}/auth/handoff#${hash}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-4">
      <ThemeToggle />
      <div className="w-full max-w-4xl grid gap-6 md:grid-cols-5 items-stretch">
        <section
          className="md:col-span-2 rounded-2xl border p-6 flex flex-col justify-between space-y-6"
          style={{ backgroundColor: "var(--kg-panel)", borderColor: "var(--kg-border)" }}
        >
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-500 text-xs font-mono tracking-wider">
              <ShieldCheck size={14} />
              KARGO ECOSYSTEM
            </div>
            <div>
              <h1 className="font-mono text-3xl font-bold tracking-widest">KARGO</h1>
              <p className="mt-1.5 text-sm leading-relaxed" style={{ color: "var(--kg-muted)" }}>
                Single gateway for your Warehouse network. Sign in once and go straight to your dedicated portal.
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t text-xs" style={{ borderColor: "var(--kg-border)", color: "var(--kg-muted)" }}>
            <div className="flex items-start gap-2.5">
              <Boxes size={15} className="text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium" style={{ color: "var(--kg-ink)" }}>Warehouse Network</p>
                <p>Owner, Manager, Supervisor &amp; Gate terminals</p>
              </div>
            </div>
          </div>
        </section>

        <section
          className="md:col-span-3 rounded-2xl border p-6 sm:p-8 flex flex-col justify-center"
          style={{ backgroundColor: "var(--kg-panel)", borderColor: "var(--kg-border)" }}
        >
          <div className="mb-6">
            <h2 className="text-xl font-semibold">Sign in to KARGO</h2>
            <p className="text-xs mt-1" style={{ color: "var(--kg-muted)" }}>
              Enter your email and password to open your portal.
            </p>
          </div>

          <form onSubmit={handleLogin} noValidate className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>
                Email Address
              </span>
              <div className="relative">
                <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: fieldErrors.email ? "#ef4444" : "var(--kg-muted)" }} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: "" }));
                  }}
                  className="w-full rounded-lg border pl-10 pr-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                  style={{
                    backgroundColor: "var(--kg-field)",
                    borderColor: fieldErrors.email ? "#ef4444" : "var(--kg-border)",
                    color: "var(--kg-ink)",
                  }}
                />
              </div>
              {fieldErrors.email && <p className="text-[11px] text-red-500">{fieldErrors.email}</p>}
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--kg-muted)" }}>
                Password
              </span>
              <div className="relative">
                <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: fieldErrors.password ? "#ef4444" : "var(--kg-muted)" }} />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: "" }));
                  }}
                  className="w-full rounded-lg border pl-10 pr-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                  style={{
                    backgroundColor: "var(--kg-field)",
                    borderColor: fieldErrors.password ? "#ef4444" : "var(--kg-border)",
                    color: "var(--kg-ink)",
                  }}
                />
              </div>
              {fieldErrors.password && <p className="text-[11px] text-red-500">{fieldErrors.password}</p>}
            </label>

            {error && (
              <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-500">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-medium text-sm flex items-center justify-center gap-2 transition"
            >
              <LogIn size={17} />
              {busy ? "Signing in..." : "Sign in & Launch Portal"}
              {!busy && <ArrowRight size={16} />}
            </button>

            <button
              type="button"
              onClick={async () => {
                setError("");
                const supabase = createClient();
                const { error: oauthErr } = await supabase.auth.signInWithOAuth({
                  provider: "google",
                  options: { redirectTo: `${window.location.origin}/auth/callback` },
                });
                if (oauthErr) setError(oauthErr.message);
              }}
              className="w-full min-h-[44px] rounded-lg border font-medium text-sm flex items-center justify-center gap-2 hover:border-emerald-500/60 transition"
              style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }}
            >
              <Mail size={16} className="text-emerald-500" />
              Continue with Google
            </button>
          </form>

          <div className="mt-6 pt-5 border-t flex flex-col sm:flex-row items-center justify-between gap-3" style={{ borderColor: "var(--kg-border)" }}>
            <span className="text-xs" style={{ color: "var(--kg-muted)" }}>New business owner?</span>
            <Link
              href="/signup"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-medium hover:border-emerald-500/60 hover:text-emerald-500 transition"
              style={{ borderColor: "var(--kg-border)" }}
            >
              <UserPlus size={14} />
              Create New Ecosystem Account
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
