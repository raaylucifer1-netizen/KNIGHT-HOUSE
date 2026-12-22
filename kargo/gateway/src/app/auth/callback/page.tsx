"use client";

import { Building2, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const ROLE_TARGETS: Record<string, { origin: string; next: string }> = {
  owner: { origin: process.env.NEXT_PUBLIC_OWNER_URL || "https://kargoowner.vercel.app", next: "/owner" },
  manager: { origin: process.env.NEXT_PUBLIC_MANAGER_URL || "https://kargomanager.vercel.app", next: "/manager" },
  supervisor: { origin: process.env.NEXT_PUBLIC_SUPERVISOR_URL || "https://kargosupervisor.vercel.app", next: "/supervisor" },
  gate: { origin: process.env.NEXT_PUBLIC_GATE_URL || "https://kargogate.vercel.app", next: "/gate" },
};

export default function OAuthCallbackPage() {
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [location, setLocation] = useState("");
  const [token, setToken] = useState("");
  const [refresh, setRefresh] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function redirectToRole(role: string, accessToken: string, refreshToken: string) {
    const target = ROLE_TARGETS[role] || ROLE_TARGETS.owner;
    const hash = new URLSearchParams({ access_token: accessToken, refresh_token: refreshToken, next: target.next }).toString();
    window.location.replace(`${target.origin}/auth/handoff#${hash}`);
  }

  useEffect(() => {
    (async () => {
      const supabase = createClient();
      const { data: { session }, error: err } = await supabase.auth.getSession();
      if (err || !session) {
        setError(err?.message || "Could not complete Google sign-in");
        return;
      }
      setToken(session.access_token);
      setRefresh(session.refresh_token);
      setFullName(session.user.user_metadata?.full_name || session.user.email?.split("@")[0] || "");

      const { data: prof } = await supabase.from("profiles").select("role").eq("id", session.user.id).single();
      if (prof?.role) {
        redirectToRole(String(prof.role).toLowerCase(), session.access_token, session.refresh_token);
      } else {
        setNeedsOnboarding(true);
      }
    })();
  }, []);

  async function completeOnboarding(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/complete-oauth-owner", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ full_name: fullName, business_name: businessName, location }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || "Could not create workspace");
      redirectToRole(body.role || "owner", token, refresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Onboarding failed");
      setBusy(false);
    }
  }

  if (!needsOnboarding) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4">
        {error ? (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-center space-y-3 max-w-sm">
            <p className="text-sm text-red-500">{error}</p>
            <a href="/" className="inline-block px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs">Back to Sign in</a>
          </div>
        ) : null}
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4">
      <form onSubmit={completeOnboarding} className="w-full max-w-md rounded-2xl border p-6 space-y-4" style={{ backgroundColor: "var(--kg-panel)", borderColor: "var(--kg-border)" }}>
        <h1 className="flex items-center gap-2 font-mono text-xl font-bold">
          <ShieldCheck className="text-emerald-500" size={20} /> Complete KARGO Setup
        </h1>
        <p className="text-xs" style={{ color: "var(--kg-muted)" }}>
          Google email verified! Name your main warehouse to start your 3-use Free Trial.
        </p>
        <label className="block space-y-1">
          <span className="text-xs uppercase" style={{ color: "var(--kg-muted)" }}>Your Name</span>
          <input className="w-full rounded-lg border px-3 py-2 text-sm" style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }} required value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs uppercase" style={{ color: "var(--kg-muted)" }}>Main Warehouse Name</span>
          <input className="w-full rounded-lg border px-3 py-2 text-sm" style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }} required value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="e.g. Knight Central" />
        </label>
        <label className="block space-y-1">
          <span className="text-xs uppercase" style={{ color: "var(--kg-muted)" }}>City</span>
          <input className="w-full rounded-lg border px-3 py-2 text-sm" style={{ backgroundColor: "var(--kg-field)", borderColor: "var(--kg-border)", color: "var(--kg-ink)" }} required value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Indore" />
        </label>
        {error && <p className="text-xs text-red-500">{error}</p>}
        <button disabled={busy} className="w-full min-h-[46px] rounded-lg bg-emerald-600 text-white text-sm font-medium flex items-center justify-center gap-2">
          <Building2 size={16} /> {busy ? "Launching..." : "Launch Free Trial Ecosystem"}
        </button>
      </form>
    </main>
  );
}
