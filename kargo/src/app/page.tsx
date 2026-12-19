"use client";

import { ArrowRight, Boxes, Lock, LogIn, Mail, ShieldCheck, Store, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const ROLE_TARGETS: Record<string, { origin: string; next: string; label: string }> = {
  owner: {
    origin: process.env.NEXT_PUBLIC_OWNER_URL || "https://knight-house-owner.vercel.app",
    next: "/owner",
    label: "Warehouse Owner Console",
  },
  manager: {
    origin: process.env.NEXT_PUBLIC_MANAGER_URL || "https://knight-house-manager.vercel.app",
    next: "/manager",
    label: "Warehouse Manager Portal",
  },
  supervisor: {
    origin: process.env.NEXT_PUBLIC_SUPERVISOR_URL || "https://knight-house-supervisor.vercel.app",
    next: "/supervisor",
    label: "Warehouse Supervisor Portal",
  },
  gate: {
    origin: process.env.NEXT_PUBLIC_GATE_URL || "https://knight-house-gate.vercel.app",
    next: "/gate",
    label: "Warehouse Gate Portal",
  },
  cashier: {
    origin: process.env.NEXT_PUBLIC_POS_URL || "https://knight-house-pos.vercel.app",
    next: "/cashier",
    label: "Store POS Terminal",
  },
};

export default function KargoGatewayPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setStatus("Verifying credentials...");

    try {
      const supabase = createClient();
      const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (authErr || !authData.session) {
        setError(authErr?.message || "Invalid email or password");
        setStatus("");
        setBusy(false);
        return;
      }

      const { access_token, refresh_token } = authData.session;
      setStatus("Detecting your workspace & role...");

      // Fetch user role from backend /api/auth/me
      const meRes = await fetch("/api/auth/me", {
        headers: {
          Authorization: `Bearer ${access_token}`,
        },
      });

      let role = "owner";
      if (meRes.ok) {
        const me = await meRes.json();
        if (me?.role) role = String(me.role).toLowerCase();
      } else {
        // Fallback: query profiles directly if backend is momentarily unreachable
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", authData.user.id)
          .single();
        if (profile?.role) role = String(profile.role).toLowerCase();
      }

      const target = ROLE_TARGETS[role] || ROLE_TARGETS.owner;
      setStatus(`Routing to ${target.label}...`);

      const hash = new URLSearchParams({
        access_token,
        refresh_token,
        next: target.next,
      }).toString();

      window.location.replace(`${target.origin}/auth/handoff#${hash}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
      setStatus("");
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-4 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-emerald-950/30 via-[#09090b] to-[#09090b]">
      <div className="w-full max-w-4xl grid gap-6 md:grid-cols-5 items-stretch">
        {/* Left Brand & Ecosystem Panel */}
        <section className="md:col-span-2 rounded-2xl border border-zinc-800/80 bg-zinc-950/80 p-6 flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 text-xs font-mono tracking-wider">
              <ShieldCheck size={14} />
              KNIGHT ECOSYSTEM
            </div>
            <div>
              <h1 className="font-mono text-3xl font-bold tracking-widest text-white">KARGO</h1>
              <p className="mt-1.5 text-sm text-zinc-400 leading-relaxed">
                Single gateway for your entire Warehouse &amp; Store network. Sign in once — KARGO routes you straight to your dedicated portal.
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-zinc-800/80 text-xs text-zinc-400">
            <div className="flex items-start gap-2.5">
              <Boxes size={15} className="text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-zinc-200">Warehouse Network</p>
                <p className="text-zinc-500">Owner, Manager, Supervisor &amp; Gate terminals</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Store size={15} className="text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-zinc-200">Retail Store POS</p>
                <p className="text-zinc-500">Dedicated Store billing, GST receipts &amp; stock</p>
              </div>
            </div>
          </div>
        </section>

        {/* Right Login Form */}
        <section className="md:col-span-3 rounded-2xl border border-zinc-800 bg-zinc-950 p-6 sm:p-8 flex flex-col justify-center">
          <div className="mb-6">
            <h2 className="text-xl font-semibold text-white">Sign in to KARGO</h2>
            <p className="text-xs text-zinc-400 mt-1">
              Enter your assigned email and password to open your portal.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Email Address
              </span>
              <div className="relative">
                <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 pl-10 pr-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                Password
              </span>
              <div className="relative">
                <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 pl-10 pr-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </label>

            {error && (
              <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400">
                {error}
              </div>
            )}

            {status && !error && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-400 flex items-center gap-2">
                <span className="w-3.5 h-3.5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
                {status}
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
          </form>

          <div className="mt-6 pt-5 border-t border-zinc-800/80 flex flex-col sm:flex-row items-center justify-between gap-3">
            <span className="text-xs text-zinc-500">New business owner?</span>
            <Link
              href="/signup"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-700 hover:border-emerald-500/60 text-xs font-medium text-zinc-200 hover:text-emerald-400 transition"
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
