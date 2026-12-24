// From OpenAEC-Blueprint; scripts/take_over.py there replaces it. Do not change it here.
// AI assistants and scripts in the open app. The backend (src-tauri/src/openaec_agent.rs) lets them in and sends each command
// here; it is carried out like a click on the button. Also what the window "Verbinden met AI" needs.
import { inApp } from "./file";
import { execute, onCommand, type Params } from "./session";

const invoke = async <T>(command: string, params?: Record<string, unknown>): Promise<T> => (await import("@tauri-apps/api/core")).invoke<T>(command, params);

interface Asked {
  ticket: number;
  command: string;
  params: Params | null;
}

let last: Promise<unknown> = Promise.resolve();

async function obey({ ticket, command, params }: Asked) {
  try {
    await invoke("agent_reply", { ticket, ok: await execute(command, params ?? {}, "assistant"), error: null });
  } catch (error) {
    await invoke("agent_reply", { ticket, ok: null, error: String(error instanceof Error ? error.message : error) });
  }
}

/** Listen to assistants, once the session started; returns the function that stops it. Nothing happens in a browser. */
export async function startAgent(): Promise<() => void> {
  if (!inApp) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  const ends = [
    onCommand("app.folders", () => invoke("agent_folders")),
    onCommand("app.screenshot", screenshot),
    await listen<Asked>("agent-command", ({ payload }) => {
      last = last.then(() => obey(payload)).catch(() => {});
    }),
  ];
  await invoke("agent_start").catch((error) => console.warn("The link for AI assistants did not start:", error));
  return () => ends.forEach((end) => end());
}

async function screenshot(params: Params) {
  const { default: draw } = await import("html2canvas");
  const canvas = await draw(document.body, { logging: false });
  const data = canvas.toDataURL("image/png").split(",")[1] ?? "";
  const path = params.path ? await invoke<string>("host_write", { path: params.path, kind: "png", data, overwrite: params.overwrite === true, assistant: true }) : null;
  return { path, width: canvas.width, height: canvas.height, image: { data, mediaType: "image/png" } };
}

/** What the person chose about assistants (openaec_command::link::Settings). An empty folder is Documents. */
export interface AgentSettings {
  allow: boolean;
  whenAppClosed: "launch" | "headless" | "error";
  readFolder: string;
  writeFolder: string;
}

export interface AgentInfo {
  settings: AgentSettings;
  /** The OpenAEC launcher decided this: show it, and let nobody change it here. */
  launcher: boolean;
  /** The line for an assistant that connects itself, and the block for the settings of a client. The window shows the first
   * in a sentence to copy: "Koppel jezelf aan Open Stair Studio. Voer dit uit: …". */
  connect: string;
  json: string;
}

export const agentInfo = () => invoke<AgentInfo>("agent_info");
export const agentSettings = (settings: AgentSettings) => invoke<void>("agent_settings", { settings });
