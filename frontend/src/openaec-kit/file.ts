// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// The files of the app: through the backend (src-tauri/src/openaec_agent.rs), or as a download in the browser version.
// Either way saving changes only what the person changed (crate openaec-file, docs/ifcx.md). The text of a file goes
// through the app as text: a number in JavaScript loses digits. A file that is not text is `data:;base64,…`.
import type { By } from "./session";

export const inApp = "__TAURI_INTERNALS__" in globalThis;

/** The file a document came from (openaec_file::Opened): its text, and what the tool made of it right then. */
export interface Opened {
  path: string;
  text: string;
  base: string;
}

const invoke = async <T>(command: string, params: Record<string, unknown>): Promise<T> => (await import("@tauri-apps/api/core")).invoke<T>(command, params);

const BINARY = "data:;base64,";
const toBase64 = (data: Uint8Array) => {
  let out = "";
  for (let i = 0; i < data.length; i += 0x8000) out += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(out);
};
const fromBase64 = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
const toBytes = (text: string) => (text.startsWith(BINARY) ? fromBase64(text.slice(BINARY.length)) : new TextEncoder().encode(text));
const toText = (data: Uint8Array) => {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    return BINARY + toBase64(data);
  }
};

/** What the person picked in the browser, by name. */
const picked = new Map<string, Uint8Array>();
export const downloaded = (name: string) => (picked.has(name) ? toText(picked.get(name)!) : undefined);

function pick(kinds: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const field = Object.assign(document.createElement("input"), { type: "file", accept: kinds.map((k) => `.${k}`).join() });
    field.onchange = async () => {
      const file = field.files?.[0];
      if (!file) return resolve(null);
      picked.set(file.name, new Uint8Array(await file.arrayBuffer()));
      resolve(file.name);
    };
    field.oncancel = () => resolve(null);
    field.click();
  });
}

function download(name: string, data: Uint8Array) {
  const url = URL.createObjectURL(new Blob([data as BlobPart]));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Let the person choose a file. `own` is the one the document has. */
export async function chooseFile(what: "open" | "save", kinds: string[], name: string, own?: string | null): Promise<string | null> {
  if (!inApp) return what === "open" ? pick(kinds) : `${name}.${kinds[0]}`;
  const { open, save } = await import("@tauri-apps/plugin-dialog");
  const filters = what === "open" ? [{ name: kinds.map((k) => `.${k}`).join(" "), extensions: kinds }] : kinds.map((k) => ({ name: `.${k}`, extensions: [k] }));
  if (what === "open") return (await open({ multiple: false, directory: false, filters })) as string | null;
  const chosen = await save({ defaultPath: own ? own.replace(/\.[^./\\]+$/, `.${kinds[0]}`) : `${name}.${kinds[0]}`, filters });
  return chosen && (/\.[^./\\]+$/.test(chosen) ? chosen : `${chosen}.${kinds[0]}`);
}

export async function readDocument(path: string, by: By): Promise<string> {
  return invoke<string>("document_read", { path, assistant: by === "assistant" });
}

interface Save {
  path: string;
  opened: Opened | null;
  ours: string;
  separate: string[];
  overwrite: boolean;
  by: By;
}

export async function saveDocument({ path, opened, ours, separate, overwrite, by }: Save): Promise<{ path: string; opened: Opened; merged: boolean }> {
  if (inApp) return invoke("document_save", { path, opened, ours, separate, overwrite, assistant: by === "assistant" });
  // A download is a new file, with everything that was in the opened one.
  const same = opened && /\.ifcx$/i.test(opened.path) && /\.ifcx$/i.test(path);
  const text = same ? await merged(opened, ours, separate) : ours;
  download(path, toBytes(text));
  return { path, opened: { path, text, base: ours }, merged: false };
}

export async function readBytes(path: string, assistant: boolean): Promise<Uint8Array> {
  const here = picked.get(path);
  return here ?? fromBase64(await invoke<string>("host_read", { path, assistant }));
}

export async function writeBytes(path: string, kind: string, data: Uint8Array, overwrite: boolean, assistant: boolean): Promise<string> {
  if (inApp) return invoke<string>("host_write", { path, kind, data: toBase64(data), overwrite, assistant });
  download(path, data);
  return path;
}

type Saver = { memory: WebAssembly.Memory; openaec_file_alloc(size: number): number; openaec_file_merged(at: number, size: number): number };
let saver: Promise<Saver> | undefined;

/** openaec_file::merged, as WebAssembly (openaec-file.wasm next to this file). */
async function merged({ text, base }: Opened, ours: string, separate: string[]): Promise<string> {
  saver ??= fetch(new URL("./openaec-file.wasm", import.meta.url))
    .then((file) => file.arrayBuffer())
    .then(async (code) => (await WebAssembly.instantiate(code)).instance.exports as unknown as Saver);
  const { memory, openaec_file_alloc, openaec_file_merged } = await saver;
  const asked = new TextEncoder().encode(JSON.stringify({ text, base, ours, separate }));
  const at = openaec_file_alloc(asked.length);
  new Uint8Array(memory.buffer).set(asked, at);
  const answer = openaec_file_merged(at, asked.length);
  const size = new DataView(memory.buffer).getUint32(answer, true);
  const said = new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(memory.buffer, answer + 5, size - 1));
  if (new Uint8Array(memory.buffer)[answer + 4]) throw new Error(said);
  return said;
}
