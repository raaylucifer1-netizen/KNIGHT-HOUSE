"use client";
import { Shield, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";

export default function SignupPage() {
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
      const res = await api.post<{ message: string }>("/api/auth/signup-owner", {
        full_name: fullName,
        email,
        password,
        business_name: businessName,
        location,
      });
      setDone(res.message);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <form onSubmit={submit} className="panel w-full max-w-md space-y-4 p-6">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-wider"><Shield className="text-ok" size={20} /> KNIGHT</h1>
          <p className="text-xs text-muted">Register New Business Owner (Real Google / Microsoft / Yahoo / Company Email Required)</p>
        </div>

        {done ? (
          <div className="space-y-3 rounded border border-ok/40 bg-field p-4 text-sm">
            <p className="font-semibold text-ok">{done}</p>
            <Link href="/login" className="btn w-full border-ok text-ok">Go to Sign in</Link>
          </div>
        ) : (
          <>
            <label className="block"><span className="label">Your Full Name</span><input className="input" required value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
            <label className="block"><span className="label">Real Email (Gmail / Outlook / Yahoo / Work)</span><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label className="block"><span className="label">Password</span><input className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="label">Main Warehouse / Business</span><input className="input" required value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="e.g. Knight Central" /></label>
              <label className="block"><span className="label">City</span><input className="input" required value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Indore" /></label>
            </div>
            {error && <p role="alert" className="text-sm text-crit">{error}</p>}
            <button className="btn min-h-[52px] w-full border-ok text-ok" disabled={busy}>
              <UserPlus size={18} /> {busy ? "Creating account..." : "Create Owner Account"}
            </button>
          </>
        )}

        <p className="text-center text-xs text-muted">
          Already have an account? <Link href="/login" className="text-ok hover:underline">Sign in</Link>
        </p>
      </form>
    </main>
  );
}
