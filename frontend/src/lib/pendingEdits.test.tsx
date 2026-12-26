// @vitest-environment jsdom
import { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditableCell } from "../components/rooms/EditableCell";
import { Input } from "../components/ui/Input";
import { NumberInputBare } from "../components/ui/NumberInputBare";
import { Library } from "../pages/Library";
import { ProjectConstructions } from "../pages/ProjectConstructions";
import commands from "../module/commands.json";
import * as module from "../module/module";
import { execute, getState, startSession, subscribe } from "../openaec-kit/session";
import { finishEdits, mayClose, runCommand, setDragged } from "./screenCommands";

let root: Root;
const field = () => document.querySelector("input:focus") as HTMLInputElement;
const inspect = () => execute("document.inspect", { part: "rooms" }, "assistant");
const area = () => module.getProject().project.rooms[0]!.floor_area;
const update = (value: string) => runCommand("room.update", { id: "R", floor_area: Number(value) });

function Room() {
  useSyncExternalStore(subscribe, getState);
  return <EditableCell type="number" value={area()} onChange={update} />;
}

function type(text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await startSession({ commands, module, kinds: ["ifcx"], tabs: true, before: finishEdits,
    say: () => {}, mayDrop: async () => true, name: () => "House" });
  await execute("room.add", { id: "R", floor_area: 25 });
  await execute("file.new");
  await execute("room.add", { id: "R", floor_area: 12 });
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it.each(["switch", "update"])("focus alone cannot restore the old area after an assistant %s", async (action) => {
  act(() => root.render(<Room />));
  act(() => document.querySelector("span")!.click());
  expect(field().value).toBe("12");
  await act(async () => {
    if (action === "switch") await execute("document.select", { index: 0 }, "assistant");
    else await execute("room.update", { id: "R", floor_area: 25 }, "assistant");
  });
  await act(async () => { await inspect(); });
  expect(area()).toBe(25);
});

it.each(["labelled", "bare"])("drops a partial %s number when the document changes", async (kind) => {
  act(() => root.render(kind === "bare" ? <NumberInputBare value={12} onCommit={update} /> :
    <Input type="number" value={12} onChange={e => update(e.target.value)} />));
  act(() => document.querySelector("input")!.focus());
  type("-");
  await act(async () => { await inspect(); });
  expect(area()).toBe(12);
  await act(async () => { await execute("document.select", { index: 0 }, "assistant"); });
  expect(document.querySelector("input")!.value).toBe("12");
});

it("hands a field and a drag to the assistant once, before inspection", async () => {
  const change = vi.fn(update);
  act(() => root.render(<NumberInputBare value={12} onCommit={change} />));
  act(() => document.querySelector("input")!.focus());
  type("17,5");
  const stop = vi.fn(() => runCommand("project.update", { name: "Moved" }));
  setDragged({ stopDrag: stop });
  await act(async () => {
    await expect(inspect()).resolves.toMatchObject({ rooms: [{ floor_area: 17.5 }] });
    await expect(execute("document.inspect", { part: "project" }, "assistant"))
      .resolves.toMatchObject({ project: { info: { name: "Moved" } } });
  });
  act(() => field().blur());
  expect(change).toHaveBeenCalledOnce();
  expect(stop).toHaveBeenCalledOnce();
});

it("hands over a valid edit once even when the field disappears without blur", async () => {
  const change = vi.fn(update);
  act(() => root.render(<NumberInputBare value={12} onCommit={change} />));
  act(() => document.querySelector("input")!.focus());
  type("17,5");
  act(() => root.render(null));
  await inspect();
  expect(change).toHaveBeenCalledOnce();
  expect(area()).toBe(17.5);
});

it("stops closing if a pending command fails", async () => {
  act(() => root.render(<NumberInputBare value={12} onCommit={() => runCommand("room.update", { id: "missing", floor_area: 1 })} />));
  act(() => document.querySelector("input")!.focus());
  type("1");
  await act(async () => { expect(await mayClose()).toBe(false); });
});

it.each(["Naam", "U-waarde", "catalogue", "library"])("lets Ctrl+S reach the window while editing %s", async (title) => {
  await execute("construction.add", { name: "Glass", category: "kozijnen_vullingen", materialType: "non_masonry", verticalPosition: "wall", uValue: 1.2 });
  act(() => root.render(<MemoryRouter>{title === "library" ? <Library /> : <ProjectConstructions />}</MemoryRouter>));
  if (title === "catalogue") act(() => document.querySelectorAll("button")[1]!.click());
  const label = title === "library" ? "Constructienaam" : title === "catalogue" ? "Naam" : title;
  act(() => document.querySelector<HTMLButtonElement>(`[title="${label} bewerken"]`)!.click());
  const shortcut = vi.fn();
  window.addEventListener("keydown", shortcut);
  try {
    field().dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true }));
    expect(shortcut).toHaveBeenCalledOnce();
  } finally {
    window.removeEventListener("keydown", shortcut);
  }
});
