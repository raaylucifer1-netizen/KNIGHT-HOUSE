import type { TxnInput } from "@/types/wms";
import { api, ApiError } from "./api";

export interface Queued { userId: string; txn: TxnInput; error?: string }
const KEY = "wos.queue.v1";
export const QUEUE_EVENT = "wos:queue";
export const SYNCED_EVENT = "wos:synced";

const read = (): Queued[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; }
};
const write = (items: Queued[]) => {
  localStorage.setItem(KEY, JSON.stringify(items));
  window.dispatchEvent(new Event(QUEUE_EVENT));
};
export const queued = (userId: string) => read().filter((q) => q.userId === userId);
export const discard = (id: string) => write(read().filter((q) => q.txn.client_txn_id !== id));

const retryable = (e: unknown) => !(e instanceof ApiError) || e.status >= 500 || e.status === 401;

/** Sends immediately; stores locally if the server is unreachable. Rejections throw. */
export async function submitTxn(userId: string, txn: TxnInput): Promise<"sent" | "queued"> {
  try {
    await api.post("/api/stock/transaction", txn);
    window.dispatchEvent(new Event(SYNCED_EVENT));
    return "sent";
  } catch (e) {
    if (!retryable(e)) throw e;
    write([...read(), { userId, txn }]);
    return "queued";
  }
}

let flushing = false;
export async function flush(userId: string) {
  if (flushing) return;
  flushing = true;
  try {
    for (const item of queued(userId).filter((q) => !q.error)) {
      try {
        await api.post("/api/stock/transaction", item.txn);
        discard(item.txn.client_txn_id);
        window.dispatchEvent(new Event(SYNCED_EVENT));
      } catch (e) {
        if (retryable(e)) break; // keep order, try again later
        write(read().map((q) => q.txn.client_txn_id === item.txn.client_txn_id ? { ...q, error: (e as Error).message } : q));
      }
    }
  } finally {
    flushing = false;
  }
}
