import { expect, it } from "vitest";
import { appearance } from "./appearance";

const look = { theme: "blueprint", language: "en", textSize: "large" } as const;

it("keeps the previous defaults without the launcher", () => {
  const result = appearance({}, null);
  expect(result.theme).toEqual({ choice: "kolthof", value: "kolthof", canFollow: false });
  expect(result.fontSize.value).toBe("14");
  expect(result.language.value).toBe("nl");
});

it("follows each supported launcher setting until a local choice is made", () => {
  const local = { language: "auto", fontSize: "13" };
  expect(appearance({}, look).language.value).toBe("en");
  expect(appearance({}, look).fontSize.value).toBe("16");
  const result = appearance(local, look);
  expect(result.theme).toEqual({ choice: "launcher", value: "openaec", canFollow: true });
  expect(result.language.value).toBe("auto");
  expect(result.fontSize.value).toBe("13");
  expect(appearance(local, { ...look, theme: "high-contrast-light" }).theme.value).toBe("light");
  expect(appearance({ theme: "kolthof" }, look).theme.value).toBe("kolthof");
});

it("keeps an explicit launcher choice visible after disconnection and ignores unknown languages", () => {
  const local = { theme: "launcher", language: "launcher", fontSize: "launcher" };
  expect(appearance(local, null).theme).toEqual({ choice: "launcher", value: "kolthof", canFollow: true });
  expect(appearance(local, { ...look, textSize: "compact" }).fontSize.value).toBe("12");
  const unsupported = { ...look, language: "fr" };
  expect(appearance({}, unsupported).language.canFollow).toBe(false);
  expect(appearance(local, unsupported).language).toEqual({ choice: "launcher", value: "nl", canFollow: true });
});
