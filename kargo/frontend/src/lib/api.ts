import { createClient } from "./supabase/client";

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export const TZ = "Asia/Kolkata";
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });
export const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: TZ, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
export const qty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 2 });

export function query(params: Record<string, string | number | boolean | undefined>) {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== "") q.set(k, String(v)); });
  const s = q.toString();
  return s ? `?${s}` : "";
}

async function request(path: string, init: RequestInit = {}) {
  const { data } = await createClient().auth.getSession();
  const base = process.env.NEXT_PUBLIC_API_URL ?? "";
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const d = body?.detail;
    const msg = typeof d === "string" ? d : Array.isArray(d) ? d.map((e) => e.msg).join("; ") : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }
  return res;
}

export const api = {
  get: async <T>(path: string): Promise<T> => (await request(path)).json(),
  post: async <T>(path: string, body: unknown): Promise<T> => (await request(path, { method: "POST", body: JSON.stringify(body) })).json(),
  put: async <T>(path: string, body: unknown): Promise<T> => (await request(path, { method: "PUT", body: JSON.stringify(body) })).json(),
  patch: async <T>(path: string, body: unknown): Promise<T> => (await request(path, { method: "PATCH", body: JSON.stringify(body) })).json(),
  del: async <T = void>(path: string, body?: unknown): Promise<T> => {
    const res = await request(path, { method: "DELETE", ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  },
  async download(path: string, filename: string) {
    const url = URL.createObjectURL(await (await request(path)).blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    a.click();
    URL.revokeObjectURL(url);
  },
};
