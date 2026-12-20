"use client";
import Link from "next/link";
import { LogIn, Shield, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ROLE_HOME, type Role } from "@/types/wms";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (window.location.search.includes("no-profile")) setError("This account has no role assigned. Contact the owner.");
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const supabase = createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: String(form.get("email")), password: String(form.get("password")),
    });
    if (error) { setError(error.message); setBusy(false); return; }
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
    if (!profile) {
      await supabase.auth.signOut();
      setError("This account has no role assigned. Contact the owner.");
      setBusy(false);
      return;
    }
    window.location.assign(ROLE_HOME[profile.role as Role]);
  }

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <form onSubmit={submit} className="panel w-full max-w-sm space-y-5 p-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="flex items-center gap-2 font-mono text-xl font-bold tracking-wider"><Shield className="text-ok" size={20} /> KNIGHT</h1>
            <p className="text-xs text-muted">Warehouse &amp; Retail Operations</p>
          </div>
          <Link href="/signup" className="btn min-h-[34px] border-ok/60 px-2.5 text-xs text-ok">
            <UserPlus size={14} /> New Account
          </Link>
        </div>
        <label className="block"><span className="label">Email</span><input className="input" name="email" type="email" required autoComplete="username" /></label>
        <label className="block"><span className="label">Password</span><input className="input" name="password" type="password" required autoComplete="current-password" /></label>
        {error && <p role="alert" className="text-sm text-crit">{error}</p>}
        <button className="btn min-h-[56px] w-full" disabled={busy}><LogIn size={18} />{busy ? "Signing in" : "Sign in"}</button>
        <p className="text-center text-xs text-muted">
          New business? <Link href="/signup" className="text-ok hover:underline">Create Owner Account</Link>
        </p>
      </form>
    </main>
  );
}
