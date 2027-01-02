/** The one session behind the screen: tabs, the server, the Installer and what an older version left in the browser. */
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const stored = vi.hoisted(() => {
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) });
  return items;
});
vi.mock("./keepDocuments", async (original) => {
  const all = await original<typeof import("./keepDocuments")>();
  // No IndexedDB here: what an older version left is read, and nothing is written.
  return { ...all, keepDocuments: Object.assign(all.keepDocuments, { load: async () => all.olderDocuments(), save: async () => {} }) };
});

import { EXAMPLE_ROOMS } from "../components/modeller/exampleData";
import { useModellerStore } from "../components/modeller/modellerStore";
import { emptyDocument } from "../module/document";
import { makeEverything } from "../module/everything";
import * as heatloss from "../module/module";
import { getProject, write } from "../module/module";
import { keepDocuments, keepNow, olderDocuments, resumeDocuments } from "./keepDocuments";
import { readIfcx, writeIfcx } from "../module/ifcx";
import { execute, getState, mayClose, snapshot, restore } from "./screenCommands";
import { useReportStore } from "../store/reportStore";
import { useProjectStore } from "../store/projectStore";
import { useSaveStatusStore } from "../store/saveStatusStore";
import { logoutRedirect } from "./auth";
import { ConflictError, SessionExpiredError } from "./backend";
import { browserCall, IncompleteError, isIncomplete } from "./browserCalls";
import { acceptInstallerChannel, hasInstallerOpen, hasInstallerSave, installerKinds } from "./installerSave";
import { moveCalculations } from "./olderStorage";
import { ifcxCopy } from "./ifcxCopy";
import { exportProjectJson, openedProjectRoute, openProject, saveProject } from "./openProject";
import { reloadServerProject, saveExistingServerProject, saveNewServerProject, showServerProject } from "./serverProjects";
import { startHeatloss } from "./startSession";
import { execute as assistantCommand, openText } from "../openaec-kit/session";

const shown = () => useProjectStore.getState();
const status = () => useSaveStatusStore.getState().status;
const answers = (...list: { body?: unknown; status?: number }[]) => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => {
    const { body = {}, status = 200 } = list.length > 1 ? list.shift()! : list[0]!;
    return { ok: status < 400, redirected: false, status, statusText: "", headers: { get: () => "application/json" }, json: async () => body };
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const bare = (name: string) => ({ ...emptyDocument("p").project, info: { name } });
const show = (id: string, name: string, result: unknown = null) =>
  showServerProject(id, { project_data: bare(name) as never, result_data: result as never, updated_at: "2026-06-10 10:00:00" });

beforeAll(async () => {
  const project = { project: bare("Vorige keer"), norm: "isso51", isDirty: false, activeProjectId: "srv-1", serverUpdatedAt: "toen" };
  stored.set("isso51-project", JSON.stringify({ state: project }));
  stored.set("isso51-modeller", JSON.stringify({ state: { rooms: EXAMPLE_ROOMS, windows: [], doors: [] } }));
  stored.set("ohs-documents", JSON.stringify({ state: {
    tabs: [{ id: "a", name: "A" }, { id: "b", name: "B" }], activeId: "b",
    snapshots: { a: { project: { project: bare("Andere tab"), isDirty: true }, modeller: {} } },
  } }));
  await startHeatloss();
});

it("shows the tabs that an older version left in the browser", () => {
  expect(getState().documents.map((d) => [d.name, d.unsaved])).toEqual([["Andere tab", true], ["Vorige keer", false]]);
  expect(shown().project.info.name).toBe("Vorige keer");
  expect(shown().activeProjectId).toBe("srv-1");
  // Nobody drew the example rooms.
  expect(useModellerStore.getState().rooms).toEqual([]);
});

describe("with a session", () => {
  beforeEach(async () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    while (getState().documents.length) await execute("file.close", { discard: true });
    await execute("file.new");
    useSaveStatusStore.getState().resetStatus();
  });

  it("protects the recovery copy until a tab opens or the person discards it", async () => {
    const documents = snapshot();
    const kept = { documents: documents.map(t => ({ ...t, now: "invalid" })), front: getState().front };
    const load = vi.spyOn(keepDocuments, "load").mockResolvedValue(kept);
    const save = vi.spyOn(keepDocuments, "save");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const confirm = vi.fn(() => false);
    vi.stubGlobal("window", { confirm });
    try {
      await resumeDocuments();
      await execute("project.update", { name: "New" });
      await expect(keepNow()).rejects.toThrow();
      expect(save).not.toHaveBeenCalled();
      confirm.mockReturnValue(true);
      await resumeDocuments();
      await keepNow();
      expect(save).toHaveBeenCalledOnce();
    } finally {
      load.mockRestore();
      save.mockRestore();
      warn.mockRestore();
      await resumeDocuments();
    }
  });

  it("checks pending server edits after a queued local save", async () => {
    await show("A", "A");
    await execute("project.update", { name: "Local" });
    vi.stubGlobal("document", { createElement: () => ({ click: vi.fn() }) });
    const confirm = vi.fn(() => false);
    vi.stubGlobal("window", { confirm });
    const saving = execute("file.saveAs", { path: "local.json" });
    const closing = execute("file.close");
    await saving;
    await expect(closing).rejects.toThrow();
    expect(confirm).toHaveBeenCalledOnce();
    expect(shown().activeProjectId).toBe("A");
  });

  it("serializes an update and a server copy of the same document", async () => {
    await show("A", "A");
    let finish!: () => void;
    vi.stubGlobal("fetch", () => new Promise(resolve => {
      finish = () => resolve({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({ updated_at: "revision-A" }) });
    }));
    const first = saveExistingServerProject("A");
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    await execute("project.update", { name: "B" });
    const post = answers({ body: { id: "B", name: "B", updated_at: "revision-B" } });
    const copy = saveNewServerProject("B");
    await execute("document.inspect", { part: "project" });
    const startedEarly = post.mock.calls.length;
    finish();
    await Promise.all([first, copy]);
    expect(startedEarly).toBe(0);
    expect(shown()).toMatchObject({ activeProjectId: "B", serverUpdatedAt: "revision-B", serverDirty: false });
  });

  it("can recover another tab when the saved foreground snapshot cannot open", async () => {
    await show("A", "A");
    await show("B", "B");
    const healthy = snapshot();
    const documents = structuredClone(healthy);
    const broken = documents.find(tab => tab.front)!;
    broken.now = "invalid";
    while (getState().documents.length) await execute("file.close", { discard: true });
    vi.spyOn(keepDocuments, "load").mockResolvedValueOnce({ documents, front: broken.id });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await resumeDocuments();
      expect(shown().project.info.name).toBe("A");
      expect(snapshot().map(tab => tab.id)).toEqual(documents.map(tab => tab.id));
      expect(snapshot().find(tab => tab.id === broken.id)?.now).toBe("invalid");
    } finally {
      warn.mockRestore();
      await restore(healthy);
    }
  });

  it("recovers the server revision of the last stored edit after a crash", async () => {
    await show("A", "A");
    const save = vi.spyOn(keepDocuments, "save");
    await execute("project.update", { name: "First" });
    await vi.waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2000 });
    const kept = structuredClone(save.mock.calls.at(-1)![0]);
    save.mockRestore();
    await execute("project.update", { name: "Second" });
    answers({ body: { updated_at: "revision-2" } });
    await saveExistingServerProject("A");
    vi.spyOn(keepDocuments, "load").mockResolvedValueOnce(kept);
    await resumeDocuments();
    expect(shown()).toMatchObject({ activeProjectId: "A", isDirty: true, serverUpdatedAt: "2026-06-10 10:00:00" });
    const fetch = answers({ status: 409 });
    await expect(saveExistingServerProject("A")).rejects.toThrowError(ConflictError);
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body)).expected_updated_at).toBe("2026-06-10 10:00:00");
  });

  it("saving a local copy does not mark server edits as saved", async () => {
    await show("A", "A");
    await execute("project.update", { name: "B" });
    vi.stubGlobal("document", { createElement: () => ({ click: vi.fn() }) });
    await execute("file.saveAs", { path: "copy.json" });
    expect(shown()).toMatchObject({ activeProjectId: "A", isDirty: true, currentLocalPath: "copy.json" });
    answers({ body: { updated_at: "new" } });
    await saveExistingServerProject("A");
    expect(shown().isDirty).toBe(false);
    await execute("project.update", { name: "C" });
    await saveExistingServerProject("A");
    expect(getState().unsaved).toBe(true);
  });

  it("imports a direct U-value as a construction with no layers", async () => {
    const frame = { name: "Glass", category: "kozijnen_vullingen", materialType: "non_masonry", verticalPosition: "wall", uValue: 1.2 };
    await execute("project.import", { project: bare("House"), constructions: [frame] });
    expect(getProject().model.projectConstructions[0]).toMatchObject({ ...frame, layers: [] });
  });

  it.each(["name", "function", "floor_area", "description", "area", "u_value", "boundary_type", "material_type"])(
    "refuses to import a project missing %s", async (key) => {
      const wall = { description: "Wall", area: 8, u_value: 1, boundary_type: "exterior", material_type: "masonry" };
      const room = { name: "Study", function: "living_room", floor_area: 12, constructions: [wall] };
      Reflect.deleteProperty(key in room ? room : wall, key);
      await expect(execute("project.import", { project: { ...bare("House"), rooms: [room] } })).rejects.toThrow(new RegExp(key + " is required"));
    });

  const uw_breakdown = { width_mm: 1200, height_mm: 1500, frame_width_mm: 70, pane_columns: 1, pane_rows: 1,
      u_g: 0.6, u_f: 1.1, psi_g: 0.04, psi_g_is_manual: true };
  it.each(["room.add", "element.add", "element.update", "project.import"])("uses the window result on %s unless a U-value was supplied", async (id) => {
    const element = { description: "Window", area: 1.8, boundary_type: "exterior", material_type: "non_masonry", uw_breakdown };
    const room = { id: "R", name: "Study", function: "living_room", floor_area: 12, constructions: [element] };
    if (id === "project.import") await execute(id, { project: { ...bare("House"), rooms: [room] } });
    else if (id === "room.add") await execute(id, room);
    else {
      await execute("room.add", { id: "R" });
      if (id === "element.add") await execute(id, { roomId: "R", ...element });
      else {
        const added = await execute("element.add", { roomId: "R", u_value: 2 }) as { id: string };
        await execute(id, { id: added.id, uw_breakdown });
      }
    }
    const stored = getProject().project.rooms[0]!.constructions[0]!.uw_breakdown!;
    expect(stored.a_g_m2).toBeCloseTo(1.06 * 1.36);
    expect(stored.a_f_m2).toBeCloseTo(1.8 - 1.06 * 1.36);
    expect(stored.l_g_m).toBeCloseTo(2 * (1.06 + 1.36));
    expect(stored.u_w).toBeCloseTo(0.807, 3);
    const window = getProject().project.rooms[0]!.constructions[0]!;
    expect(window.u_value).toBe(stored.u_w);
    if (id === "project.import") expect(getProject().model.projectConstructions[0]?.uValue).toBe(stored.u_w);
    await execute("element.update", { id: window.id, uw_breakdown: stored, u_value: 0 });
    expect(getProject().project.rooms[0]!.constructions[0]!.u_value).toBe(0);
    await execute("element.update", { id: window.id, uw_breakdown: stored });
    expect(getProject().project.rooms[0]!.constructions[0]!.u_value).toBe(stored.u_w);
  });

  it.each(["ifcx", "json"])("completes older window inputs on opening %s without making an edit", async kind => {
    const project = { ...bare("House"), rooms: [{ id: "R", name: "Study", function: "living_room", floor_area: 12,
      constructions: [{ id: "W", description: "Window", area: 1.8, u_value: 1.1, boundary_type: "exterior", material_type: "non_masonry", uw_breakdown }] }] };
    const source = JSON.parse(readFileSync("../openaec/everything.ifcx", "utf8"));
    const at = source.data.find((entry: { attributes?: Record<string, unknown> }) => entry.attributes?.["openaec::heatloss::uw"]).attributes;
    at["openaec::heatloss::uw"] = uw_breakdown;
    await openText(JSON.stringify(kind === "json" ? project : source), kind, true);
    expect(getState()).toMatchObject({ unsaved: false, canUndo: false });
    const window = getProject().project.rooms.flatMap(r => r.constructions).find(c => c.uw_breakdown)!;
    expect(window.u_value).toBe(kind === "json" ? 1.1 : 1.05);
    expect(window.uw_breakdown).toMatchObject({ ...uw_breakdown, u_w: 0.807, l_g_m: 4.84 });
    expect(window.uw_breakdown!.a_g_m2).toBeCloseTo(1.4416);
    expect(window.uw_breakdown!.a_f_m2).toBeCloseTo(0.3584);
  });

  it("names the expected nested fields, units and boundary values on invalid input", async () => {
    await expect(execute("report.window", { path: "window.pdf", window: {} })).rejects.toThrow(/window.*width_mm.*required/);
    await expect(execute("rcSheet.update", { sheet: { layers: [{ materialId: "hout-osb" }], category: "wanden", materialType: "masonry" } }))
      .rejects.toThrow(/layers.*thickness.*required/);
    await expect(execute("project.import", { project: { ...bare("House"), rooms: "kitchen" } })).rejects.toThrow(/rooms.*array/);
    await expect(execute("model.import", { rooms: [], boundaries: { "R1:0": "garden" } })).rejects.toThrow(/R1:0.*exterior/);
    await expect(execute("project.import", { project: bare("House"), geometry: {
      roomPolygons: [{ roomId: "R1", polygon: [[1, 2, 3]] }], constructionGeometries: [], openingGeometries: [],
    } })).rejects.toThrow(/polygon.*x, y.*metres/);
  });

  it("imports a separate unsaved project without changing the open file or server binding", async () => {
    await show("A", "Before");
    vi.stubGlobal("document", { createElement: () => ({ click: vi.fn() }) });
    await execute("file.saveAs", { path: "A.json" });
    await execute("project.import", { project: bare("After") });
    expect(getState()).toMatchObject({ path: null, unsaved: true });
    expect(shown().activeProjectId).toBeNull();
    expect(shown().project.info.name).toBe("After");
    await execute("document.select", { index: 0 });
    expect(shown()).toMatchObject({ currentLocalPath: "A.json", activeProjectId: "A", project: { info: { name: "Before" } } });
  });

  it("clears ventilation fields when switching D to C without clearing omitted values", async () => {
    await execute("ventilation.update", { system_type: "system_d", has_heat_recovery: true, supply_temperature: 15, heat_recovery_efficiency: 0.8, has_preheating: false });
    await execute("ventilation.update", { system_type: "system_c", has_heat_recovery: false, supply_temperature: undefined, heat_recovery_efficiency: undefined });
    expect(shown().project.ventilation).toEqual({ system_type: "system_c", has_heat_recovery: false, has_preheating: false });
  });

  it("clears an entered occupancy", async () => {
    const { id } = await execute("room.add", { name: "A" }) as { id: string };
    await execute("ventilationBalance.updateRoom", { id, occupancy: 10 });
    await execute("ventilationBalance.updateRoom", { id, occupancy: undefined });
    expect(shown().ventilation.rooms[id]?.occupancy).toBeUndefined();
  });

  it("clears a linked construction and room overrides", async () => {
    const ids = await makeEverything((id, params) => execute(id, params));
    await execute("element.update", { id: ids.facade, project_construction_id: undefined });
    await execute("room.update", { id: ids.living, supply_air_temperature: undefined });
    const room = shown().project.rooms.find((r) => r.id === ids.living)!;
    expect(room.constructions[0]?.project_construction_id).toBeUndefined();
    expect(room.supply_air_temperature).toBeUndefined();
  });

  it.each(["building", "climate", "info", "zones", "ventilation"])("recovers an unnamed project with only %s changes", (field) => {
    const project = bare("");
    if (field === "building") project.building.qv10 = 42;
    if (field === "climate") project.climate.theta_e = -7;
    if (field === "info") project.info.address = "Street 9";
    if (field === "zones") project.building.zones = [{ id: "zone", name: "Zone" }];
    if (field === "ventilation") project.ventilation.system_type = "system_d";
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "isso51-project" ? JSON.stringify({ state: { project } }) : null });
    expect(olderDocuments()?.documents).toHaveLength(1);
  });

  it("keeps the example when somebody has drawn openings in it", () => {
    const roomId = EXAMPLE_ROOMS[0]!.id;
    const state = { rooms: EXAMPLE_ROOMS, windows: [{ roomId, id: "w" }], doors: [{ roomId, id: "d" }] };
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "isso51-project" ? JSON.stringify({ state: { project: bare("Mine") } }) : key === "isso51-modeller" ? JSON.stringify({ state }) : null });
    const text = olderDocuments()!.documents[0]!.now;
    expect(readIfcx(text).model).toMatchObject({ windows: [{ id: "w" }], doors: [{ id: "d" }] });
  });

  it("only marks older calculations moved after storing their settings without surfaces", async () => {
    const items = new Map([["ohs-hwa", JSON.stringify({ state: { surfaces: [], rainIntensityLpMinM2: 7 } })]]);
    vi.stubGlobal("localStorage", { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) });
    const save = vi.spyOn(keepDocuments, "save").mockRejectedValueOnce(new Error("storage full"));
    try {
      await expect(moveCalculations()).rejects.toThrow("storage full");
      expect(items.has("ohs-calculations-moved")).toBe(false);
      await moveCalculations();
      expect(items.get("ohs-calculations-moved")).toBe("1");
      expect(getProject().rainwater?.rainIntensityLpMinM2).toBe(7);
      expect(save.mock.calls.at(-1)![0].documents.at(-1)!.now).toContain('"rainIntensityLpMinM2":7');
    } finally { save.mockRestore(); }
  });

  it("does not display another tab's PDF or a preview from before an edit", async () => {
    const preview = () => useReportStore.getState();
    preview().setPdf(new Blob(["old"]));
    await execute("project.update", { name: "Changed" });
    expect(preview().pdfBlobUrl).toBeNull();
    preview().setPdf(new Blob(["another"]));
    await execute("file.new");
    expect(preview().pdfBlobUrl).toBeNull();
  });

  it("exports a results copy and keeps the original path and dirty status", async () => {
    const link = { click: vi.fn(), download: "" };
    vi.stubGlobal("document", { createElement: () => link });
    await execute("file.saveAs", { path: "A.ifcx" });
    await execute("project.update", { name: "House" });
    await exportProjectJson();
    expect(link.download).toBe("House.heatloss.json");
    expect(getState()).toMatchObject({ path: "A.ifcx", unsaved: true });
  });

  it("keeps foreign IFCX data for the IFC page after an edit", async () => {
    const raw = readFileSync("../openaec/check/shared.ifcx", "utf8");
    vi.stubGlobal("fetch", async () => new Response(readFileSync("src/openaec-kit/openaec-file.wasm")));
    const path = "shared.ifcx";
    const copy = snapshot();
    const [doc] = copy;
    const base = writeIfcx(readIfcx(raw));
    await restore([{ ...doc!, path, opened: { path, base, text: raw }, saved: base, now: base }]);
    expect(await ifcxCopy()).toBe(raw);
    await execute("project.update", { name: "New" });
    const result = await ifcxCopy();
    expect(result).toContain("New");
    expect(result).toContain("0.1234567890123456789012345");
    expect(JSON.parse(result).data).toEqual(expect.arrayContaining([expect.objectContaining({ path: JSON.parse(raw).data.at(-1).path })]));
  });

  it.each([
    ["room.add", { constructions: [{ boundary_type: "wrong" }] }, /boundary_type is one of/],
    ["energy.update", { heating: { generator: "steam" } }, /generator is one of/],
    ["energy.update", { pv: [{ peak_power_kwp: 1 }] }, /azimuth_degrees/],
    ["model.changeRooms", { update: [{ id: "any", foor: 1 }] }, /foor is not/],
  ])("%s with %j is refused, also deeper than the first level", async (id, params, why) => {
    await expect(execute(id, params)).rejects.toThrow(why);
    expect(getState().unsaved).toBe(false);
  });

  it("the server gets everything, and gives it back on another computer", async () => {
    await makeEverything((id, params) => execute(id, params));
    const before = JSON.parse(write("json"));
    const fetch = answers({ body: { id: "nieuw", name: "x", updated_at: "created" } });
    await saveNewServerProject("x");
    const { project_data } = JSON.parse(String(fetch.mock.calls[0]![1]!.body));
    expect(shown()).toMatchObject({ activeProjectId: "nieuw", isDirty: false });
    expect(status()).toBe("saved");
    await execute("file.close");
    await showServerProject("nieuw", { project_data, result_data: null, updated_at: "nu" });
    expect(shown()).toMatchObject({ activeProjectId: "nieuw", serverUpdatedAt: "nu", isDirty: false });
    expect(JSON.parse(write("json"))).toEqual(before);
  });

  it("a row of an old version has its result beside it", async () => {
    await show("oud", "Oud", { rooms: [], summary: { connection_capacity: 9999 } });
    expect(shown().result).toMatchObject({ summary: { connection_capacity: 9999 } });
    expect(shown()).toMatchObject({ norm: "isso51", isso53Rooms: {}, isDirty: false });
  });

  it("saving too late, after another tab came to the front, does nothing", async () => {
    await show("A", "Project A");
    await show("B", "Project B");
    const fetch = answers({ body: { updated_at: "x" } });
    expect(await saveExistingServerProject("A")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(status()).toBe("idle");
    expect((await saveExistingServerProject("B"))?.updated_at).toBe("x");
    expect(shown().serverUpdatedAt).toBe("x");
    await execute("document.select", { index: 0 });
    expect(shown()).toMatchObject({ activeProjectId: "A", serverUpdatedAt: "2026-06-10 10:00:00" });
    expect(status()).toBe("idle");
  });

  it("defers autosave quietly when an assistant switches tabs before serialization", async () => {
    await show("A", "A");
    await show("B", "B");
    await execute("project.update", { name: "Changed B" });
    const fetch = answers({ body: { updated_at: "next" } });
    // Fire the timer for B while the session is opening A, before it publishes
    // the new front tab. The assistant may have waited for a pending edit first.
    const open = heatloss.open;
    let saving: ReturnType<typeof saveExistingServerProject> | undefined;
    const opening = vi.spyOn(heatloss, "open").mockImplementationOnce((...args) => {
      saving = saveExistingServerProject("B");
      return open(...args);
    });
    try {
      await assistantCommand("document.select", { index: 0 }, "assistant");
    } finally {
      opening.mockRestore();
    }
    expect(await saving).toBeNull();
    expect(status()).toBe("idle");
    expect(fetch).not.toHaveBeenCalled();
    await execute("document.select", { index: 1 });
    expect(shown().serverDirty).toBe(true);
    await saveExistingServerProject("B");
    expect(shown().serverDirty).toBe(false);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("asks on each locally saved tab with a pending server save and respects cancellation", async () => {
    vi.stubGlobal("document", { createElement: () => ({ click: vi.fn() }) });
    for (const id of ["A", "B"]) {
      await show(id, id);
      await execute("project.update", { name: "Changed " + id });
      await execute("file.saveAs", { path: id + ".json" });
    }
    const asked: string[] = [];
    vi.stubGlobal("window", { confirm: () => {
      asked.push(shown().activeProjectId!);
      return asked.length === 1;
    } });
    expect(await mayClose()).toBe(false);
    expect(asked).toEqual(["B", "A"]);
    expect(shown().activeProjectId).toBe("A");
    expect(getState().documents).toHaveLength(2);
  });

  it("a late server acknowledgement cannot replace a newer local save", async () => {
    await show("A", "A");
    let finish!: () => void;
    vi.stubGlobal("fetch", () => new Promise(resolve => {
      finish = () => resolve({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({ updated_at: "revision" }) });
    }));
    const saving = saveExistingServerProject("A");
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    await execute("project.update", { name: "Local" });
    vi.stubGlobal("document", { createElement: () => ({ click: vi.fn() }) });
    await execute("file.saveAs", { path: "local.json" });
    finish();
    await saving;
    const tab = snapshot().find(d => d.id === getState().front)!;
    expect(tab.saved).toBe(tab.now);
    expect(shown().serverDirty).toBe(true);
  });

  it("asks before closing local copies when the server is behind", async () => {
    await show("A", "A");
    await execute("project.update", { name: "Changed" });
    vi.stubGlobal("document", { createElement: () => ({ click: vi.fn() }) });
    await execute("file.saveAs", { path: "local.json" });
    expect(shown().pendingServerTabs.has(getState().front!)).toBe(true);
    const confirm = vi.fn(() => false);
    vi.stubGlobal("window", { confirm });
    await expect(execute("file.close")).rejects.toThrow();
    expect(confirm).toHaveBeenCalledOnce();
    expect(shown().activeProjectId).toBe("A");
    answers({ body: { updated_at: "revision" } });
    await saveExistingServerProject("A");
    expect(shown().pendingServerTabs.size).toBe(0);
    await execute("file.close");
    expect(confirm).toHaveBeenCalledOnce();
  });

  it.each([true, false])("binds the revision on creation, POST includes it = %s", async (included) => {
    await execute("project.update", { name: "New" });
    const row = { id: "created", name: "New", updated_at: "first", project_data: JSON.parse(write("json")) };
    const fetch = answers({ body: included ? row : { id: row.id, name: row.name } }, ...(included ? [] : [{ body: row }]), { status: 409 });
    await saveNewServerProject("New");
    expect(shown().serverUpdatedAt).toBe("first");
    await execute("project.update", { name: "Changed" });
    await expect(saveExistingServerProject("created")).rejects.toThrow(ConflictError);
    expect(JSON.parse(String(fetch.mock.calls.at(-1)![1]!.body)).expected_updated_at).toBe("first");
  });

  it("refuses a revision from a competing edit between POST and GET", async () => {
    answers({ body: { id: "created", name: "New" } }, { body: { updated_at: "theirs", project_data: bare("Other") } });
    await expect(saveNewServerProject("New")).rejects.toThrow();
    expect(shown().activeProjectId).toBeNull();
  });

  it("keeps retrying a failed rainwater migration without duplicating or losing roofs", async () => {
    const roofs = [{ name: "A", pitchDeg: 8 }, { name: "B", pitchDeg: 95 }, { name: "C", pitchDeg: 12 }];
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => k === "ohs-hwa" ? JSON.stringify({ state: { surfaces: roofs } }) : items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) });
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(moveCalculations()).rejects.toThrow(/pitchDeg/);
      await restore(snapshot());
      expect(items.has("ohs-calculations-moved")).toBe(false);
    }
    roofs[1]!.pitchDeg = 80;
    await moveCalculations();
    expect(getProject().rainwater?.surfaces.map(s => s.name)).toEqual(["A", "B", "C"]);
    expect(items.has("ohs-calculations-moved")).toBe(true);
  });

  it("what changes while it saves is still unsaved", async () => {
    await show("A", "Project A");
    let answer!: () => void;
    vi.stubGlobal("fetch", () => new Promise((resolve) => {
      answer = () => resolve({ ok: true, redirected: false, status: 200, headers: { get: () => "application/json" }, json: async () => ({ updated_at: "x" }) });
    }));
    const saving = saveExistingServerProject("A");
    await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
    await execute("project.update", { name: "Later" });
    answer();
    await saving;
    expect(shown().isDirty).toBe(true);
  });

  it("an expired session takes the tie with the server away, not the work", async () => {
    await show("A", "Project van A");
    await execute("project.update", { client: "K" });
    answers({ status: 401 });
    await expect(saveExistingServerProject("A")).rejects.toThrowError(SessionExpiredError);
    expect(shown()).toMatchObject({ activeProjectId: null, serverUpdatedAt: null, hasConflict: false, isDirty: true });
    expect(shown().project.info).toMatchObject({ name: "Project van A", client: "K" });
    expect(status()).toBe("idle");
  });

  it("server.* does what the buttons did", async () => {
    await expect(execute("server.reload")).rejects.toThrow(/not one of the server/);
    const row = { id: "A", name: "Project A", project_data: bare("Project A"), result_data: null, updated_at: "t1" };
    answers({ body: [{ id: "A", name: "Project A" }] });
    expect(await execute("server.list")).toEqual({ projects: [{ id: "A", name: "Project A" }] });
    answers({ body: row });
    await execute("server.open", { id: "A" });
    expect(shown()).toMatchObject({ activeProjectId: "A", isDirty: false });
    await execute("project.update", { name: "Hier veranderd" });
    await execute("server.reload");
    expect(shown().project.info.name).toBe("Project A");
    const fetch = answers({ body: row }, { body: { id: "C" } });
    expect(await execute("server.duplicate", { id: "A" })).toEqual({ id: "C" });
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toMatchObject({ name: "Kopie van Project A" });
    answers({ status: 409, body: { detail: "later" } });
    await execute("project.update", { client: "K" });
    await expect(execute("server.save")).rejects.toThrow();
    expect(shown()).toMatchObject({ hasConflict: true, isDirty: true });
    answers({ body: { id: "D", name: "Ander", updated_at: "created" } });
    expect(await execute("server.save", { name: "Ander" })).toEqual({ id: "D" });
    expect(shown()).toMatchObject({ activeProjectId: "D", isDirty: false });
  });

  it("the drains and the ramp that the app had go into the project, once", async () => {
    const items = new Map([
      ["ohs-hwa", JSON.stringify({ state: { rainIntensityLpMinM2: 3, systemMode: "traditioneel", surfaces: [
        { id: "x", name: "Noord", areaInputMode: "lxb", lengthM: 8, widthM: 5, pitchDeg: 0, flatRoofFinish: null, facadeContributionM2: 0, downpipeCount: 2, later: 1 }] } })],
      ["ohs-hellingbaan", JSON.stringify({ state: { hoogteMm: 2900, garageTypeId: "openbaar", metOvergang: true, breedteMm: 2750 } })],
    ]);
    vi.stubGlobal("localStorage", { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) });
    expect(await moveCalculations()).toBe(true);
    const { rainwater, ramp } = getProject();
    expect(rainwater).toMatchObject({ rainIntensityLpMinM2: 3, surfaces: [{ name: "Noord", lengthM: 8, downpipeCount: 2 }] });
    expect(ramp).toMatchObject({ hoogteMm: 2900, garageTypeId: "openbaar", breedteMm: 2750 });
    await execute("file.new");
    expect(await moveCalculations()).toBe(false);
    expect(getProject().rainwater).toBeNull();
    expect(items.has("ohs-hwa")).toBe(true);
  });

  it("logging out does too", async () => {
    await show("A", "Project van A");
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign } });
    logoutRedirect();
    expect(shown().activeProjectId).toBeNull();
    expect(shown().project.info.name).toBe("Project van A");
    expect(assign).toHaveBeenCalledWith("/outpost.goauthentik.io/sign_out");
  });

  it("a conflict is shown, and loading the version of the server takes its place", async () => {
    await show("A", "Van mij");
    await execute("project.update", { client: "K" });
    answers({ status: 409 });
    await expect(saveExistingServerProject("A")).rejects.toThrowError(ConflictError);
    expect(shown().hasConflict).toBe(true);
    const tabs = getState().documents.length;
    answers({ body: { project_data: bare("Van de server"), result_data: null, updated_at: "later" } });
    await reloadServerProject("A");
    expect(getState().documents).toHaveLength(tabs);
    expect(shown()).toMatchObject({ hasConflict: false, serverUpdatedAt: "later", isDirty: false });
    expect(shown().project.info.name).toBe("Van de server");
  });

  it("the page that opens fits what is in the file", async () => {
    expect(openedProjectRoute()).toBe("/rooms");
    const { id } = (await execute("construction.add", { name: "W", category: "wanden", materialType: "masonry", verticalPosition: "wall", layers: [{ materialId: "pir", thickness: 100 }] })) as { id: string };
    expect(openedProjectRoute()).toBe(`/rc?editProject=${id}`);
    await execute("rcSheet.update", { sheet: { layers: [], category: "wanden", materialType: "masonry" } });
    expect(getProject().model.rcDraft).toBeTruthy();
    expect(openedProjectRoute()).toBe("/rc");
  });
});

it("in the Installer its files are used, also in more than one tab, and cancelling saves nothing", async () => {
  const parent = {};
  vi.stubGlobal("window", { parent });
  // An .ifcenergy is IFCX too, so what others put in it is kept: with openaec-file as WebAssembly.
  const wasm = readFileSync("src/openaec-kit/openaec-file.wasm");
  vi.stubGlobal("fetch", async () => new Response(wasm));
  const { port1, port2 } = new MessageChannel();
  const saves: { id: string; suggested: string; json: string; saveAs: boolean }[] = [];
  try {
    const event = { data: { type: "openaec.heatloss.save.v1", open: true }, source: parent, ports: [port1], origin: "http://tauri.localhost" };
    acceptInstallerChannel({ ...event, origin: "https://example.com" } as unknown as MessageEvent);
    acceptInstallerChannel({ ...event, source: {} } as unknown as MessageEvent);
    expect(hasInstallerSave()).toBe(false);
    acceptInstallerChannel(event as unknown as MessageEvent);
    expect(hasInstallerOpen()).toBe(true);

    let cancel = false;
    let opened = "";
    port2.onmessage = ({ data, ports }) => {
      if (data.action !== "open") saves.push(data);
      ports[0]!.postMessage(data.action === "open" ? { opened: { id: opened, name: "zelfde.ifcenergy", json: saves[0]!.json } } : { name: cancel ? null : data.suggested });
      ports[0]!.close();
    };
    await execute("file.new");
    await execute("project.update", { name: "Woning" });
    expect(await saveProject()).toBe(true);
    expect(saves[0]).toMatchObject({ suggested: "Woning.ifcenergy", saveAs: true });
    expect(getState().unsaved).toBe(false);

    const [a, b] = ["6f1c0f0e-0000-4000-8000-00000000000a", "6f1c0f0e-0000-4000-8000-00000000000b"];
    for (opened of [a!, b!]) expect(await openProject()).toBe("/rooms");
    const [een, twee] = getState().documents.slice(-2);
    expect([een!.path, twee!.path]).toEqual([`${a}/zelfde.ifcenergy`, `${b}/zelfde.ifcenergy`]);
    await execute("project.update", { client: "K" });
    cancel = true;
    expect(await saveProject()).toBe(false);
    expect(getState().unsaved).toBe(true);
    cancel = false;
    expect(await saveProject()).toBe(true);
    expect(saves.at(-1)).toMatchObject({ id: b, saveAs: false });
  } finally {
    port1.close();
    port2.close();
  }
});

it("a new project is an .ifcx in an Installer that takes those, and an older file keeps its kind", async () => {
  const parent = {};
  vi.stubGlobal("window", { parent });
  vi.stubGlobal("fetch", async () => new Response(readFileSync("src/openaec-kit/openaec-file.wasm")));
  const { port1, port2 } = new MessageChannel();
  const saves: { id: string; suggested: string; json: string; saveAs: boolean }[] = [];
  const installer = (formats?: unknown) =>
    acceptInstallerChannel({ data: { type: "openaec.heatloss.save.v1", open: true, formats }, source: parent, ports: [port1], origin: "http://tauri.localhost" } as unknown as MessageEvent);
  try {
    let name = "";
    const id = "6f1c0f0e-0000-4000-8000-00000000000c";
    port2.onmessage = ({ data, ports }) => {
      if (data.action !== "open") saves.push(data);
      ports[0]!.postMessage(data.action === "open" ? { opened: { id, name, json: saves[0]!.json } } : { name: data.suggested });
      ports[0]!.close();
    };
    installer(["ifcx", "ifcenergy", "json"]);
    await execute("file.new");
    await execute("project.update", { name: "Woning" });
    expect(await saveProject()).toBe(true);
    expect(saves.at(-1)).toMatchObject({ suggested: "Woning.ifcx", saveAs: true });

    for (name of ["nieuw.ifcx", "oud.ifcenergy"]) {
      expect(await openProject()).toBe("/rooms");
      await execute("project.update", { client: name });
      expect(await saveProject()).toBe(true);
      expect(saves.at(-1)).toMatchObject({ suggested: name, saveAs: false });
    }
    expect(await saveProject(true)).toBe(true);
    expect(saves.at(-1)).toMatchObject({ suggested: "oud.ifcx", saveAs: true });

    // Two projects at one address: each is a new file, and saving again goes to its own.
    const ids: string[] = [];
    for (const number of ["14", "16"]) {
      await execute("file.new");
      await execute("project.update", { name: `Fase 2: Kerkstraat 12/${number}` });
      expect(await saveProject()).toBe(true);
      expect(saves.at(-1)).toMatchObject({ suggested: `Fase 2- Kerkstraat 12-${number}.ifcx`, saveAs: true });
      ids.push(saves.at(-1)!.id);
      await execute("project.update", { client: number });
      expect(await saveProject()).toBe(true);
      expect(saves.at(-1)).toMatchObject({ id: ids.at(-1), saveAs: false });
    }
    expect(new Set(ids).size).toBe(2);

    // An older Installer does not say what it takes, and something that is not for this app does not count.
    for (const formats of [undefined, "ifcx", ["docx", 1]]) {
      installer(formats);
      expect(installerKinds(["ifcx", "ifcenergy", "json"])).toEqual(["ifcenergy", "json"]);
    }
  } finally {
    port1.close();
    port2.close();
  }
});

it("the server calculates in a browser, and says when input is missing", async () => {
  const fetch = answers({ body: { ok: 1 } }, { status: 422, body: { detail: "geen energie" } }, { status: 500, body: { detail: "stuk" } });
  expect(await browserCall("compute_beng", { project: 1 })).toEqual({ ok: 1 });
  expect(fetch.mock.calls[0]![0]).toMatch(/\/beng\/calculate$/);
  await expect(browserCall("compute_beng", {})).rejects.toThrowError(IncompleteError);
  await expect(browserCall("compute_beng", {})).rejects.toThrowError("stuk");
  expect(isIncomplete(new Error("Het energie-invoerblok ontbreekt"))).toBe(true);
  expect(isIncomplete(new Error("stuk"))).toBe(false);
});

it.each(["ProjectSetup", "Modeller"])("%s routes Exporteren to the JSON copy command", (page) => {
  const screen = readFileSync(`src/pages/${page}.tsx`, "utf8");
  expect(screen).not.toContain("saveProject(true)");
  expect(screen).toContain("exportProjectJson()");
});
