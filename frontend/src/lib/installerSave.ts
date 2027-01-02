import type { Elsewhere } from "../openaec-kit/file";
import { newId } from "../openaec-kit/ids";

// The Installer hands a private channel to its Heatloss frame after load.
// No local path, access token or project content travels via window.broadcast.
let canOpen = false;
let formats: string[] = [];
let channel: MessagePort | undefined;

export function acceptInstallerChannel(event: MessageEvent) {
  if (window.parent === window || event.source !== window.parent ||
      !["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"].includes(event.origin) ||
      event.data?.type !== "openaec.heatloss.save.v1" || !event.ports[0]) return;
  if (channel !== event.ports[0]) channel?.close();
  channel = event.ports[0];
  canOpen = event.data.open === true;
  formats = Array.isArray(event.data.formats) ? event.data.formats : [];
}

if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("message", acceptInstallerChannel);
}

export function hasInstallerSave() {
  return !!channel;
}

/** The kinds of this app that the Installer takes, the one for a new project first. An Installer up to 2026.53.1 does not say
 * so, and refuses an `.ifcx`. */
export function installerKinds(ours: string[]): string[] {
  const both = formats.filter((kind) => ours.includes(kind));
  return both.length ? both : ["ifcenergy", "json"];
}

/** null means the native dialog was cancelled. Never download a duplicate. */
export function saveInInstaller(id: string, suggested: string, json: string, saveAs: boolean) {
  return new Promise<string | null>((resolve, reject) => {
    if (!channel) return reject(new Error("Geen verbinding met de Installer."));
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => {
      port1.close();
      if (data?.error) reject(new Error(data.error));
      else if (data?.name === null || typeof data?.name === "string") resolve(data.name);
      else reject(new Error("Ongeldig antwoord van de Installer."));
    };
    channel.postMessage({ id, suggested, json, saveAs }, [port2]);
  });
}

async function openFile() {
  const file = await openInInstaller();
  return file && { path: `${file.id}/${file.name}`, text: file.json };
}

/**
 * The files of the Installer for the session. It knows a file by an id, so the path here is that id with the name: two files
 * with the same name stay two files. A path without one is new, and then the Installer asks for a place. Only a UUID is an
 * id: the name of a project can have a `/` too ("Kerkstraat 12/14"), and the Installer refuses that in the name of a file.
 */
export const installerFiles: Elsewhere = {
  open: (kinds) => (hasInstallerOpen() && kinds.includes("ifcenergy") ? openFile() : undefined),
  async write(path, text) {
    const known = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/(.*)$/i.exec(path);
    const id = known?.[1] ?? newId();
    const name = await saveInInstaller(id, known?.[2] ?? path.replace(/[\\/:]/g, "-"), text, !known);
    return name && `${id}/${name}`;
  },
};

export function hasInstallerOpen() {
  return canOpen && !!channel;
}

export interface OpenedProject {
  id: string;
  name: string;
  json: string;
}

export function openInInstaller() {
  return new Promise<OpenedProject | null>((resolve, reject) => {
    if (!channel || !canOpen) return reject(new Error("Openen niet beschikbaar."));
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => {
      port1.close();
      const file = data?.opened;
      if (data?.error) reject(new Error(data.error));
      else if (file === null || (typeof file?.id === "string" &&
        typeof file.name === "string" && typeof file.json === "string")) resolve(file);
      else reject(new Error("Ongeldig antwoord van de Installer."));
    };
    channel.postMessage({ action: "open" }, [port2]);
  });
}
