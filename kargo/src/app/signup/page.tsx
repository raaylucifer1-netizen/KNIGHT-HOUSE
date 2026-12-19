"use client";

import { ArrowLeft, ShieldCheck, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

export default function KargoSignupPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [location, setLocation] = useState("");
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
    <main className="min-h-screen flex items-center justify-center p-4 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-emerald-950/30 via-[#09090b] to-[#09090b]">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-6 sm:p-8 space-y-4"
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-wider text-white">
              <ShieldCheck className="text-emerald-400" size={20} /> KARGO
            </h1>
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
            >
              <ArrowLeft size={13} /> Back to Sign in
            </Link>
          </div>
          <p className="text-xs text-zinc-400">
            Create New Ecosystem Owner Account (Real Gmail / Outlook / Yahoo / Work Email Required)
          </p>
        </div>

        {done ? (
          <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
            <p className="font-medium text-emerald-400">{done}</p>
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
              <span className="text-xs uppercase tracking-wider text-zinc-400">Your Full Name</span>
              <input
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider text-zinc-400">
                Real Email (Gmail / Outlook / Yahoo / Work)
              </span>
              <input
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs uppercase tracking-wider text-zinc-400">Password</span>
              <input
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs uppercase tracking-wider text-zinc-400">
                  Main Warehouse / Business
                </span>
                <input
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g. Knight Central"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs uppercase tracking-wider text-zinc-400">City</span>
                <input
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Indore"
                />
              </label>
            </div>

            {error && (
              <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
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
