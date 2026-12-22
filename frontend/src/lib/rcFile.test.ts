import { afterEach, expect, it, vi } from "vitest";
import { useModellerStore } from "../components/modeller/modellerStore";
import { useProjectStore } from "../store/projectStore";
import { exportIfcEnergy, openedProjectRoute, openProjectFile } from "./importExport";
import { saveLocalFile } from "./localFile";
import type { RcDraft } from "./rcDraft";
import { createRcPdf } from "./rcPdf";

const draft: RcDraft = {
  layers: [{ materialId: "pir", thickness: 100, lambdaOverride: 0.023 }],
  category: "wanden", materialType: "masonry",
  thetaI: 21, thetaE: -7, rhI: 48, rhE: 87, climateValue: "forfaitair",
  fastenerEnabled: true, fastenerMaterialIndex: 0, fastenerDiameter: 4,
  fastenerCountPerM2: 5, fastenerPenetration: 70,
};

afterEach(() => {
  vi.unstubAllGlobals();
  useModellerStore.setState({ rcDraft: undefined, projectConstructions: [] });
});

it("schrijft de Rc-invoer via de bestandskiezer en herstelt deze na openen", async () => {
  let saved = "";
  const close = vi.fn();
  const write = async (blob: Blob) => { saved = await blob.text(); };
  const showSaveFilePicker = vi.fn(async () => ({
    name: "Gevel.ifcenergy", createWritable: async () => ({ write, close }),
  }));
  vi.stubGlobal("window", { showSaveFilePicker });
  useModellerStore.setState({ rcDraft: draft, projectConstructions: [] });
  await exportIfcEnergy(useProjectStore.getState().project, null);
  expect(showSaveFilePicker).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  useModellerStore.setState({ rcDraft: undefined });
  const snapshot = vi.fn(() => useModellerStore.getState().rcDraft);
  const loaded = openProjectFile(saved, snapshot);
  expect(snapshot).toHaveReturnedWith(undefined);
  expect(useModellerStore.getState().rcDraft).toEqual(draft);
  expect(loaded.type === "project" && openedProjectRoute(loaded.project)).toBe("/rc");
});

it("maakt geen nieuw tabblad voor een ongeldig bestand", () => {
  const snapshot = vi.fn();
  expect(() => openProjectFile("geen JSON", snapshot)).toThrow();
  expect(snapshot).not.toHaveBeenCalled();
});

it("start geen download of PDF-generatie bij annuleren", async () => {
  vi.stubGlobal("window", { showSaveFilePicker: async () => {
    throw new DOMException("cancel", "AbortError");
  } });
  const create = vi.fn(async () => new Blob());
  expect(await saveLocalFile("test.pdf", create)).toBeNull();
  expect(create).not.toHaveBeenCalled();
});

it("meldt de downloadmap als een WebView de dialoog blokkeert", async () => {
  const click = vi.fn();
  vi.stubGlobal("window", { showSaveFilePicker: async () => {
    throw new DOMException("blocked", "SecurityError");
  } });
  vi.stubGlobal("document", {
    createElement: () => ({ click, remove: vi.fn() }), body: { appendChild: vi.fn() },
  });
  expect(await saveLocalFile("test.pdf", async () => new Blob())).toContain("Downloads");
  expect(click).toHaveBeenCalledOnce();
});

it("genereert lokaal een PDF zonder HTTP-verzoek", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const pdf = createRcPdf({
    project: "Gevel", date: "2026-01-01",
    sections: [{ title: "Lagen", content: [
      { type: "table", headers: ["Materiaal", "Dikte"], rows: [["PIR", "100 mm"]] },
    ] }],
  });
  expect(await pdf.slice(0, 5).text()).toBe("%PDF-");
  expect(request).not.toHaveBeenCalled();
});
