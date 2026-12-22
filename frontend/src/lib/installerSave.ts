// The Installer hands a private channel to its Heatloss frame after load.
// No local path, access token or project content travels via window.broadcast.
let channel: MessagePort | undefined;

export function acceptInstallerChannel(event: MessageEvent) {
  if (window.parent === window || event.source !== window.parent ||
      !["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"].includes(event.origin) ||
      event.data?.type !== "openaec.heatloss.save.v1" || !event.ports[0]) return;
  channel?.close();
  channel = event.ports[0];
}

if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("message", acceptInstallerChannel);
}

export function hasInstallerSave() {
  return !!channel;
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
