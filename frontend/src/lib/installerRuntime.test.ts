import { afterEach, expect, it, vi } from "vitest";
import { isTauri } from "./backend";

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["https://open-heatloss-studio.open-aec.com/", true, false],
  ["https://open-heatloss-studio.open-aec.com/", false, false],
  ["http://localhost:5173/", true, false],
  ["http://localhost:5173/", false, true],
  ["http://tauri.localhost/", false, true],
  ["https://tauri.localhost/", false, true],
  ["tauri://localhost/", false, true],
] as const)("detecteert de Heatloss-runtime voor %s (iframe %s)", (url, embedded, native) => {
  const self = {};
  vi.stubGlobal("navigator", { userAgent: "Tauri/2" });
  vi.stubGlobal("window", {
    self, top: embedded ? {} : self, location: new URL(url),
    __TAURI_INTERNALS__: {}, __TAURI__: {},
  });
  expect(isTauri()).toBe(native);
});

it("gebruikt de webfuncties in een gewone browser op localhost", () => {
  vi.stubGlobal("window", { location: new URL("http://localhost:5173/") });
  expect(isTauri()).toBe(false);
});
