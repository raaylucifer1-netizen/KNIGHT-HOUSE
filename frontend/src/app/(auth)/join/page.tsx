"use client";
import { Shield, UserCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

interface InviteInfo { role: string; warehouse_name: string; owner_name: string }

export default function JoinPage() {
  const [token, setToken] = useState("");
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(t);
    if (!t) { setError("Missing invite token"); return; }
    api.get<InviteInfo>(`/api/auth/invites/${encodeURIComponent(t)}`)
      .then(setInfo)
      .catch((e) => setError(e.message));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.post<{ message: string }>(`/api/auth/invites/${encodeURIComponent(token)}/accept`, {
        full_name: fullName,
        email,
        password,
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
          {info ? (
            <p className="text-xs text-muted">
              Invited by <span className="text-ink font-semibold">{info.owner_name}</span> as{" "}
              <span className="uppercase text-ok font-semibold">{info.role}</span> at <span className="text-ink">{info.warehouse_name}</span>
            </p>
          ) : (
            <p className="text-xs text-muted">Employee / Cashier Registration</p>
          )}
        </div>

        {done ? (
          <div className="space-y-3 rounded border border-ok/40 bg-field p-4 text-sm">
            <p className="font-semibold text-ok">{done}</p>
            <Link href="/login" className="btn w-full border-ok text-ok">Go to Sign in</Link>
          </div>
        ) : info ? (
          <>
            <label className="block"><span className="label">Your Full Name</span><input className="input" required value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
            <label className="block"><span className="label">Your Real Email (Gmail / Outlook / Yahoo)</span><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label className="block"><span className="label">Create Your Password</span><input className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            {error && <p role="alert" className="text-sm text-crit">{error}</p>}
            <button className="btn min-h-[52px] w-full border-ok text-ok" disabled={busy}>
              <UserCheck size={18} /> {busy ? "Creating..." : "Complete Registration"}
            </button>
          </>
        ) : (
          error && <p role="alert" className="text-sm text-crit">{error}</p>
        )}
      </form>
    </main>
  );
}
