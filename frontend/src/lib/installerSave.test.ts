import { expect, test, vi } from "vitest";
import { acceptInstallerChannel, hasInstallerSave, saveInInstaller } from "./installerSave";
import { useDocumentsStore } from "../store/documentsStore";
import { useProjectStore } from "../store/projectStore";

test("the file identity follows the project across tab switches", () => {
  const tabs = useDocumentsStore.getState();
  const first = tabs.newTab();
  const id = useProjectStore.getState().installerDocumentId;
  expect(id).toBeTruthy();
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
    port2.onmessage = ({ data, ports }) => {
      ports[0]!.postMessage({ name: data.saveAs ? null : data.suggested });
      ports[0]!.close();
    };
    expect(await saveInInstaller("1", "test.ifcenergy", "{}", true)).toBeNull();
    expect(await saveInInstaller("1", "test.ifcenergy", "{}", false)).toBe("test.ifcenergy");
  } finally {
    port1.close();
    port2.close();
    vi.unstubAllGlobals();
  }
});
