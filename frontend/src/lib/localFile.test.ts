import { afterEach, expect, it, vi } from "vitest";
import { saveLocalFile } from "./localFile";
import { createRcPdf } from "./rcPdf";

afterEach(() => vi.unstubAllGlobals());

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
