import { getProjectConstructionUValue } from "../components/modeller/projectConstructionUtils";
import { getMaterialById, searchMaterials } from "../lib/materialsDatabase";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Params } from "../openaec-kit/session";
import type { Room } from "../types";

const rust = vi.hoisted(() => {
  const answers: Record<string, unknown> = { library_read: null };
  (globalThis as Record<string, unknown>).openaecHost = {
    call: async (name: string, input: unknown) => {
      if (name === "library_write") return void (answers.library_read = structuredClone(input));
      if (!(name in answers)) throw new Error(`no ${name}`);
      const answer = answers[name];
      return typeof answer === "function" ? answer(input) : structuredClone(answer);
    },
    readBytes: async () => new Uint8Array([1, 2, 3]),
    writeBytes: async (path: string, _: string, bytes: Uint8Array) => { answers.written = bytes; return path; },
    writeText: async (path: string, _: string, text: string) => { answers.written = text; return path; },
  };
  return answers;
});

import list from "./commands.json";
import { commands } from "./commands";
import { emptyDocument, inputHash, outdated } from "./document";
import { makeEverything } from "./everything";
import { create, getProject, open, run, write } from "./module";
import { getLibrary } from "./library";
import { schemas } from "./schemas";

const inspect = () => structuredClone(getProject());
/** What is in the document, without what only the file knows. */
const content = () => {
  const { paths: _, older: __, ...rest } = inspect();
  // The file has these with their room, so between rooms their order can change.
  const byRoom = (a: { roomId: string; id?: string }, b: { roomId: string; id?: string }) => (a.roomId + a.id! < b.roomId + b.id! ? -1 : 1);
  for (const items of [rest.ventilation.terminals, rest.model.windows, rest.model.doors]) items.sort(byRoom);
  // The older formats have no order for these.
  rest.materials.sort((a, b) => (a.id < b.id ? -1 : 1));
  // A field without a value and one that is not there say the same.
  return JSON.parse(JSON.stringify(rest, (_, value) => (value === null ? undefined : value)));
};

/** Save, open and compare: the text is the same, and so is the document. */
async function reopens() {
  const before = content();
  const text = write("ifcx");
  await open(text, "ifcx");
  expect(content()).toEqual(before);
  expect(write("ifcx")).toBe(text);
}

const isso51Result = (rooms: { id: string; name: string }[]) => ({
  rooms: rooms.map((r) => ({
    room_id: r.id, room_name: r.name, theta_i: 20, transmission: { h_t_exterior: 1.5, h_t_adjacent_rooms: 0, h_t_unheated: 0, h_t_adjacent_buildings: 0, h_t_ground: 0, phi_t: 450, norm_refs: ["§4.1"] },
    infiltration: { h_i: 1, z_i: 1, phi_i: 30 }, ventilation: { h_v: 1, f_v: 1, q_v: 1, phi_v: 200, phi_vent: 200 }, heating_up: { phi_hu: 100, p: 5, a_g: 20 },
    system_losses: { phi_floor_loss: 0, phi_wall_loss: 0, phi_ceiling_loss: 0, phi_system_total: 0 }, total_heat_loss: 780, basis_heat_loss: 680, extra_heat_loss: 100,
  })),
  summary: { total_envelope_loss: 1, total_neighbor_loss: 2, total_ventilation_loss: 3, total_heating_up: 4, total_system_losses: 5, connection_capacity: 6000, collective_contribution: 7 },
});

let ids: Record<string, string>;
beforeEach(async () => {
  create();
  ids = await makeEverything((id, params) => run(id, params));
  rust.calculate = isso51Result(getProject().project.rooms);
  await run("calculation.run", {});
});

describe(".ifcx", () => {
  it("keeps an empty project", async () => {
    create();
    await reopens();
  });

  it("keeps a project with everything in it", () => reopens());

  it("keeps ISSO 53 with its results, also of a room that is gone", async () => {
    await run("norm.switch", { norm: "isso53" });
    const isso53Rooms = getProject().project.rooms.map((r) => ({ roomId: r.id, roomName: r.name, thetaI: 20, phiT: 1, phiV: 2, phiI: 3, phiHu: 4, phiSystem: 0, phiGain: 0, totalHeatLoss: 10, hTExterior: 1, hTAdjacentRooms: 0, hTUnheated: 0, hTAdjacentBuildings: 0, hTGround: 0, hV: 1, hI: 1, qV: 1 }));
    rust.calculate_v2 = { rooms: isso53Rooms, summary: { totalTransmissionLoss: 1, totalBuildingHeatLoss: 20, infiltrationMethodOrigin: "isso53Norm" } };
    await run("calculation.run", {});
    await reopens();
    await run("room.remove", { id: ids.hall });
    expect(getProject().result?.rooms).toHaveLength(2);
    await open(write("ifcx"), "ifcx");
    expect(getProject().result?.rooms).toHaveLength(2);
    expect(outdated(getProject())).toBe(true);
  });

  it("has a definition for each of its own attributes, a UUID for each path and no date", () => {
    const file = JSON.parse(write("ifcx"));
    const names = new Set<string>(file.data.flatMap((n: { attributes?: object }) => Object.keys(n.attributes ?? {})).filter((n: string) => n.startsWith("openaec::heatloss::")));
    expect([...names].filter((n) => !(n in schemas))).toEqual([]);
    expect(file.data.filter((n: { path: string }) => !/^[0-9a-f-]{36}$/.test(n.path))).toEqual([]);
    expect(new Set(file.data.map((n: { path: string }) => n.path)).size).toBe(file.data.length);
    expect(file.header.timestamp).toBe("");
  });

  it("has a node for every room, element and construction, and its numbers where other apps look", () => {
    const { data } = JSON.parse(write("ifcx")) as { data: { path: string; attributes: Record<string, unknown> }[] };
    const living = data.find((n) => n.path === ids.living)!;
    expect(living.attributes).toMatchObject({ "bsi::ifc::class": { code: "IfcSpace" }, "bsi::ifc::prop::Name": "Woonkamer", "bsi::ifc::prop::NetFloorArea": 40.5 });
    expect(living.attributes["openaec::heatloss::roomResult"]).toMatchObject({ total_heat_loss: 780 });
    expect(data.find((n) => n.path === ids.facade)!.attributes["openaec::heatloss::element"]).toMatchObject({ area: 12.3, project_construction_id: ids.wall });
  });

  it("fits its own definitions", () => {
    type Field = { dataType: string; optional?: true; objectRestrictions?: { values: Record<string, Field> }; arrayRestrictions?: { value: Field } };
    const wrong: string[] = [];
    const look = (field: Field, value: unknown, at: string) => {
      const kind = { String: "string", Reference: "string", Real: "number", Integer: "number", Boolean: "boolean" }[field.dataType];
      if (kind ? typeof value !== kind : field.dataType === "Array" ? !Array.isArray(value) : typeof value !== "object") return void wrong.push(`${at} is ${JSON.stringify(value)}`);
      if (field.arrayRestrictions) (value as unknown[]).forEach((v, i) => look(field.arrayRestrictions!.value, v, `${at}[${i}]`));
      const values = field.objectRestrictions?.values;
      if (!values) return;
      const given = value as Record<string, unknown>;
      for (const [name, v] of Object.entries(given)) if (values[name]) look(values[name]!, v, `${at}.${name}`); else wrong.push(`${at}.${name} has no definition`);
      for (const [name, f] of Object.entries(values)) if (!f.optional && !(name in given)) wrong.push(`${at}.${name} is missing`);
    };
    for (const node of JSON.parse(write("ifcx")).data) for (const [name, value] of Object.entries(node.attributes ?? {})) if (schemas[name]) look(schemas[name]!.value as Field, value, name);
    expect(wrong).toEqual([]);
  });

  it("keeps fields that it does not know on the thing they belong to", async () => {
    const file = JSON.parse(write("ifcx"));
    file.data.find((n: { path: string }) => n.path === ids.facade).attributes["openaec::heatloss::element"].colour = "red";
    await open(JSON.stringify(file), "ifcx");
    expect(JSON.parse(write("ifcx")).data.find((n: { path: string }) => n.path === ids.facade).attributes["openaec::heatloss::element"].colour).toBe("red");
  });

  it("opens a file of another app as an empty project, on the project and the building in it", async () => {
    await open(JSON.stringify({ header: { id: "x", ifcxVersion: "ifcx_alpha" }, data: [
      { path: "the-project", children: { b: "the-building" }, attributes: { "bsi::ifc::class": { code: "IfcProject" }, "bsi::ifc::prop::Name": "Van een ander" } },
      { path: "the-building", attributes: { "bsi::ifc::class": { code: "IfcBuilding" } } },
      { path: "space", attributes: { "bsi::ifc::class": { code: "IfcSpace" } } },
    ] }), "ifcx");
    expect(getProject().project.rooms).toEqual([]);
    expect(getProject().project.info.name).toBe("Van een ander");
    const paths = JSON.parse(write("ifcx")).data.map((n: { path: string }) => n.path);
    expect(paths).toEqual(["the-project", "the-building"]);
  });

  it("refuses what is no IFCX, and leaves the project as it was", async () => {
    const before = write("ifcx");
    for (const text of ["", "{", "[]", '{"header": {}}']) await expect(open(text, "ifcx")).rejects.toThrow();
    expect(write("ifcx")).toBe(before);
  });
});

/** For every command that changes the project: what to give it. */
const CHANGES: Record<string, () => Params> = {
  "project.update": () => ({ name: "Anders", client: null }),
  "building.update": () => ({ qv10: 50, c_eff: null, frame_u_value: null }),
  "climate.update": () => ({ theta_e: -7 }),
  "ventilation.update": () => ({ system_type: "system_c", heat_recovery_efficiency: null }),
  "location.update": () => ({ postcode: null, num_storeys: 2 }),
  "norm.set": () => ({ norm: "isso53" }),
  "norm.switch": () => ({ norm: "isso53" }),
  "isso53.updateBuilding": () => ({ thetaMe: 10, heatingUp: { airChanges: "high" } }),
  "isso53.updateRoom": () => ({ id: ids.hall, ruimteType: "verkeersruimte" }),
  "zone.add": () => ({ name: "Zolder" }),
  "zone.update": () => ({ id: ids.zone, name: "BG" }),
  "zone.remove": () => ({ id: ids.zone }),
  "room.add": () => ({ name: "Keuken", function: "kitchen", constructions: [{ description: "Gevel", area: 5 }] }),
  "room.update": () => ({ id: ids.living, zoneId: null, floor_area: 41 }),
  "room.remove": () => ({ id: ids.living }),
  "room.setHeatingSystem": () => ({ system: "radiator_ht" }),
  "element.add": () => ({ roomId: ids.hall, description: "Voordeur" }),
  "element.update": () => ({ id: ids.facade, area: 13, layers: null }),
  "element.remove": () => ({ id: ids.facade }),
  "construction.add": () => ({ name: "Dak", category: "daken", materialType: "masonry", verticalPosition: "ceiling" }),
  "construction.addAll": () => ({ constructions: [{ name: "Vloer", category: "vloeren_plafonds", materialType: "masonry", verticalPosition: "floor", uValue: 0.3 }] }),
  "construction.update": () => ({ id: ids.wall, name: "Gevel nieuw", uValue: 0.18, elements: true }),
  "construction.remove": () => ({ id: ids.wall }),
  "rcSheet.update": () => ({ sheet: null }),
  "ventilationBalance.setSystem": () => ({ system: "C" }),
  "ventilationBalance.updateRoom": () => ({ id: ids.hall, occupancy: 2 }),
  "terminal.add": () => ({ roomId: ids.hall, type: "supply" }),
  "terminal.update": () => ({ id: getProject().ventilation.terminals[0]!.id, flowDm3s: 20 }),
  "terminal.remove": () => ({ id: getProject().ventilation.terminals[0]!.id }),
  "ventilationUnit.add": () => ({ type: "mv", fabrikant: "Itho", model: "CVE", capaciteitM3h: 400, count: 1 }),
  "ventilationUnit.update": () => ({ id: "zehnder-q350", count: 0 }),
  "ventilationUnit.remove": () => ({ id: "zehnder-q350" }),
  "energy.update": () => ({ cooling: null, pv: [] }),
  "energy.clear": () => ({}),
  "beng.update": () => ({ window_defs: [{ kind: "deur", u_w_per_m2k: 1.4, area_m2: 2 }] }),
  "beng.clear": () => ({}),
  "tojuli.update": () => ({ system: { type: "free_cooling", factor: 8 }, product: null, shading_factor: 0.5 }),
  "tojuli.clear": () => ({}),
  "cooling.update": () => ({ living_area_m2: 91 }),
  "cooling.clear": () => ({}),
  "rainwater.update": () => ({ rainIntensityLpMinM2: 3, uvSystemCapacityLpMin: null }),
  "rainwater.addSurface": () => ({ name: "Dakkapel" }),
  "rainwater.updateSurface": () => ({ id: ids.roof, lengthM: 11, pitchDeg: 30 }),
  "rainwater.removeSurface": () => ({ id: ids.roof }),
  "rainwater.clear": () => ({}),
  "ramp.update": () => ({ hoogteMm: 2800, hellingOverridePercent: null }),
  "ramp.clear": () => ({}),
  "report.update": () => ({ toc: true, tojuli: true }),
  "calculation.run": () => { (rust.calculate as { summary: { connection_capacity: number } }).summary.connection_capacity = 1; return {}; },
  "model.addRoom": () => ({ name: "Berging", polygon: [{ x: 0, y: 0 }], floor: 0 }),
  "model.updateRoom": () => ({ id: ids.drawn, height: 3000 }),
  "model.removeRoom": () => ({ id: ids.drawn }),
  "model.changeRooms": () => ({ remove: [ids.drawn], add: [{ name: "A", polygon: [{ x: 0, y: 0 }], floor: 0 }, { name: "B", polygon: [{ x: 1, y: 0 }], floor: 0 }], update: [{ id: ids.bedroom, name: "Kamer" }] }),
  "model.addWindow": () => ({ roomId: ids.bedroom, wallIndex: 0, offset: 10, width: 500 }),
  "model.updateWindow": () => ({ id: ids.window, width: 1000 }),
  "model.removeWindow": () => ({ id: ids.window }),
  "model.addDoor": () => ({ roomId: ids.bedroom, wallIndex: 1, offset: 10, width: 900 }),
  "model.updateDoor": () => ({ id: ids.door, swing: "left" }),
  "model.removeDoor": () => ({ id: ids.door }),
  "model.assign": () => ({ roomId: ids.bedroom, part: "wall", wallIndex: 2, boundary: "ground" }),
  "model.import": () => ({ rooms: [{ name: "Uit IFC", polygon: [{ x: 0, y: 0 }], floor: 0, height: 2500, function: "custom" }], boundaries: { "0.01:0": "interior" } }),
  "model.clear": () => ({}),
  "model.setUnderlay": () => ({ dataUrl: "data:,", fileName: "x.png", width: 1, height: 1 }),
  "model.updateUnderlay": () => ({ opacity: 0.7 }),
  "model.removeUnderlay": () => ({}),
  "project.import": () => ({
    project: { ...inspect().project, info: { name: "Geïmporteerd" } }, constructions: inspect().model.projectConstructions,
    boundaries: [{ id: "c-1", roomId: ids.living, adjacentRoomId: "outside", orientation: "wall", boundaryCondition: "exterior", area_m2: 12, compass: "N" }],
    geometry: { roomPolygons: [{ roomId: ids.living, polygon: [[0, 0], [1, 0], [1, 1]], level: "BG", heightM: 2.6, floorZ: 0 }], trueNorthDeg: 12, constructionGeometries: [{ id: "c-1", vertices: [[0, 0, 0], [1, 0, 0], [1, 0, 1]] }], openingGeometries: [{ id: "c-1", vertices: [[0, 0, 0]] }] },
  }),
  "project.importVabi": () => { rust.import_vabi = { ...inspect().project, info: { name: "Vabi" } }; return { path: "a.vp" }; },
  "project.importUniec": () => {
    rust.import_uniec3 = { project: { schema_version: 2, shared: { name: "Uniec", building_type: { kind: "woning", subtype: "detached" } }, geometry: { spaces: [] }, calcs: {}, energy: { pv: [{ peak_power_kwp: 1, azimuth_degrees: 1, tilt_degrees: 1 }] }, beng_geometry: { zones: [{ id: "z", a_g_m2: 1, gevels: [] }] } }, certified: { beng1_kwh_m2_jr: 50, energy_label: "A+++" }, warnings: ["let op"] };
    return { path: "a.uniec3" };
  },
};
/** The session does these itself, or the screen (lib/serverCommands.ts, store/reconstructionStore.ts). */
const SESSION = /^(file|edit|document|app|server|reconstruction)\./;

describe("two people who both add something", () => {
  /** What one of them adds to the same file, as the nodes that came with it. */
  const adding = async (start: string, id: string, params: Params) => {
    await open(start, "ifcx");
    const were = new Set((JSON.parse(start) as { data: { path: string }[] }).data.map((n) => n.path));
    await run(id, params);
    return (JSON.parse(write("ifcx")) as { data: { path: string }[] }).data.filter((n) => !were.has(n.path));
  };

  it.each([
    ["model.addRoom", { name: "Berging", polygon: [{ x: 0, y: 0 }], floor: 0 }],
    ["room.add", { id: "0.02", name: "Berging" }],
    ["beng.update", { opaque_defs: [{ id: "OP-9", kind: "dak", thermal: { rc: 6 } }] }],
  ] as [string, Params][])("%s: both are there, and both open", async (id, params) => {
    const start = write("ifcx");
    const [one, other] = [await adding(start, id, params), await adding(start, id, params)];
    expect(one).toHaveLength(1);
    expect(other).toHaveLength(1);
    expect(one[0]!.path).not.toBe(other[0]!.path);
    // Their files together, as openaec-file merges them: both nodes, below the same parent.
    const both = JSON.parse(write("ifcx")) as { data: { path: string; children?: Record<string, string> }[] };
    const parent = both.data.find((n) => n.children && other[0]!.path in n.children)!;
    parent.children![one[0]!.path] = one[0]!.path;
    both.data.push(one[0]!);
    await open(JSON.stringify(both), "ifcx");
    const { model, project, bengGeometry } = getProject();
    if (id === "model.addRoom") expect(model.rooms.filter((r) => r.number === "0.02")).toHaveLength(2);
    if (id === "room.add") expect(project.rooms.filter((r) => r.name === "Berging")).toHaveLength(2);
    if (id === "beng.update") expect(bengGeometry!.opaque_defs!.filter((d) => d.kind === "dak")).toHaveLength(2);
    await reopens();
  });
});

describe("the commands", () => {
  it("keeps every other command available without a window", () => {
    const needsWindow = list.filter((command) => command.needsApp).map((command) => command.id);
    expect(needsWindow.sort()).toEqual([
      "document.select", "app.screenshot",
      // These still depend on the signed-in web session or the IFC worker in the open app.
      "server.list", "server.open", "server.save", "server.reload", "server.duplicate", "server.delete",
      "reconstruction.run", "reconstruction.stop", "reconstruction.export", "reconstruction.compare",
    ].sort());
  });

  it("are the ones of the list, and every one that changes something is tried here", () => {
    const own = list.filter((c) => !SESSION.test(c.id));
    expect(Object.keys(commands).filter((id) => !SESSION.test(id)).sort()).toEqual(own.map((c) => c.id).sort());
    expect(Object.keys(CHANGES).sort()).toEqual(own.filter((c) => c.changes).map((c) => c.id).sort());
  });

  it.each(Object.keys(CHANGES))("%s changes the project, and that is still there after saving", async (id) => {
    const params = CHANGES[id]!();
    const before = write("ifcx");
    await run(id, params);
    expect(write("ifcx")).not.toBe(before);
    await reopens();
  });

  it("can be taken back: the project opens again as it was", async () => {
    const before = write("ifcx");
    await run("room.remove", { id: ids.living });
    await open(before, "ifcx");
    expect(write("ifcx")).toBe(before);
  });

  it.each([
    ["room.update", { id: "nowhere", name: "x" }, /no room nowhere/],
    ["element.add", { roomId: "nowhere" }, /no room nowhere/],
    ["terminal.add", { roomId: "nowhere", type: "supply" }, /no room nowhere/],
  ])("%s with %j says what is wrong", async (id, params, why) => {
    const before = write("ifcx");
    await expect(run(id, params as Params)).rejects.toThrow(why);
    expect(write("ifcx")).toBe(before);
  });

  it("know when the result is of before the last change", async () => {
    expect(outdated(getProject())).toBe(false);
    await run("project.update", { notes: "Alleen tekst" });
    expect(outdated(getProject())).toBe(false);
    await run("element.update", { id: ids.facade, area: 99 });
    expect(outdated(getProject())).toBe(true);
    const hash = inputHash(getProject());
    await open(write("ifcx"), "ifcx");
    expect(inputHash(getProject())).toBe(hash);
  });

  it("give a preview, also with odd names", async () => {
    await run("room.update", { id: ids.hall, name: "<script>" });
    const { html } = (await run("document.preview", {})) as { html: string };
    expect(html).toContain("Woonkamer");
    expect(html).toContain("780");
    expect(html).not.toContain("<script>");
  });
});

describe("the library", () => {
  const OWN = { name: "Kalkhennep", category: "isolatie_natuurlijk", lambda: 0.07, mu: 5, rho: 330 };
  const layered = (materialId: string) => ({ name: "Muur", category: "wanden", materialType: "masonry", verticalPosition: "wall", layers: [{ materialId, thickness: 200 }] });
  const lambdaOf = (id: string) => getProject().materials.find((m) => m.id === id)?.lambda;
  beforeEach(() => { rust.library_read = null; });

  it("is not in the project, but what the project uses is, with its values", async () => {
    const before = write("ifcx");
    const { id } = (await run("material.add", OWN)) as { id: string };
    expect(write("ifcx")).toBe(before);
    await run("construction.add", layered(id));
    expect(lambdaOf(id)).toBe(0.07);
    await reopens();
    // Another computer has no such material, and here it can change: the project keeps what it was calculated with.
    await run("material.update", { id, lambda: 0.5 });
    await open(write("ifcx"), "ifcx");
    expect(lambdaOf(id)).toBe(0.07);
    for (const kind of ["ifcenergy", "json"]) {
      await open(write(kind), kind);
      expect(lambdaOf(id)).toBe(0.07);
    }
  });

  it("keeps only what differs from the built-in ones, and takes it back", async () => {
    const { length: count } = ((await run("material.list", {})) as { materials: unknown[] }).materials;
    await run("material.update", { id: "hout-osb", name: "OSB van mij" });
    await run("material.remove", { id: "hout-naaldhout" });
    const { id } = (await run("catalogue.duplicate", { id: "plat-dak-nieuwbouw" })) as { id: string };
    expect(rust.library_read).toMatchObject({
      materials: { customMaterials: [], modifiedBuiltIns: [{ id: "hout-osb", name: "OSB van mij" }], deletedBuiltInIds: ["hout-naaldhout"] },
      catalogue: { customEntries: [{ id }], modifiedBuiltIns: [], deletedBuiltInIds: [] },
    });
    const { materials } = (await run("material.list", { search: "osb mij" })) as { materials: unknown[] };
    expect(materials).toHaveLength(1);
    await run("material.reset", { id: "hout-osb" });
    await run("material.reset", { id: "hout-naaldhout" });
    await run("catalogue.remove", { id });
    expect(rust.library_read).toMatchObject({ materials: { modifiedBuiltIns: [], deletedBuiltInIds: [] }, catalogue: { customEntries: [] } });
    expect(getLibrary().materials).toHaveLength(count);
    await expect(run("material.update", { id: "nowhere", name: "x" })).rejects.toThrow(/no material nowhere/);
  });

  it("gives the drawing a copy of an own construction", async () => {
    const { id } = (await run("catalogue.add", { ...layered("hout-osb"), uValue: 0.4 })) as { id: string };
    await run("model.assign", { roomId: ids.bedroom, part: "floor", construction: id });
    const copy = getProject().model.projectConstructions.find((c) => c.catalogueSourceId === id)!;
    expect(getProject().model.floorConstructions[ids.bedroom!]).toBe(copy.id);
    await reopens();
  });

  it("that cannot be read is not written over", async () => {
    rust.library_read = () => { throw new Error("The library cannot be read"); };
    await expect(run("material.add", OWN)).rejects.toThrow(/cannot be read/);
    expect(typeof rust.library_read).toBe("function");
  });
});

describe("the reports", () => {
  type Made = { format: string; orientation: string; sections: { title: string }[] };
  let made: Made;
  beforeEach(() => {
    rust.report_pdf = (report: unknown) => { made = report as Made; return btoa("%PDF"); };
    rust.svg_png = { data: "", widthPx: 10, heightPx: 10 };
    rust.simplified_cooling = {};
  });
  const pdf = () => new TextDecoder().decode(rust.written as Uint8Array);

  it("export has what the project says, and what is asked for only this time", async () => {
    expect(await run("report.export", { path: "a.pdf" })).toEqual({ path: "a.pdf" });
    expect(pdf()).toBe("%PDF");
    expect(made).toMatchObject({ format: "A3", orientation: "landscape" });
    const count = made.sections.length;
    const before = write("ifcx");
    await run("report.export", { path: "a.pdf", perVertrek: false, constructies: false, pageSize: "A4" });
    expect(made.format).toBe("A4");
    expect(made.sections.length).toBeLessThan(count);
    expect(write("ifcx")).toBe(before);
    await run("room.update", { id: ids.living, floor_area: 60 });
    await expect(run("report.preview", {})).rejects.toThrow(/calculation.run/);
  });

  it("of the ventilation, a construction and a window", async () => {
    await run("report.ventilation", { path: "v.pdf" });
    await run("report.construction", { path: "c.pdf" });
    await run("report.construction", { path: "c.pdf", id: ids.wall });
    const pane = getProject().project.rooms.flatMap((r) => r.constructions).find((c) => c.uw_breakdown)!;
    await run("report.window", { path: "w.pdf", id: pane.id });
    await expect(run("report.construction", { path: "c.pdf", id: "nowhere" })).rejects.toThrow(/no construction nowhere/);
    await expect(run("report.window", { path: "w.pdf" })).rejects.toThrow(/no window/);
  });

  it("needs a result", async () => {
    create();
    await expect(run("report.export", { path: "a.pdf" })).rejects.toThrow(/calculate first/);
  });
});

it("writes the drawing and the geometry as files of their own", async () => {
  await run("model.export", { path: "a.ifcx" });
  expect(JSON.parse(rust.written as string).data.length).toBeGreaterThan(2);
  await run("project.exportStep", { path: "a.ifc" });
  expect(rust.written).toMatch(/^ISO-10303-21/);
});

it("calculates the small ones from the project", async () => {
  expect(await run("rainwater.calculate", {})).toBeTruthy();
  expect(await run("ramp.calculate", {})).toBeTruthy();
  rust.simplified_cooling = (input: unknown) => input;
  expect(await run("calculation.cooling", { peak_hour: 12 })).toMatchObject({ living_area_m2: 90, peak_hour: 12, other_area_m2: 40 });
  rust.tojuli_calculate = ({ inputs }: { inputs: unknown }) => inputs;
  const inputs = await run("calculation.tojuli", {});
  expect(inputs).toMatchObject({ cooling_setpoint_c: 25 });
  expect(inputs).not.toHaveProperty("product");
});

describe("the older formats", () => {
  it.each(["ifcenergy", "json"])(".%s keeps everything, and its own text", async (kind) => {
    const before = content();
    const text = write(kind);
    await open(text, kind);
    const { id: _, ...rest } = content();
    const { id: __, ...was } = before;
    expect(rest).toEqual(was);
    await open(write("ifcx"), "ifcx");
    const first = write(kind);
    await open(first, kind);
    expect(write(kind)).toBe(first);
    // Undo and tabs keep the document as .ifcx, and it still goes back into its own format.
    await open(write("ifcx"), "ifcx");
    expect(JSON.parse(write(kind))).toEqual(JSON.parse(first));
  });

  it(".ifcenergy keeps what other software put around the project, and what it does not know in it", async () => {
    const file = JSON.parse(write("ifcenergy"));
    const project = file.data[0];
    project.attributes["isso51::envelope::v1"].exportedAt = "2026-05-10T10:00:00.000Z";
    project.attributes["isso51::envelope::v1"].later = { version: 2 };
    project.attributes["isso51::envelope::v1"].modeller.layers = ["a"];
    file.data.push({ path: "of-another", attributes: { "example::x": 1 } });
    const text = JSON.stringify(file, null, 1).replace('"example::x": 1', '"example::x": 1.10000000000000000001');
    await open(text, "ifcenergy");
    await open(write("ifcx"), "ifcx");
    await run("project.update", { name: "Anders" });
    const after = write("ifcenergy");
    expect(after).toContain("1.10000000000000000001");
    const envelope = JSON.parse(after).data[0].attributes["isso51::envelope::v1"];
    expect(envelope).toMatchObject({ exportedAt: "2026-05-10T10:00:00.000Z", later: { version: 2 }, project: { info: { name: "Anders" } } });
    expect(envelope.modeller.layers).toEqual(["a"]);
  });

  it("does not make constructions again for a file that has them", async () => {
    await open(write("ifcenergy"), "ifcenergy");
    const count = getProject().model.projectConstructions.length;
    await open(write("ifcenergy"), "ifcenergy");
    expect(getProject().model.projectConstructions).toHaveLength(count);
  });

  it("opens an .ifcenergy file that was called .ifcx", async () => {
    const text = write("ifcenergy");
    await open(text, "ifcx");
    expect(getProject().project.rooms).toHaveLength(2);
    await reopens();
  });

  it("sends a thermal export to the import", async () => {
    await expect(open(JSON.stringify({ source: "revit-eam", rooms: [] }), "json")).rejects.toThrow(/thermal/);
  });

  // The projects in the repository, all of them bare projects or envelopes of an older version.
  const folders = ["tests/fixtures", "tests/verification"].map((f) => resolve(__dirname, "../../..", f));
  const files = folders.flatMap((folder) => readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((f) => /\.(json|ifcenergy)$/.test(f)).map((f) => resolve(folder, f)))
    .filter((f) => { const found = JSON.parse(readFileSync(f, "utf8")); return Array.isArray((found.project ?? found).rooms) && (found.project ?? found).building?.qv10 !== undefined; });
  it("finds projects to open", () => expect(files.length).toBeGreaterThan(3));
  it.each(files)("opens %s", async (file) => {
    const text = readFileSync(file, "utf8");
    await open(text, file.split(".").pop()!);
    const raw = JSON.parse(text);
    const rooms = (raw.project ?? raw).rooms as Room[];
    expect(getProject().project.rooms.map((r) => [r.id, r.floor_area, r.constructions.length])).toEqual(rooms.map((r) => [r.id, r.floor_area, r.constructions.length]));
    const same = write("ifcx");
    await open(text, file.split(".").pop()!);
    expect(write("ifcx")).toBe(same);
    await reopens();
  });
});

it("a new project is not the same project", () => expect(emptyDocument().id).not.toBe(emptyDocument().id));

describe("project data regressions", () => {
  it("recalculates the U-value of linked elements for changed layers", async () => {
    const layers = [{ materialId: "isolatie-kunststof-pir", thickness: 200 }];
    await run("construction.update", { id: ids.wall, layers, elements: true });
    const construction = getProject().model.projectConstructions.find((c) => c.id === ids.wall)!;
    const facade = getProject().project.rooms.flatMap((r) => r.constructions).find((c) => c.id === ids.facade)!;
    expect(facade.u_value).toBe(getProjectConstructionUValue(construction));
    expect(facade.u_value).not.toBe(0.21);
  });

  it("refuses reports on older results with unknown inputs", async () => {
    const file = JSON.parse(write("json"));
    delete file.calculatedFrom;
    await open(JSON.stringify(file), "json");
    expect(outdated(getProject())).toBe(true);
    await expect(run("report.export", { path: "old.pdf" })).rejects.toThrow(/calculation.run/);
  });

  it("refuses to render a result of a different norm", async () => {
    await run("norm.switch", { norm: "isso53" });
    await expect(run("report.preview", {})).rejects.toThrow(/calculation.run/);
  });

  it("keeps unknown project fields across older JSON, IFCX and JSON", async () => {
    const file = JSON.parse(write("json"));
    file.project.future = { values: [0, false, "x", null] };
    await open(JSON.stringify(file), "json");
    await open(write("ifcx"), "ifcx");
    expect(JSON.parse(write("json")).project.future).toEqual(file.project.future);
  });

  it("uses changed built-ins and excludes removed ones from new calculations and the picker", async () => {
    rust.library_read = null;
    create();
    try {
      await run("material.update", { id: "hout-osb", lambda: 0.72 });
      await run("material.remove", { id: "hout-naaldhout" });
      expect(getMaterialById("hout-osb")?.lambda).toBe(0.72);
      expect(searchMaterials("").find(m => m.id === "hout-osb")?.lambda).toBe(0.72);
      expect(getMaterialById("hout-naaldhout")).toBeUndefined();
      expect(searchMaterials("").some(m => m.id === "hout-naaldhout")).toBe(false);
    } finally {
      await run("material.reset", { id: "hout-osb" });
      await run("material.reset", { id: "hout-naaldhout" });
    }
  });

  it("exports a standalone .heatloss.json with the result without changing the project", async () => {
    const before = write("ifcx");
    await run("project.exportJson", { path: "test.heatloss.json" });
    expect(JSON.parse(String(rust.written))).toMatchObject({ schema: "isso51-project-v1", project: { info: { name: "Alles in één" } }, result: getProject().result });
    expect(write("ifcx")).toBe(before);
  });

  it("escapes floor area and temperature in HTML preview even for untyped input", async () => {
    const file = JSON.parse(write("json"));
    file.project.rooms[0].floor_area = "<area>";
    file.result.rooms[0].theta_i = "<temp>";
    await open(JSON.stringify(file), "json");
    const { html } = await run("document.preview", {}) as { html: string };
    expect(html).not.toMatch(/<(area|temp)>/);
    expect(html).toContain("&#60;temp&#62;");
  });
});

describe("calculation inputs across sessions", () => {
  it("only needs a readable library for missing materials or library commands", async () => {
    const before = rust.library_read;
    const read = vi.fn(() => { throw new Error("Unreadable library"); });
    try {
      rust.library_read = read;
      vi.resetModules();
      const fresh = await import("./module");
      await fresh.open(write("ifcx"), "ifcx");
      await fresh.run("project.update", { name: "Recovered" });
      await fresh.run("construction.update", { id: ids.wall, elements: true });
      expect(read).not.toHaveBeenCalled();
      const file = JSON.parse(fresh.write("json"));
      file.materials = [];
      file.project_constructions[0].layers = [{ materialId: "hout-osb", thickness: 100 }];
      await expect(fresh.open(JSON.stringify(file), "json")).rejects.toThrow("Unreadable library");
      expect(fresh.getProject().project.info.name).toBe("Recovered");
      await expect(fresh.run("material.list", {})).rejects.toThrow("Unreadable library");
    } finally { rust.library_read = before; }
  });

  it.each(["json", "ifcenergy"])("keeps an explicit empty construction list and fresh result in %s", async kind => {
    for (const { id } of getProject().model.projectConstructions) await run("construction.remove", { id });
    expect(getProject().project.rooms.some(r => r.constructions.length)).toBe(true);
    await run("calculation.run", {});
    await open(write(kind), kind);
    expect(getProject().model.projectConstructions).toHaveLength(0);
    expect(outdated(getProject())).toBe(false);
  });

  it.each([false, null])("clears supply temperature only when recovery changes from on to %s", async off => {
    await run("ventilation.update", { has_heat_recovery: false, supply_temperature: 19 });
    await run("ventilation.update", { has_heat_recovery: off });
    expect(getProject().project.ventilation.supply_temperature).toBe(19);
    await run("ventilation.update", { has_heat_recovery: true });
    await run("ventilation.update", { has_heat_recovery: off });
    expect(getProject().project.ventilation.supply_temperature).toBeUndefined();
    await run("ventilation.update", { has_heat_recovery: true });
    await run("ventilation.update", { has_heat_recovery: off, supply_temperature: 17 });
    expect(getProject().project.ventilation.supply_temperature).toBe(17);
  });

  it("uses the edited material on the very first open in a fresh session", async () => {
    const file = JSON.parse(write("json"));
    const layers = [{ materialId: "hout-osb", thickness: 100 }];
    file.project_constructions.find((pc: { id: string }) => pc.id === ids.wall).layers = layers;
    const osb = getMaterialById("hout-osb")!;
    const before = rust.library_read;
    try {
      rust.library_read = { materials: { modifiedBuiltIns: [{ ...osb, lambda: 0.72 }] } };
      vi.resetModules();
      const fresh = await import("./module");
      await fresh.open(JSON.stringify(file), "json");
      expect(fresh.getProject().materials.find(m => m.id === "hout-osb")?.lambda).toBe(0.72);
      await fresh.run("construction.update", { id: ids.wall, elements: true });
      const facade = fresh.getProject().project.rooms.flatMap(r => r.constructions).find(c => c.id === ids.facade);
      expect(facade?.u_value).toBe(3.237);
    } finally { rust.library_read = before; }
  });

  it("reports a given sheet with the edited material in a fresh session", async () => {
    const osb = getMaterialById("hout-osb")!;
    const { library_read: before, report_pdf: report } = rust;
    const reportWith = async (read: unknown) => {
      let data = "";
      rust.library_read = read;
      rust.report_pdf = (input: unknown) => { data = JSON.stringify(input); return btoa("%PDF"); }; rust.svg_png = { data: "", widthPx: 10, heightPx: 10 };
      vi.resetModules();
      const fresh = await import("./module");
      await fresh.run("report.construction", { path: "rc.pdf", sheet: { layers: [{ materialId: "hout-osb", thickness: 100 }] } });
      return data;
    };
    try {
      const edited = await reportWith({ materials: { modifiedBuiltIns: [{ ...osb, lambda: 0.72 }] } });
      expect(edited).toMatch(/0[.,]72/);
      expect(await reportWith(null)).not.toMatch(/0[.,]72/);
    } finally { Object.assign(rust, { library_read: before, report_pdf: report }); }
  });

  it("updates the linked frame and invalidates the calculation on a direct U-value edit", async () => {
    await run("construction.update", { id: ids.glass, uValue: 0.7 });
    const window = getProject().project.rooms.flatMap(r => r.constructions).find(c => c.project_construction_id === ids.glass);
    expect(window?.u_value).toBe(0.7);
    expect(window?.description).toBe("Raam");
    expect(outdated(getProject())).toBe(true);
  });

  it("keeps different layers separate when linking same-name imported constructions", async () => {
    const file = JSON.parse(write("json"));
    const room = file.project.rooms.find((room: Room) => room.id === ids.living);
    const wall = room.constructions[0];
    const other = { ...wall, id: "other", layers: [{ materialId: "hout-osb", thickness: 100 }] };
    room.constructions = [wall, other];
    delete file.project_constructions;
    await open(JSON.stringify(file), "json");
    const [a, b] = getProject().project.rooms.find(r => r.id === room.id)!.constructions;
    expect(a!.project_construction_id).not.toEqual(b!.project_construction_id);
  });

  it.each(["json", "ifcenergy"])("keeps a fresh calculation current after reopening .%s with default infiltration", async (kind) => {
    await run("building.update", { infiltration_method: null });
    await run("calculation.run", {});
    await open(write(kind), kind);
    expect(outdated(getProject())).toBe(false);
    await run("building.update", { infiltration_method: "vabi_compat" });
    expect(outdated(getProject())).toBe(true);
  });

  it("round-trips extra isso53 fields through IFCX even on an ISSO 51 project", async () => {
    const file = JSON.parse(write("json"));
    file.isso53 = { future: { steps: [0, false, null] } };
    await open(JSON.stringify(file), "json");
    await open(write("ifcx"), "ifcx");
    expect(JSON.parse(write("json")).isso53?.future).toEqual(file.isso53.future);
  });

  it("clears the hidden supply temperature when heat recovery is turned off", async () => {
    await run("ventilation.update", { has_heat_recovery: true, supply_temperature: 19 });
    await run("ventilation.update", { has_heat_recovery: false, heat_recovery_efficiency: null });
    expect(getProject().project.ventilation.supply_temperature).toBeUndefined();
  });
});

it("exports a model imported without a height with the usual 2600 mm ceiling", async () => {
  await run("model.import", { rooms: [{ name: "Room", floor: 0, polygon: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }] }] });
  await run("model.export", { path: "rooms.ifcx" });
  const points = JSON.parse(rust.written as string).data.flatMap((entry: any) => Object.values(entry.attributes ?? {}))
    .find((attr: any) => Array.isArray(attr?.points)).points;
  expect(points).not.toContain(null);
  expect(points).toContain(2600);
});
