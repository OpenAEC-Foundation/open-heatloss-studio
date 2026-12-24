/**
 * What the module asks of Rust (`host.call`, src-tauri/src/tool.rs), in the version in a browser: the API of the server does it.
 */
import { API_PREFIX } from "./constants";

const CALLS: Record<string, { path: string; body?: (input: unknown) => unknown }> = {
  calculate: { path: "/calculate" },
  calculate_v2: { path: "/calculate_v2" },
  simplified_cooling: { path: "/cooling/simplified" },
  tojuli_calculate: { path: "/tojuli/calculate" },
  compute_beng: { path: "/beng/calculate" },
  import_uniec3: { path: "/beng/import-uniec3", body: (input) => ({ file_base64: input }) },
};

/** The server says that the project is not complete enough to calculate. */
export class IncompleteError extends Error {}

/** The same, also from Rust in the app, which only gives a message: the BENG calculation misses input. */
export const isIncomplete = (error: unknown) =>
  error instanceof IncompleteError || (error instanceof Error && /invoerblok|rekenzone|gebruiksoppervlak/i.test(error.message));

export async function browserCall(name: string, input: unknown): Promise<unknown> {
  const call = CALLS[name];
  if (!call) throw new Error(`${name} werkt alleen in de desktop-app.`);
  const res = await fetch(API_PREFIX + call.path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(call.body ? call.body(input) : input),
  });
  if (res.ok) return res.json();
  const { detail } = (await res.json().catch(() => ({}))) as { detail?: string };
  const message = detail ?? `HTTP ${res.status} ${res.statusText}`.trim();
  throw res.status === 422 ? new IncompleteError(message) : new Error(message);
}
