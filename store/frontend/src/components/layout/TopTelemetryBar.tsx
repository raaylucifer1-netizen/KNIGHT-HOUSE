"use client";
import { LogOut, Shield } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { TZ } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";
import { useSession } from "./AppShell";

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

  const isAdmin = profile.role === "owner" || profile.role === "admin";
  const site = isAdmin ? "ALL STORES" : warehouses[0]?.name;
  const linkCls = (href: string) =>
    `rounded-md px-2 py-1 text-xs font-medium transition-colors ${pathname === href ? "bg-field text-ink" : "text-muted hover:text-ink"}`;

  return (
    <header className="sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-line bg-panel/90 px-4 backdrop-blur print:hidden">
      <div className="flex items-center gap-2">
        <Shield size={18} className="text-ok" />
        <span className="font-mono text-sm font-bold tracking-wider">KNIGHT STORE</span>
        <span className="text-line">/</span>
        <span className="text-sm font-medium text-muted">{title}</span>
      </div>
      <span className="num hidden truncate rounded border border-line bg-field px-2 py-0.5 text-[11px] text-muted sm:inline">{site}</span>
      <nav className="ml-auto flex items-center gap-1.5 overflow-x-auto sm:gap-2">
        {isAdmin && <Link href="/owner" className={linkCls("/owner")}>Dashboard</Link>}
        {(profile.role === "manager" || isAdmin) && <Link href="/manager" className={linkCls("/manager")}>Manager</Link>}
        {(profile.role === "supervisor" || profile.role === "inventory_staff" || profile.role === "manager" || isAdmin) && <Link href="/supervisor" className={linkCls("/supervisor")}>Inventory</Link>}
        {profile.role !== "inventory_staff" && <Link href="/pos" className={linkCls("/pos")}>POS</Link>}
        <Link href="/hrms" className={linkCls("/hrms")}>HRMS</Link>
        <span className="num hidden pl-2 text-xs text-muted md:inline">{clock}</span>
        <span className="hidden text-xs text-muted lg:inline">· {profile.full_name}</span>
        <button onClick={signOut} className="btn ml-1 px-2.5" aria-label="Sign out"><LogOut size={15} /></button>
      </nav>
    </header>
  );
}
