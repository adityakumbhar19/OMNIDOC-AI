import { ENDPOINTS } from "./endpoints";
const BASE = import.meta.env.VITE_API_BASE_URL ?? "";
const KEY = "docinsight_token";
let token = sessionStorage.getItem(KEY) ?? localStorage.getItem(KEY) ?? "";
export const getToken = () => token;
export function setToken(t: string, remember = false) {
  token = t; sessionStorage.removeItem(KEY); localStorage.removeItem(KEY);
  if (t) (remember ? localStorage : sessionStorage).setItem(KEY, t);
}
export const url = (key: keyof typeof ENDPOINTS, id = "") => BASE + ENDPOINTS[key].replace(":id", encodeURIComponent(id));
export function failure(status: number, body: any): string {
  const d = body?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => x.msg).join(" ");
  if (status === 401) return "Your session has expired. Sign in again.";
  if (status === 403) return "You don't have access to this.";
  if (status === 404) return "Not found.";
  return status >= 500 ? "The server had a problem. Try again." : "The request failed.";
}
export async function request(target: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");
  let r: Response;
  try { r = await fetch(target, { ...init, headers }); }
  catch (e) { if ((e as Error).name === "AbortError") throw e; throw new Error("Can't reach the server. Check your connection."); }
  if (r.ok) return r;
  const body = await r.json().catch(() => null);
  if (r.status === 401 && token) window.dispatchEvent(new Event("signed-out"));
  throw new Error(failure(r.status, body));
}
export const json = <T,>(target: string, method = "GET", body?: unknown): Promise<T> =>
  request(target, { method, body: body === undefined ? undefined : JSON.stringify(body) })
    .then((r) => (r.status === 204 ? undefined : r.json()) as T);
