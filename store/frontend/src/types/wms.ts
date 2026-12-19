export type Role = "gate" | "supervisor" | "manager" | "owner" | "cashier" | "admin" | "inventory_staff";
export type TxnType = "IN" | "OUT" | "DAMAGE" | "ADJUSTMENT" | "TRANSFER_OUT" | "TRANSFER_IN" | "SALE" | "RETURN";
export type LocationType = "warehouse" | "store";
export type PaymentMode = "CASH" | "UPI" | "CARD" | "SPLIT";
export type SinglePaymentMode = "CASH" | "UPI" | "CARD";
export type RefundMode = "CASH" | "UPI" | "CARD" | "EXCHANGE";
export type SaleStatus = "COMPLETED" | "PARTIAL_RETURN" | "RETURNED" | "CANCELLED";
export type TransferStatus = "DISPATCHED" | "PARTIAL" | "RECEIVED" | "CANCELLED" | "REJECTED";
export type StoreStatus = "ACTIVE" | "INACTIVE" | "SETUP";
export type DynamicFieldType = "text" | "number" | "date" | "select" | "boolean";
export type Unit = "kg" | "box" | "piece" | "litre";

export const ROLE_HOME: Record<Role, string> = {
  gate: "/gate",
  supervisor: "/supervisor",
  manager: "/manager",
  owner: "/owner",
  admin: "/owner",
  cashier: "/pos",
  inventory_staff: "/supervisor",
};

export interface Profile { id: string; full_name: string; role: Role; warehouse_id: string | null }
export interface Warehouse { id: string; name: string; location: string; location_type?: LocationType }

export interface TransferReceipt {
  id: string;
  received_qty: number;
  damaged_qty: number;
  remarks: string | null;
  received_at: string;
}

export interface TransferRow {
  id: string; from_warehouse_id: string; to_warehouse_id: string; material_id: string; quantity: number;
  received_qty?: number; damaged_qty?: number;
  status: TransferStatus; challan_no: string | null; remarks: string | null;
  cancel_reason?: string | null; cancelled_at?: string | null;
  dispatched_at: string; received_at: string | null;
  materials: { sku_code: string; name: string; unit: Unit };
  from_wh: { name: string; location_type?: LocationType };
  to_wh: { name: string; location_type?: LocationType };
  transfer_receipts?: TransferReceipt[];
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

export interface PaymentSplit {
  mode: SinglePaymentMode;
  amount: number;
}

export interface SaleItemRow {
  id: string;
  material_id?: string;
  quantity: number;
  returned_qty?: number;
  unit_price: number;
  mrp?: number;
  discount_amount?: number;
  gst_rate?: number;
  cgst_amount?: number;
  sgst_amount?: number;
  line_total: number;
  materials: { sku_code: string; name: string; unit: Unit; hsn_code?: string | null };
}

export interface SaleInvoice {
  id: string; invoice_no: string; warehouse_id: string; customer_id?: string | null;
  customer_name: string | null; customer_phone: string | null; payment_mode: PaymentMode;
  payment_splits?: PaymentSplit[];
  cash_tendered?: number | null;
  change_due?: number | null;
  status?: SaleStatus;
  refunded_amount?: number;
  cancel_reason?: string | null;
  cancelled_at?: string | null;
  subtotal: number; discount: number; extra_charges?: number; taxable_amount?: number;
  cgst_amount?: number; sgst_amount?: number; total_amount: number; created_at: string;
  warehouses?: { name: string; location?: string }; profiles?: { full_name: string };
  sales_items?: SaleItemRow[];
}

export interface SaleReturnRecord {
  id: string;
  return_no: string;
  invoice_id: string;
  warehouse_id: string;
  return_type: "RETURN" | "EXCHANGE" | "CANCEL";
  refund_mode: RefundMode;
  refund_amount: number;
  exchange_invoice_id?: string | null;
  reason: string | null;
  items: { sales_item_id: string; name: string; sku_code: string; quantity: number; unit_price: number; refund_amount: number }[];
  created_at: string;
  sales_invoices?: { invoice_no: string; customer_name: string | null; customer_phone: string | null };
  warehouses?: { name: string };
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

export interface DynamicFieldDef {
  key: string;
  label: string;
  type: DynamicFieldType;
  required: boolean;
  enabled: boolean;
  options: string[];
}

export interface BusinessCategory {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  default_fields: DynamicFieldDef[];
  default_preferences: Record<string, boolean | string | number>;
  is_system: boolean;
  is_active: boolean;
}

export interface StoreSettings {
  warehouse_id: string;
  owner_id?: string | null;
  organization_id?: string | null;
  currency_code: string;
  currency_symbol: string;
  tax_enabled: boolean;
  tax_inclusive: boolean;
  default_gst_rate: number;
  gst_number?: string | null;
  invoice_prefix: string;
  invoice_footer: string;
  show_gst_on_receipt: boolean;
  show_logo_on_receipt: boolean;
  auto_print_receipt: boolean;
  business_fields: DynamicFieldDef[];
  preferences: Record<string, boolean | string | number>;
  config_completed: boolean;
  updated_at?: string;
}

export interface StoreAuditLog {
  id: string;
  warehouse_id?: string | null;
  actor_name?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface StoreSummary {
  id: string;
  store_code?: string | null;
  name: string;
  location: string;
  location_type?: LocationType;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  logo_url?: string | null;
  status: StoreStatus;
  is_primary?: boolean;
  business_category_id?: string | null;
  business_category?: BusinessCategory | null;
  settings?: StoreSettings | null;
  total_products: number;
  stocked_products: number;
  low_stock_count: number;
  staff_count: number;
  config_completion_pct: number;
  config_status: "READY" | "PARTIAL" | "SETUP_REQUIRED";
  missing_config_items: string[];
  recent_audit_logs?: StoreAuditLog[];
}

export interface StoreStaffMember {
  id: string;
  full_name: string;
  email: string | null;
  employee_code?: string | null;
  role: Role;
  warehouse_id: string | null;
  last_sign_in_at?: string | null;
  warehouses?: { name: string; store_code?: string | null; location_type?: LocationType } | null;
}

export interface RoleMatrixResponse {
  current_role: Role;
  current_permissions: string[];
  roles: { role: Role; label: string; scope: string; permissions: string[] }[];
}
