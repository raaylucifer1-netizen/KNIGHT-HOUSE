"use client";
import { Check, Crown, Lock, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { SubscriptionTier } from "@/types/wms";

interface PlanItem {
  tier: SubscriptionTier;
  name: string;
  price_monthly: number;
  price_annual: number;
  seat_limit: number | null;
  warehouse_limit: number | null;
  labels_daily_limit: number | null;
  allowed_roles: string[];
  features: Record<string, boolean>;
}

interface SubInfo {
  current: PlanItem;
  usage: { seats_used: number; warehouses_used: number };
  tiers: PlanItem[];
}

const HIGHLIGHTS: Record<SubscriptionTier, string[]> = {
  tier_1: ["Direct Gate Stock IN/OUT", "Products, HSN, SKU & 100 labels/day", "Owner + Gate roles (max 5 seats, 1 hub)"],
  tier_2: ["Everything in Tier 1 + 15 seats, 2 hubs", "Supervisor Inspection & Shelf Put-Away", "Basic HRMS: Attendance, D/W/M Hours & Shifts"],
  tier_3: ["Everything in Tier 2 + 40 seats, 5 hubs", "Manager Role, Hub Transfers & 3-Stage OUT", "30-Day Salary & Payroll + Shift Swaps"],
  tier_4: ["Unlimited Seats, Hubs & Labels", "Full Automation: Overtime Payroll & Auto-PO", "Gate Dispatch Challan & Executive Digest"],
};

export default function PlanUpgradeModal({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<SubInfo | null>(null);
  const [busyTier, setBusyTier] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<SubInfo>("/api/auth/subscription").then(setData).catch((e) => setError(e.message));
  }, []);

  async function selectTier(tier: SubscriptionTier) {
    setBusyTier(tier);
    setError("");
    try {
      await api.post("/api/auth/subscription/upgrade", { tier });
      localStorage.removeItem("wos.session.v1");
      window.location.reload();
    } catch (err) {
      setError((err as Error).message);
      setBusyTier(null);
    }
  }

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div className="panel max-h-[90vh] w-full max-w-4xl space-y-4 overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold"><Crown size={18} className="text-ok" /> KARGO Subscription Plans</h2>
            {data && (
              <p className="text-xs text-muted">
                Active: <span className="font-semibold text-ok">{data.current.name}</span> · Seats:{" "}
                <span className="num">{data.usage.seats_used}/{data.current.seat_limit ?? "∞"}</span> · Hubs:{" "}
                <span className="num">{data.usage.warehouses_used}/{data.current.warehouse_limit ?? "∞"}</span>
              </p>
            )}
          </div>
          <button type="button" className="btn px-2.5" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        {error && <p role="alert" className="text-sm text-crit">{error}</p>}

        {data && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.tiers.map((t) => {
              const isCurrent = t.tier === data.current.tier;
              return (
                <div key={t.tier} className={`rounded-xl border p-4 flex flex-col justify-between space-y-3 ${isCurrent ? "border-ok bg-field" : "border-line bg-panel"}`}>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] uppercase text-muted">{t.tier.replace("_", " ")}</span>
                      {isCurrent && <span className="rounded bg-ok/20 px-1.5 py-0.5 text-[10px] font-bold text-ok">ACTIVE</span>}
                    </div>
                    <h3 className="font-bold">{t.name}</h3>
                    <p className="num text-xl font-bold">₹{t.price_monthly.toLocaleString("en-IN")}<span className="text-xs font-normal text-muted">/mo</span></p>
                    <p className="num text-[11px] text-muted">₹{t.price_annual.toLocaleString("en-IN")}/yr (2 months free)</p>
                    <ul className="space-y-1.5 pt-2 text-xs text-muted">
                      {HIGHLIGHTS[t.tier].map((h) => (
                        <li key={h} className="flex items-start gap-1.5">
                          <Check size={13} className="mt-0.5 shrink-0 text-ok" />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    disabled={isCurrent || !!busyTier}
                    onClick={() => selectTier(t.tier)}
                    className={`btn w-full text-xs ${isCurrent ? "border-ok text-ok opacity-80" : "border-ok/60 hover:border-ok text-ink"}`}
                  >
                    {isCurrent ? "Current Plan" : busyTier === t.tier ? "Updating..." : (
                      <><Lock size={12} className="opacity-70" /> Switch to {t.name.split(" ")[0]}</>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
