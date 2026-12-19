"use client";
import { Printer, Receipt, Search, ShoppingBag, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, query, qty, stamp } from "@/lib/api";
import type { CustomerProfile, SaleInvoice } from "@/types/wms";

export default function CustomerDirectoryPanel({
  onSelectForBilling,
  onPrintReceipt,
}: {
  onSelectForBilling: (customer: CustomerProfile) => void;
  onPrintReceipt: (inv: SaleInvoice) => void;
}) {
  const [customers, setCustomers] = useState<CustomerProfile[]>([]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<CustomerProfile | null>(null);
  const [bills, setBills] = useState<SaleInvoice[]>([]);
  const [loadingBills, setLoadingBills] = useState(false);
  const [error, setError] = useState("");

  const loadCustomers = useCallback(() => {
    api.get<CustomerProfile[]>(`/api/pos/customers${query({ search: search.trim() || undefined, limit: 100 })}`)
      .then((res) => { setCustomers(res); setError(""); })
      .catch((e) => setError(e.message));
  }, [search]);

  useEffect(() => {
    const t = setTimeout(loadCustomers, 200);
    return () => clearTimeout(t);
  }, [loadCustomers]);

  function openCustomer(c: CustomerProfile) {
    setSelected(c);
    setLoadingBills(true);
    api.get<{ customer: CustomerProfile; bills: SaleInvoice[] }>(`/api/pos/customers/${c.id}/bills`)
      .then((res) => { setSelected(res.customer); setBills(res.bills); })
      .catch((e) => setError(e.message))
      .finally(() => setLoadingBills(false));
  }

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <section className="panel space-y-3 p-4 lg:col-span-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted">
          <Users size={15} className="text-ok" /> Customer Directory ({customers.length})
        </div>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            className="input pl-8"
            placeholder="Search by phone or name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {error && <p role="alert" className="text-xs text-crit">{error}</p>}
        <ul className="max-h-[520px] divide-y divide-line overflow-y-auto">
          {customers.map((c) => {
            const active = selected?.id === c.id;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => openCustomer(c)}
                  className={`flex w-full items-center justify-between px-2 py-2.5 text-left transition-colors ${active ? "bg-field" : "hover:bg-field/60"}`}
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate text-sm font-semibold">{c.name || "Unnamed Customer"}</p>
                    <p className="num text-xs text-muted">{c.phone} · {c.visits_count} visit{c.visits_count === 1 ? "" : "s"}</p>
                  </div>
                  <div className="text-right">
                    <p className="num text-sm font-bold text-ok">₹{qty(c.total_spent)}</p>
                    <p className="num text-[10px] text-muted">{c.last_visit_at ? stamp(c.last_visit_at) : "—"}</p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
        {!customers.length && <p className="py-6 text-center text-sm text-muted">No customers found.</p>}
      </section>

      <section className="panel space-y-3 p-4 lg:col-span-3">
        {!selected ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-muted">
            <Receipt size={28} />
            <p className="text-sm">Select a customer to view full purchase history.</p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div>
                <h3 className="text-base font-bold">{selected.name || "Unnamed Customer"}</h3>
                <p className="num text-xs text-muted">
                  {selected.phone} · {selected.visits_count} visits · Total Spent ₹{qty(selected.total_spent)}
                </p>
              </div>
              <button type="button" className="btn border-ok text-ok" onClick={() => onSelectForBilling(selected)}>
                <ShoppingBag size={14} /> Start Bill
              </button>
            </div>

            {loadingBills ? (
              <p className="py-6 text-center text-sm text-muted">Loading bills...</p>
            ) : !bills.length ? (
              <p className="py-6 text-center text-sm text-muted">No bills found for this customer.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr>{["Date", "Invoice", "Items", "Status", "Total", "Receipt"].map((h) => <th key={h} className="th">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {bills.map((b) => (
                      <tr key={b.id} className="hover:bg-field">
                        <td className="td num text-xs text-muted">{stamp(b.created_at)}</td>
                        <td className="td num font-semibold">{b.invoice_no}</td>
                        <td className="td text-xs text-muted">{b.sales_items?.map((i) => `${i.materials.name} ×${i.quantity}`).join(", ")}</td>
                        <td className="td num text-[11px]">
                          <span className={b.status === "CANCELLED" ? "text-crit" : b.status === "RETURNED" || b.status === "PARTIAL_RETURN" ? "text-warn" : "text-ok"}>
                            {b.status ?? "COMPLETED"}
                          </span>
                        </td>
                        <td className="td num font-bold text-ok">₹{qty(b.total_amount)}</td>
                        <td className="td">
                          <button type="button" className="btn min-h-[30px] px-2 text-xs" onClick={() => onPrintReceipt(b)}>
                            <Printer size={12} /> View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
