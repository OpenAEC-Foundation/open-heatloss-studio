// @vitest-environment jsdom
import { act, useSyncExternalStore } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditableCell } from "../components/rooms/EditableCell";
import { Input } from "../components/ui/Input";
import { NumberInputBare } from "../components/ui/NumberInputBare";
import { validDecimal } from "../hooks/useInput";
import { Library } from "../pages/Library";
import { ProjectConstructions } from "../pages/ProjectConstructions";
import commands from "../module/commands.json";
import * as module from "../module/module";
import { execute, getState, startSession, subscribe } from "../openaec-kit/session";
import { finishDrag, mayClose, runCommand, setDragged } from "./screenCommands";

let root: Root;
const field = () => document.querySelector("input:focus") as HTMLInputElement;
const inspect = () => execute("document.inspect", { part: "rooms" }, "assistant");
const area = () => module.getProject().project.rooms[0]!.floor_area;
const update = (value: string) => runCommand("room.update", { id: "R", floor_area: Number(value) });

function Room() {
  useSyncExternalStore(subscribe, getState);
  return <EditableCell of="R" type="number" value={area()} onChange={update} />;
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
  await startSession({ commands, module, kinds: ["ifcx"], tabs: true, before: finishDrag,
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
  act(() => root.render(kind === "bare" ? <NumberInputBare of="R" value={12} onCommit={update} /> :
    <Input type="number" value={12} onChange={e => update(e.target.value)} />));
  act(() => document.querySelector("input")!.focus());
  type("-");
  await act(async () => { await inspect(); });
  expect(area()).toBe(12);
  await act(async () => { await execute("document.select", { index: 0 }, "assistant"); });
  expect(document.querySelector("input")!.value).toBe("12");
});

function AreaInput({ formatted }: { formatted: boolean }) {
  useSyncExternalStore(subscribe, getState);
  return formatted
    ? <NumberInputBare of="R" value={area().toFixed(1)} onCommit={update} />
    : <Input type="number" value={area()} onChange={event => update(event.target.value)} />;
}

it.each(["17,", "19"])("keeps the typed text %s when an assistant reads a valid number", async text => {
  act(() => root.render(<AreaInput formatted={text === "19"} />));
  act(() => document.querySelector("input")!.focus());
  type(text);
  await act(async () => { await inspect(); });
  expect(area()).toBe(parseFloat(text));
  expect(field().value).toBe(text);
  type(field().value + "5");
  await act(async () => { await inspect(); });
  expect(area()).toBe(text === "17," ? 17.5 : 195);
});

it("ends editing on an assistant tab switch even when the new room has the same ID", async () => {
  act(() => root.render(<Room />));
  act(() => document.querySelector("span")!.click());
  type("17");
  await act(async () => { await execute("document.select", { index: 0 }, "assistant"); });
  expect(area()).toBe(25);
  expect(field()).toBeNull();
  await act(async () => { await execute("document.select", { index: 1 }, "assistant"); });
  expect(area()).toBe(17);
});

it("shows an assistant undo after a person types back to the original name", async () => {
  const name = () => module.getProject().project.rooms[0]!.name;
  const original = name();
  await execute("room.update", { id: "R", name: "South" });
  function Name() {
    useSyncExternalStore(subscribe, getState);
    return <EditableCell of="R" value={name()} onChange={name => runCommand("room.update", { id: "R", name })} />;
  }
  act(() => root.render(<Name />));
  act(() => document.querySelector("span")!.click());
  type("Sou");
  type("South");
  await act(async () => { await execute("edit.undo", {}, "assistant"); });
  expect(name()).toBe(original);
  expect(document.body.querySelector("input")?.value ?? document.body.textContent).toBe(original);
});

it("keeps the original value typed again while the first command is still on its way", async () => {
  act(() => root.render(<AreaInput formatted={false} />));
  act(() => document.querySelector("input")!.focus());
  type("17");
  const first = execute("document.inspect", { part: "rooms" });
  type("12");
  await act(async () => {
    field().blur();
    await first;
    await inspect();
  });
  expect(area()).toBe(12);
});

it("keeps an invalid expression local and accepts the corrected area", async () => {
  act(() => root.render(<EditableCell of="R" type="number" value={area()} min={0} onChange={update} />));
  act(() => document.querySelector("span")!.click());
  type("3-4");
  await act(async () => { await inspect(); });
  expect(area()).toBe(12);
  expect(field().value).toBe("3-4");
  type("3*4,5");
  await act(async () => { await inspect(); });
  expect(area()).toBe(13.5);
});

it("ignores a zero where only more than zero makes sense", () => {
  expect(["0", "0,0", "-1", "0,35"].map(text => validDecimal(text, { above: 0 }))).toEqual([false, false, false, true]);
});

it("applies both storey counts with one undo and ignores a fractional count", async () => {
  const counts = () => {
    const { project, sharedExtra } = module.getProject();
    return [project.building.num_floors, sharedExtra.num_storeys];
  };
  const initial = counts();
  act(() => root.render(<Input id="num_storeys" type="number" integer min={0} value={initial[0] ?? 1}
    onChange={e => runCommand("building.update", { num_floors: Number(e.target.value) })} />));
  act(() => document.querySelector("input")!.focus());
  type("2.5");
  await act(async () => { await inspect(); });
  expect(counts()).toEqual(initial);
  type("3");
  await act(async () => { await inspect(); });
  expect(counts()).toEqual([3, 3]);
  await act(async () => { await execute("edit.undo", {}, "assistant"); });
  expect(counts()).toEqual(initial);
});

it("hands a field and a drag to the assistant once, before inspection", async () => {
  const change = vi.fn(update);
  act(() => root.render(<NumberInputBare of="R" value={12} onCommit={change} />));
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
  act(() => root.render(<NumberInputBare of="R" value={12} onCommit={change} />));
  act(() => document.querySelector("input")!.focus());
  type("17,5");
  act(() => root.render(null));
  await inspect();
  expect(change).toHaveBeenCalledOnce();
  expect(area()).toBe(17.5);
});

it("stops closing if a pending command fails", async () => {
  act(() => root.render(<NumberInputBare of="R" value={12} onCommit={() => runCommand("room.update", { id: "missing", floor_area: 1 })} />));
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
