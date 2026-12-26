/**
 * What the module asks of Rust (`host.call`, src-tauri/src/tool.rs), in the version in a browser: the API of the server does it.
 */
import { getBearerToken } from "./authHeader";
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

const base64Of = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ""));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Een PDF van de server. Die van een constructie maakt de browser zelf, dus daarvoor hoeft niemand ingelogd te zijn. */
async function reportPdf(report: Record<string, unknown>): Promise<string> {
  if ((report.metadata as { engine?: string } | undefined)?.engine === "rc-calculator") return base64Of((await import("./rcPdf")).createRcPdf(report));
  const token = await getBearerToken();
  const res = await fetch(`${API_PREFIX}/report/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(report),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail: string | undefined;
    try {
      detail = (JSON.parse(text) as { detail?: string }).detail ?? `Rapport generatie mislukt (${res.status})`;
    } catch {
      detail = text || res.statusText || `HTTP ${res.status}`;
    }
    throw new Error(detail);
  }
  if (!(res.headers.get("content-type") ?? "").includes("application/pdf")) throw new Error("Server retourneerde geen PDF — controleer de backend configuratie.");
  return base64Of(await res.blob());
}

/** Een SVG met een breedte en een hoogte als PNG op wit, `scale` keer zo groot. */
async function svgPng({ svg, scale }: { svg: string; scale: number }) {
  const size = (name: string) => Number(new RegExp(`<svg[^>]*\\s${name}="(\\d+(?:\\.\\d+)?)"`).exec(svg)?.[1]);
  const [widthPx, heightPx] = [size("width"), size("height")].map((side) => Math.max(1, Math.round(side * scale))) as [number, number];
  if (!Number.isFinite(widthPx + heightPx)) throw new Error("SVG zonder width/height attributen kan niet worden gerasterized");
  // Een blob: een data-URL is voor grote SVG's niet betrouwbaar.
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: widthPx, height: heightPx });
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context niet beschikbaar");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, widthPx, heightPx);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);
    return { data: canvas.toDataURL("image/png").replace(/^[^,]*,/, ""), widthPx, heightPx };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** De bibliotheek van de gebruiker staat in de browser waar eerdere versies hem ook hadden. */
const LIBRARY = { materials: "isso51-materials", catalogue: "isso51-catalogue" };
export function readStoredLibrary(): Record<string, unknown> | null {
  const kept = Object.entries(LIBRARY).flatMap(([part, key]) => {
    const text = localStorage.getItem(key);
    return text === null ? [] : [[part, (JSON.parse(text) as { state?: unknown }).state]];
  });
  return kept.length ? Object.fromEntries(kept) : null;
}
function writeStoredLibrary(library: Record<string, unknown>): null {
  for (const [part, key] of Object.entries(LIBRARY)) localStorage.setItem(key, JSON.stringify({ state: library[part], version: 1 }));
  return null;
}

/** Wat de browser zelf doet. */
const OWN: Record<string, (input: never) => unknown> = {
  report_pdf: reportPdf,
  svg_png: svgPng,
  library_read: readStoredLibrary,
  library_write: writeStoredLibrary,
  get_schema: async (name: string) => {
    const res = await fetch(`${API_PREFIX}/schemas/${name}`, { credentials: "include" });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
    return res.json();
  },
};

export async function browserCall(name: string, input: unknown): Promise<unknown> {
  if (OWN[name]) return OWN[name](input as never);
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
