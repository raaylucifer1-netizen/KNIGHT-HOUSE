"use client";
import { LogOut, Store } from "lucide-react";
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
  const site = isAdmin ? "ALL STORES" : warehouses[0]?.name ?? "MY STORE";
  const roleLabel =
    profile.role === "owner" ? "Owner" :
    profile.role === "admin" ? "Admin" :
    profile.role === "manager" ? "Manager" :
    "Employee";

  const linkCls = (href: string) =>
    `whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
      pathname === href
        ? "border border-ok/40 bg-ok/10 text-ok"
        : "border border-transparent text-muted hover:bg-field hover:text-ink"
    }`;

  return (
    <header className="sticky top-0 z-20 border-b border-line/80 bg-panel/85 backdrop-blur-md print:hidden">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4">
        <Link href={isAdmin ? "/owner" : profile.role === "manager" ? "/manager" : "/pos"} className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg border border-ok/30 bg-ok/10 text-ok">
            <Store size={16} />
          </span>
          <div className="leading-tight">
            <p className="font-mono text-xs font-bold tracking-widest text-ink">KNIGHT STORE</p>
            <p className="hidden text-[10px] text-muted sm:block">{title}</p>
          </div>
        </Link>

        <span className="num hidden truncate rounded-md border border-line bg-field/80 px-2 py-0.5 text-[10px] text-muted md:inline">
          {site}
        </span>

        <nav className="ml-auto flex items-center gap-1 overflow-x-auto sm:gap-1.5">
          {isAdmin && <Link href="/owner" className={linkCls("/owner")}>Dashboard</Link>}
          {(profile.role === "manager" || isAdmin) && <Link href="/manager" className={linkCls("/manager")}>Manager</Link>}
          {(profile.role === "supervisor" || profile.role === "inventory_staff" || profile.role === "manager" || isAdmin) && (
            <Link href="/supervisor" className={linkCls("/supervisor")}>Inventory</Link>
          )}
          {profile.role !== "inventory_staff" && <Link href="/pos" className={linkCls("/pos")}>POS</Link>}
          <Link href="/hrms" className={linkCls("/hrms")}>HRMS</Link>

          <div className="ml-2 hidden items-center gap-2 border-l border-line pl-3 md:flex">
            <span className="num text-[11px] text-muted">{clock}</span>
            <span className="rounded bg-field px-1.5 py-0.5 text-[10px] font-medium text-muted">{roleLabel}</span>
            <span className="max-w-[120px] truncate text-xs font-medium text-ink">{profile.full_name}</span>
          </div>

          <button onClick={signOut} className="btn ml-1 min-h-[34px] px-2.5 text-xs" aria-label="Sign out" title="Sign out">
            <LogOut size={14} />
          </button>
        </nav>
      </div>
    </header>
  );
}
