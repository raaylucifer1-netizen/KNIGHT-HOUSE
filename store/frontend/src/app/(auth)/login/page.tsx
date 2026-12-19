"use client";
import { Briefcase, Crown, Eye, EyeOff, LogIn, Store, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ROLE_HOME, type Role } from "@/types/wms";

type LoginPortal = "owner" | "manager" | "employee";

const PORTALS: {
  id: LoginPortal;
  label: string;
  subtitle: string;
  icon: typeof Crown;
  allowedRoles: Role[];
  accent: string;
  placeholder: string;
}[] = [
  {
    id: "owner",
    label: "Owner",
    subtitle: "Business & multi-store",
    icon: Crown,
    allowedRoles: ["owner", "admin"],
    accent: "border-ok bg-ok/10 text-ok shadow-[0_0_20px_rgba(16,185,129,0.12)]",
    placeholder: "owner@yourstore.com",
  },
  {
    id: "manager",
    label: "Manager",
    subtitle: "Store ops & config",
    icon: Briefcase,
    allowedRoles: ["manager"],
    accent: "border-out bg-out/10 text-out shadow-[0_0_20px_rgba(59,130,246,0.12)]",
    placeholder: "manager@yourstore.com",
  },
  {
    id: "employee",
    label: "Employee",
    subtitle: "Cashier & inventory",
    icon: Users,
    allowedRoles: ["cashier", "inventory_staff", "supervisor", "gate"],
    accent: "border-warn bg-warn/10 text-warn shadow-[0_0_20px_rgba(245,158,11,0.12)]",
    placeholder: "staff@yourstore.com",
  },
];

function portalForRole(role: Role): string {
  if (role === "owner" || role === "admin") return "Owner";
  if (role === "manager") return "Manager";
  return "Employee";
}

export default function LoginPage() {
  const [portal, setPortal] = useState<LoginPortal>("owner");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (window.location.search.includes("no-profile")) {
      setError("This account has no role assigned. Contact your store owner.");
    }
  }, []);

  const active = PORTALS.find((p) => p.id === portal)!;
  const ActiveIcon = active.icon;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const supabase = createClient();
    const { data, error: authErr } = await supabase.auth.signInWithPassword({
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    });
    if (authErr) {
      setError(authErr.message);
      setBusy(false);
      return;
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", data.user.id)
      .maybeSingle();

    if (!profile) {
      await supabase.auth.signOut();
      setError("This account has no role assigned. Contact your store owner.");
      setBusy(false);
      return;
    }

    const role = profile.role as Role;
    if (!active.allowedRoles.includes(role)) {
      await supabase.auth.signOut();
      const rightPortal = portalForRole(role);
      setError(`This account is registered as "${role}". Please select the "${rightPortal}" option to sign in.`);
      setBusy(false);
      return;
    }

    const target = role === "owner" || role === "admin"
      ? "/owner"
      : role === "manager"
        ? "/manager"
        : role === "inventory_staff"
          ? "/supervisor"
          : (ROLE_HOME[role] ?? "/pos");
    window.location.assign(target);
  }

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="text-center">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl border border-ok/30 bg-ok/10 text-ok shadow-[0_0_30px_rgba(16,185,129,0.18)]">
            <Store size={24} />
          </div>
          <h1 className="font-mono text-2xl font-bold tracking-widest text-ink">KNIGHT STORE</h1>
          <p className="mt-1 text-xs text-muted">Standalone Retail &amp; Store Management</p>
        </div>

        <form onSubmit={submit} className="panel space-y-5 p-6">
          {/* 3-Option Role Selector */}
          <div className="space-y-2">
            <p className="label text-center">Select Login Type</p>
            <div className="grid grid-cols-3 gap-2">
              {PORTALS.map((p) => {
                const Icon = p.icon;
                const selected = p.id === portal;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { setPortal(p.id); setError(""); }}
                    className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-center transition-all ${
                      selected
                        ? p.accent
                        : "border-line bg-field/60 text-muted hover:border-muted/70 hover:text-ink"
                    }`}
                  >
                    <Icon size={18} />
                    <span className="text-xs font-bold">{p.label}</span>
                    <span className="hidden text-[10px] leading-tight opacity-80 sm:block">{p.subtitle}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Credentials */}
          <div className="space-y-3">
            <label className="block">
              <span className="label">{active.label} Email</span>
              <input
                className="input"
                name="email"
                type="email"
                required
                autoComplete="username"
                placeholder={active.placeholder}
              />
            </label>

            <label className="block">
              <span className="label">Password</span>
              <div className="relative">
                <input
                  className="input pr-10"
                  name="password"
                  type={showPass ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  aria-label={showPass ? "Hide password" : "Show password"}
                >
                  {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-crit/40 bg-crit/10 px-3 py-2 text-xs text-crit">
              {error}
            </p>
          )}

          <button
            className={`btn min-h-[48px] w-full font-semibold ${
              portal === "owner"
                ? "border-ok/70 bg-ok/15 text-ok hover:bg-ok/20"
                : portal === "manager"
                  ? "border-out/70 bg-out/15 text-out hover:bg-out/20"
                  : "border-warn/70 bg-warn/15 text-warn hover:bg-warn/20"
            }`}
            disabled={busy}
          >
            {busy ? <LogIn size={17} /> : <ActiveIcon size={17} />}
            {busy ? "Signing in..." : `Sign in as ${active.label}`}
          </button>

          {/* Footer helper */}
          <div className="border-t border-line/70 pt-3 text-center text-xs text-muted">
            {portal === "owner" ? (
              <p className="flex flex-wrap items-center justify-center gap-1.5">
                <span>New business?</span>
                <Link href="/signup" className="inline-flex items-center gap-1 font-medium text-ok hover:underline">
                  <UserPlus size={13} /> Register Your Store
                </Link>
              </p>
            ) : (
              <p>Ask your Store Owner for your login email or invite link (<code className="num text-ink">/join</code>).</p>
            )}
          </div>
        </form>
      </div>
    </main>
  );
}
