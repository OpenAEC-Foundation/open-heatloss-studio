// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// The files a command of the module reads and writes: `await host.writeText(path, "csv", text)`. Without a window the
// program gives them (openaec_session::js); here the backend does, or the browser with a download. An assistant only gets
// to the folders the person chose.
interface Files {
  readText(path: string): string | Promise<string>;
  readBytes(path: string): Uint8Array | Promise<Uint8Array>;
  /** `kind` is the extension it has to have, without a dot. They give the path. */
  writeText(path: string, kind: string, text: string, overwrite?: boolean): string | Promise<string>;
  writeBytes(path: string, kind: string, data: Uint8Array, overwrite?: boolean): string | Promise<string>;
  /** Ask the part of the tool that is in Rust (`call` in src-tauri/src/tool.rs), such as its calculation. */
  call<T>(name: string, input?: unknown): T | Promise<T>;
}

let assistant = false;
let replace = false;

/** Do this for a person or an assistant. */
export async function as<T>(by: "person" | "assistant", overwrite: boolean, work: () => Promise<T>): Promise<T> {
  [assistant, replace] = [by === "assistant", overwrite];
  try {
    return await work();
  } finally {
    [assistant, replace] = [false, false];
  }
}

type Call = (name: string, input: unknown) => Promise<unknown>;
let inBrowser: Call = async (name) => {
  throw new Error(`${name} does not work in the browser yet.`);
};
/** How the browser version does `host.call`, for example with the same Rust as WebAssembly. */
export const callInBrowser = (call: Call) => void (inBrowser = call);

const inWindow: Files = {
  call: async <T,>(name: string, input: unknown = null) => {
    if (!("__TAURI_INTERNALS__" in globalThis)) return (await inBrowser(name, input)) as T;
    const { invoke } = await import("@tauri-apps/api/core");
    return JSON.parse(await invoke<string>("host_call", { name, input: JSON.stringify(input) })) as T;
  },
  readText: async (path) => new TextDecoder().decode(await inWindow.readBytes(path)),
  readBytes: async (path) => (await import("./file")).readBytes(path, assistant),
  writeText: (path, kind, text, overwrite) => inWindow.writeBytes(path, kind, new TextEncoder().encode(text), overwrite),
  writeBytes: async (path, kind, data, overwrite = false) => (await import("./file")).writeBytes(path, kind, data, overwrite || replace, assistant),
};

export const host: Files = (globalThis as { openaecHost?: Files }).openaecHost ?? inWindow;
