export type Role = "gate" | "supervisor" | "manager" | "owner" | "cashier";
export type TxnType = "IN" | "OUT" | "DAMAGE" | "ADJUSTMENT" | "TRANSFER_OUT" | "TRANSFER_IN" | "SALE" | "RETURN";
export type LocationType = "warehouse" | "store";
export type PaymentMode = "CASH" | "UPI" | "CARD" | "SPLIT";
export type SinglePaymentMode = "CASH" | "UPI" | "CARD";
export type RefundMode = "CASH" | "UPI" | "CARD" | "EXCHANGE";
export type SaleStatus = "COMPLETED" | "PARTIAL_RETURN" | "RETURNED" | "CANCELLED";
export type TransferStatus = "DISPATCHED" | "PARTIAL" | "RECEIVED" | "CANCELLED" | "REJECTED";
export type Unit = "kg" | "box" | "piece" | "litre";

export const ROLE_HOME: Record<Role, string> = { gate: "/gate", supervisor: "/supervisor", manager: "/manager", owner: "/owner", cashier: "/pos" };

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
