export type Role = "gate" | "supervisor" | "manager" | "owner" | "cashier";
export type TxnType = "IN" | "OUT" | "DAMAGE" | "ADJUSTMENT" | "TRANSFER_OUT" | "TRANSFER_IN" | "SALE";
export type LocationType = "warehouse" | "store";
export type PaymentMode = "CASH" | "UPI" | "CARD";
export type Unit = "kg" | "box" | "piece" | "litre";

export const ROLE_HOME: Record<Role, string> = { gate: "/gate", supervisor: "/supervisor", manager: "/manager", owner: "/owner", cashier: "/pos" };

export type SubscriptionTier = "free_trial" | "tier_1" | "tier_2" | "tier_3" | "tier_4";

export interface Profile {
  id: string;
  full_name: string;
  role: Role;
  warehouse_id: string | null;
  email?: string | null;
  employee_code?: string | null;
  subscription_tier?: SubscriptionTier;
  features?: Record<string, boolean>;
  seat_limit?: number | null;
  warehouse_limit?: number | null;
  labels_daily_limit?: number | null;
  trial_uses_used?: number;
  trial_uses_limit?: number | null;
}
export interface Warehouse { id: string; name: string; location: string; location_type?: LocationType }
export interface TransferRow {
  id: string; from_warehouse_id: string; to_warehouse_id: string; material_id: string; quantity: number;
  status: "DISPATCHED" | "RECEIVED"; challan_no: string | null; remarks: string | null;
  dispatched_at: string; received_at: string | null;
  materials: { sku_code: string; name: string; unit: Unit };
  from_wh: { name: string; location_type?: LocationType };
  to_wh: { name: string; location_type?: LocationType };
}
export interface Category { id: string; name: string }
export interface Material {
  id: string; sku_code: string; name: string; category: string; unit: Unit; min_stock_alert: number;
  barcode?: string | null; brand?: string | null; cost_price?: number | null; mrp?: number | null;
  selling_price?: number | null; gst_rate?: number; hsn_code?: string | null;
}
export interface BarcodeLookupResult {
  material: Material;
  stock: { warehouse_id: string; warehouse_name: string; available_qty: number; last_updated: string }[];
}
export interface StockRow {
  warehouse_id: string; warehouse_name: string; material_id: string; sku_code: string; name: string;
  category: string; unit: Unit; available_qty: number; min_stock_alert: number; is_low_stock: boolean; last_updated: string;
  barcode?: string | null; brand?: string | null; cost_price?: number | null; mrp?: number | null; selling_price?: number | null;
}
export interface LedgerRow {
  id: string; txn_type: TxnType; quantity: number; party_name: string | null; vehicle_no: string | null;
  challan_no: string | null; remarks: string | null; created_at: string;
  materials: { sku_code: string; name: string; unit: Unit };
  profiles: { full_name: string };
  warehouses: { name: string };
}
export interface LedgerPage { items: LedgerRow[]; total: number; page: number; page_size: number }
export interface SaleInvoice {
  id: string; invoice_no: string; warehouse_id: string; customer_id?: string | null;
  customer_name: string | null; customer_phone: string | null; payment_mode: PaymentMode;
  subtotal: number; discount: number; extra_charges?: number; taxable_amount?: number;
  cgst_amount?: number; sgst_amount?: number; total_amount: number; created_at: string;
  warehouses?: { name: string; location?: string }; profiles?: { full_name: string };
  sales_items?: {
    id: string; quantity: number; unit_price: number; mrp?: number; discount_amount?: number;
    gst_rate?: number; cgst_amount?: number; sgst_amount?: number; line_total: number;
    materials: { sku_code: string; name: string; unit: Unit; hsn_code?: string | null };
  }[];
}
export interface CustomerProfile {
  id: string; phone: string; name: string | null; visits_count: number; total_spent: number; last_visit_at: string | null;
}
export interface SalesResponse { items: SaleInvoice[]; today_revenue: number; today_bills: number; today_profit?: number }
export interface DeadStockRow {
  warehouse_id: string; warehouse_name: string; material_id: string; sku_code: string; name: string;
  unit: Unit; available_qty: number; last_out_at: string | null;
}
export interface TxnInput {
  client_txn_id: string; warehouse_id: string; material_id: string; txn_type: TxnType; quantity: number;
  party_name?: string; vehicle_no?: string; challan_no?: string; remarks?: string;
}
