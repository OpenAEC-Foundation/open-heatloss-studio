import { expect, test, vi } from "vitest";
import { acceptInstallerChannel, hasInstallerSave, saveInInstaller, hasInstallerOpen, openInInstaller } from "./installerSave";
import { useDocumentsStore } from "../store/documentsStore";
import { useProjectStore, partializeProjectStore, mergePersistedProjectStore } from "../store/projectStore";

test("the file identity follows the project across tab switches", () => {
  const tabs = useDocumentsStore.getState();
  const first = tabs.newTab();
  const id = useProjectStore.getState().installerDocumentId;
  expect(id).toBeTruthy();
  const saved = JSON.parse(JSON.stringify(partializeProjectStore(useProjectStore.getState())));
  expect(mergePersistedProjectStore(saved, { ...useProjectStore.getState(),
    installerDocumentId: "fresh" }).installerDocumentId).toBe(id);
  tabs.newTab();
  expect(useProjectStore.getState().installerDocumentId).not.toBe(id);
  tabs.switchTab(first);
  expect(useProjectStore.getState().installerDocumentId).toBe(id);
});

test("only the Installer parent can handle saves, including cancellation", async () => {
  const parent = {};
  vi.stubGlobal("window", { parent });
  const { port1, port2 } = new MessageChannel();
  try {
    const event = { data: { type: "openaec.heatloss.save.v1" }, source: parent,
      ports: [port1], origin: "http://tauri.localhost" };
    acceptInstallerChannel({ ...event, origin: "https://example.com" } as MessageEvent);
    acceptInstallerChannel({ ...event, source: {} } as MessageEvent);
    expect(hasInstallerSave()).toBe(false);
    acceptInstallerChannel(event as MessageEvent);
    expect(hasInstallerOpen()).toBe(false);
    acceptInstallerChannel({ ...event, data: { ...event.data, open: true } } as MessageEvent);
    expect(hasInstallerOpen()).toBe(true);
    port2.onmessage = ({ data, ports }) => {
      ports[0]!.postMessage(data.action === "open" ?
        { opened: { id: "native", name: "test.ifcenergy", json: "{}" } } : { name: data.saveAs ? null : data.suggested });
      ports[0]!.close();
    };
    expect((await openInInstaller())?.id).toBe("native");
    expect(await saveInInstaller("1", "test.ifcenergy", "{}", true)).toBeNull();
    expect(await saveInInstaller("1", "test.ifcenergy", "{}", false)).toBe("test.ifcenergy");
  } finally {
    port1.close();
    port2.close();
    vi.unstubAllGlobals();
  }
});
