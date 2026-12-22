"use client";
import { Check, CreditCard, Crown, Lock, ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { SubscriptionTier } from "@/types/wms";

interface PlanItem {
  tier: Exclude<SubscriptionTier, "free_trial">;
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
  current: Omit<PlanItem, "tier"> & { tier: SubscriptionTier; trial_uses_used?: number; trial_uses_limit?: number | null };
  usage: { seats_used: number; warehouses_used: number };
  tiers: PlanItem[];
}

interface OrderRes {
  mode: "razorpay" | "test";
  key_id: string;
  order_id: string;
  amount: number;
  amount_inr: number;
  currency: string;
  tier: string;
  tier_name: string;
  billing_cycle: "monthly" | "annual";
}

const HIGHLIGHTS: Record<Exclude<SubscriptionTier, "free_trial">, string[]> = {
  tier_1: ["Direct Gate Stock IN/OUT", "Products, HSN, SKU & 100 labels/day", "Owner + Gate roles (max 5 seats, 1 hub)"],
  tier_2: ["Everything in Tier 1 + 15 seats, 2 hubs", "Supervisor Inspection & Shelf Put-Away", "Basic HRMS: Attendance, D/W/M Hours & Shifts"],
  tier_3: ["Everything in Tier 2 + 40 seats, 5 hubs", "Manager Role, Hub Transfers & 3-Stage OUT", "30-Day Salary & Payroll + Shift Swaps"],
  tier_4: ["Unlimited Seats, Hubs & Labels", "Full Automation: Overtime Payroll & Auto-PO", "Gate Dispatch Challan & Executive Digest"],
};

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void };
  }
}

export default function PlanUpgradeModal({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<SubInfo | null>(null);
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [busyTier, setBusyTier] = useState<string | null>(null);
  const [sandboxOrder, setSandboxOrder] = useState<OrderRes | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<SubInfo>("/api/auth/subscription").then(setData).catch((e) => setError(e.message));
  }, []);

  async function completeVerification(orderId: string, paymentId?: string, signature?: string) {
    await api.post("/api/payments/verify", { order_id: orderId, payment_id: paymentId, signature });
    localStorage.removeItem("wos.session.v1");
    window.location.reload();
  }

  async function startCheckout(tier: Exclude<SubscriptionTier, "free_trial">) {
    setBusyTier(tier);
    setError("");
    try {
      const order = await api.post<OrderRes>("/api/payments/create-order", { tier, billing_cycle: cycle });
      if (order.mode === "test") {
        setSandboxOrder(order);
        setBusyTier(null);
        return;
      }

      if (!window.Razorpay) {
        await new Promise<void>((resolve, reject) => {
          const s = document.createElement("script");
          s.src = "https://checkout.razorpay.com/v1/checkout.js";
          s.onload = () => resolve();
          s.onerror = () => reject(new Error("Could not load Razorpay Checkout"));
          document.body.appendChild(s);
        });
      }

      const rzp = new window.Razorpay!({
        key: order.key_id,
        amount: order.amount,
        currency: order.currency,
        name: "KARGO",
        description: `${order.tier_name} (${order.billing_cycle})`,
        order_id: order.order_id,
        handler: async (resp: { razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            await completeVerification(order.order_id, resp.razorpay_payment_id, resp.razorpay_signature);
          } catch (e) {
            setError((e as Error).message);
          }
        },
      });
      rzp.open();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusyTier(null);
  }

  async function confirmSandboxPay() {
    if (!sandboxOrder) return;
    setBusyTier(sandboxOrder.tier);
    setError("");
    try {
      await completeVerification(sandboxOrder.order_id);
    } catch (err) {
      setError((err as Error).message);
      setBusyTier(null);
    }
  }

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div className="panel max-h-[90vh] w-full max-w-4xl space-y-4 overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold"><Crown size={18} className="text-ok" /> KARGO Subscription &amp; Payment</h2>
            {data && (
              <p className="text-xs text-muted">
                Active: <span className="font-semibold text-ok">{data.current.name}</span>
                {data.current.tier === "free_trial" && ` (${data.current.trial_uses_used ?? 0}/${data.current.trial_uses_limit ?? 3} trial uses)`}
                {" "}· Seats: <span className="num">{data.usage.seats_used}/{data.current.seat_limit ?? "∞"}</span>
                {" "}· Hubs: <span className="num">{data.usage.warehouses_used}/{data.current.warehouse_limit ?? "∞"}</span>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setCycle("monthly")} className={`btn min-h-[32px] px-2.5 text-xs ${cycle === "monthly" ? "border-ok text-ok" : "text-muted"}`}>Monthly</button>
            <button type="button" onClick={() => setCycle("annual")} className={`btn min-h-[32px] px-2.5 text-xs ${cycle === "annual" ? "border-ok text-ok" : "text-muted"}`}>Annual (2 mo free)</button>
            <button type="button" className="btn px-2.5" onClick={onClose} aria-label="Close"><X size={16} /></button>
          </div>
        </div>

        {error && <p role="alert" className="text-sm text-crit">{error}</p>}

        {sandboxOrder && (
          <div className="rounded-xl border border-ok/50 bg-field p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2 text-sm font-bold text-ok"><ShieldCheck size={16} /> Payment Gateway Test Checkout</p>
              <span className="num text-xs text-muted">Order: {sandboxOrder.order_id}</span>
            </div>
            <p className="text-xs text-muted">
              Plan: <span className="font-semibold text-ink">{sandboxOrder.tier_name}</span> ({sandboxOrder.billing_cycle}) · Amount:{" "}
              <span className="num font-bold text-ink">₹{sandboxOrder.amount_inr.toLocaleString("en-IN")}</span>
            </p>
            <div className="flex gap-2">
              <button type="button" disabled={!!busyTier} onClick={confirmSandboxPay} className="btn border-ok text-ok text-xs">
                <CreditCard size={14} /> {busyTier ? "Verifying..." : "Simulate Successful Payment & Activate"}
              </button>
              <button type="button" onClick={() => setSandboxOrder(null)} className="btn text-xs">Cancel</button>
            </div>
          </div>
        )}

        {data && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.tiers.map((t) => {
              const isCurrent = t.tier === data.current.tier;
              const price = cycle === "annual" ? t.price_annual : t.price_monthly;
              return (
                <div key={t.tier} className={`rounded-xl border p-4 flex flex-col justify-between space-y-3 ${isCurrent ? "border-ok bg-field" : "border-line bg-panel"}`}>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] uppercase text-muted">{t.tier.replace("_", " ")}</span>
                      {isCurrent && <span className="rounded bg-ok/20 px-1.5 py-0.5 text-[10px] font-bold text-ok">ACTIVE</span>}
                    </div>
                    <h3 className="font-bold">{t.name}</h3>
                    <p className="num text-xl font-bold">₹{price.toLocaleString("en-IN")}<span className="text-xs font-normal text-muted">/{cycle === "annual" ? "yr" : "mo"}</span></p>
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
                    onClick={() => startCheckout(t.tier)}
                    className={`btn w-full text-xs ${isCurrent ? "border-ok text-ok opacity-80" : "border-ok/60 hover:border-ok text-ink"}`}
                  >
                    {isCurrent ? "Current Plan" : busyTier === t.tier ? "Opening..." : (
                      <><Lock size={12} className="opacity-70" /> Pay ₹{price.toLocaleString("en-IN")}</>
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
