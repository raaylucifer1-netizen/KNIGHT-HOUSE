import type { Material, PaymentMode, PaymentSplit, SaleInvoice } from "@/types/wms";
import { api, ApiError } from "./api";

export interface SalePayload {
  warehouse_id: string;
  client_txn_id: string;
  customer_name?: string;
  customer_phone?: string;
  payment_mode: PaymentMode;
  payment_splits?: PaymentSplit[];
  cash_tendered?: number;
  discount: number;
  extra_charges: number;
  items: { material_id: string; quantity: number; unit_price: number }[];
}

export interface QueuedSale {
  userId: string;
  createdAt: string;
  label: string;
  total: number;
  payload: SalePayload;
  error?: string;
}

export interface HeldBill {
  id: string;
  userId: string;
  storeId: string;
  heldAt: string;
  customerName: string;
  customerPhone: string;
  discount: string;
  extraCharges: string;
  paymentMode: PaymentMode;
  cart: { material: Material; quantity: number; unit_price: number }[];
  total: number;
}

const QUEUE_KEY = "wos.pos.queue.v1";
const HELD_KEY = "wos.pos.held.v1";
export const POS_QUEUE_EVENT = "wos:pos-queue";
export const POS_SYNCED_EVENT = "wos:pos-synced";

const readQueue = (): QueuedSale[] => {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]"); } catch { return []; }
};
const writeQueue = (items: QueuedSale[]) => {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  window.dispatchEvent(new Event(POS_QUEUE_EVENT));
};

export const queuedSales = (userId: string) => readQueue().filter((q) => q.userId === userId);
export const discardQueuedSale = (clientTxnId: string) =>
  writeQueue(readQueue().filter((q) => q.payload.client_txn_id !== clientTxnId));

const isRetryable = (e: unknown) => !(e instanceof ApiError) || e.status >= 500 || e.status === 401;

/** Submits a POS bill immediately; queues locally when offline/unreachable. */
export async function submitPosSale(
  userId: string,
  payload: SalePayload,
  total: number,
  label: string,
): Promise<{ status: "sent"; invoice: SaleInvoice } | { status: "queued" }> {
  try {
    const invoice = await api.post<SaleInvoice>("/api/pos/checkout", payload);
    window.dispatchEvent(new Event(POS_SYNCED_EVENT));
    return { status: "sent", invoice };
  } catch (e) {
    if (!isRetryable(e)) throw e;
    writeQueue([
      ...readQueue(),
      { userId, createdAt: new Date().toISOString(), label, total, payload },
    ]);
    return { status: "queued" };
  }
}

let flushingPos = false;
export async function flushPosQueue(userId: string): Promise<number> {
  if (flushingPos) return 0;
  flushingPos = true;
  let synced = 0;
  try {
    for (const item of queuedSales(userId).filter((q) => !q.error)) {
      try {
        await api.post<SaleInvoice>("/api/pos/checkout", item.payload);
        discardQueuedSale(item.payload.client_txn_id);
        synced += 1;
        window.dispatchEvent(new Event(POS_SYNCED_EVENT));
      } catch (e) {
        if (isRetryable(e)) break;
        writeQueue(
          readQueue().map((q) =>
            q.payload.client_txn_id === item.payload.client_txn_id
              ? { ...q, error: (e as Error).message }
              : q,
          ),
        );
      }
    }
  } finally {
    flushingPos = false;
  }
  return synced;
}

// --- Hold / Park Bill helpers ---
const readHeld = (): HeldBill[] => {
  try { return JSON.parse(localStorage.getItem(HELD_KEY) ?? "[]"); } catch { return []; }
};
const writeHeld = (items: HeldBill[]) => {
  localStorage.setItem(HELD_KEY, JSON.stringify(items));
};

export const listHeldBills = (userId: string, storeId: string) =>
  readHeld().filter((h) => h.userId === userId && h.storeId === storeId);

export const saveHeldBill = (bill: HeldBill) => {
  writeHeld([bill, ...readHeld()]);
};

export const removeHeldBill = (id: string) => {
  writeHeld(readHeld().filter((h) => h.id !== id));
};
