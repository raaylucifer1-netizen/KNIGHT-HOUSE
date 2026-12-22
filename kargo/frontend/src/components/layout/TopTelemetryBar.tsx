"use client";
import { Lock, LogOut, Shield } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { TZ } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { useSession } from "./AppShell";
import ThemeToggle from "./ThemeToggle";

export default function TopTelemetryBar({ title }: { title: string }) {
  const { profile, warehouses } = useSession();
  const pathname = usePathname();
  const [clock, setClock] = useState("");

  useEffect(() => {
    const tick = () => setClock(new Date().toLocaleTimeString("en-GB", { timeZone: TZ }));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  async function signOut() {
    await createClient().auth.signOut();
    localStorage.removeItem("wos.session.v1");
    window.location.assign("/login");
  }

  const site = profile.role === "owner" ? "ALL SITES" : warehouses[0]?.name;
  const trialLeft = Math.max(0, (profile.trial_uses_limit ?? 3) - (profile.trial_uses_used ?? 0));
  const tierBadge = profile.subscription_tier === "free_trial"
    ? `TRIAL · ${trialLeft}/${profile.trial_uses_limit ?? 3} LEFT`
    : (profile.subscription_tier ?? "tier_4").toUpperCase().replace("_", " ");
  const hasHrms = profile.features?.feat_hrms_attendance !== false;
  const hasMgrOps = profile.features?.feat_manager_ops !== false;
  const linkCls = (href: string) =>
    `rounded-md px-2 py-1 text-xs font-medium transition-colors ${pathname === href ? "bg-field text-ink" : "text-muted hover:text-ink"}`;

  return (
    <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-line bg-panel/90 px-4 backdrop-blur print:hidden">
      <div className="flex items-center gap-2">
        <Shield size={18} className="text-ok" />
        <span className="font-mono text-sm font-bold tracking-wider">KARGO</span>
        <span className="text-line">/</span>
        <span className="text-sm font-medium text-muted">{title}</span>
      </div>
      <span className="num hidden truncate rounded border border-line bg-field px-2 py-0.5 text-[11px] text-muted sm:inline">{site}</span>
      <span className="num hidden rounded border border-ok/30 bg-ok/10 px-1.5 py-0.5 text-[10px] font-semibold text-ok md:inline">{tierBadge}</span>
      <nav className="ml-auto flex items-center gap-1.5 sm:gap-2">
        {profile.role === "gate" && <Link href="/gate" className={linkCls("/gate")}>Gate &amp; Putaway</Link>}
        {profile.role === "supervisor" && (
          <>
            <Link href="/supervisor" className={linkCls("/supervisor")}>Inspection</Link>
            <Link href="/gate" className={linkCls("/gate")}>Gate</Link>
          </>
        )}
        {profile.role === "manager" && (
          <>
            <Link href="/manager" className={linkCls("/manager")}>Ops</Link>
            <Link href="/labels" className={linkCls("/labels")}>Labels</Link>
          </>
        )}
        {profile.role === "owner" && (
          <>
            <Link href="/owner" className={linkCls("/owner")}>Audit</Link>
            <Link href="/manager" className={linkCls("/manager")}>
              Ops {!hasMgrOps && <Lock size={10} className="inline ml-0.5 opacity-70" />}
            </Link>
            <Link href="/labels" className={linkCls("/labels")}>Labels</Link>
          </>
        )}
        <Link href="/hrms" className={linkCls("/hrms")}>
          HRMS {!hasHrms && <Lock size={10} className="inline ml-0.5 opacity-70" />}
        </Link>
        <span className="num hidden pl-2 text-xs text-muted md:inline">{clock}</span>
        <span className="hidden text-xs text-muted lg:inline">· {profile.full_name}</span>
        <ThemeToggle />
        <button onClick={signOut} className="btn px-2.5" aria-label="Sign out"><LogOut size={15} /></button>
      </nav>
    </header>
  );
}
