// What each command does to the document. A command gets the document and gives the new one, and sometimes an answer; it
// never changes the one it got, so the screen sees what is different. commands.json says what they take.
import { BOUNDARY_TYPE_LABELS, roomNumber, type ModelRoom, type ProjectConstruction } from "../components/modeller/types";
import { modelToIfcx } from "../components/modeller/ifcx-builder";
import { getProjectConstructionUValue, normalizeProjectConstructionUValue } from "../components/modeller/projectConstructionUtils";
import { host } from "../openaec-kit/host";
import { newId } from "../openaec-kit/ids";
import type { Params } from "../openaec-kit/session";
import { prepareProjectForCalculation } from "../lib/frameOverride";
import { calculateHellingbaan, getGarageType } from "../lib/hellingbaanCalculation";
import { calculateHwa } from "../lib/hwaCalculation";
import { generateIfcStepFromProject } from "../lib/ifcStepGenerator";
import {
  deriveIsso51BuildingTypeFromIsso53, deriveIsso53BuildingFromIsso51, deriveIsso53RoomsFromIsso51, isIsso51Heating, isIsso53Heating,
  LOSSY_51_TO_53_HEATING_KEYS, LOSSY_53_TO_51_HEATING_KEYS, mapHeatingSystem, mapRoom53To51,
} from "../lib/normSwitch";
import { buildV2Payload, buildV2PayloadIsso53, splitV2ForStore } from "../lib/projectV2Migration";
import { calculateUw, fromUwBreakdown } from "../lib/uwCalculation";
import { createConstruction, createRoom } from "../lib/roomDefaults";
import type { ConstructionElement, HeatingSystem, Project, Room } from "../types";
import type { BengResult, EnergyInput } from "../types/beng";
import type { BengGeometry } from "../types/bengGeometry";
import type { UwBreakdown } from "../types/project";
import type { HellingbaanInput } from "../types/hellingbaan";
import { DEFAULT_COOLING, DEFAULT_RAINWATER, DEFAULT_RAMP, DEFAULT_REPORT, DEFAULT_TOJULI, newRoofSurface } from "../types/inputs";
import type { Uniec3ImportResult } from "../types/uniec";
import { DEFAULT_ISSO53_BUILDING, DEFAULT_ISSO53_ROOM, DEFAULT_SHARED_EXTRA, type ActiveNorm, type Isso53RoomState } from "../types/projectV2";
import { DEFAULT_BBL_FUNCTION, type VentilationRoomState, type VentilationState, type VentilationTerminal, type VentilationUnit } from "../types/ventilation";
import list from "./commands.json";
import { changed, emptyDocument, emptyModel, inputHash, outdated, type HeatlossDocument, type Model, type Result } from "./document";
import { pathOf, UUID } from "./ifcx";
import { missingMaterials } from "./materials";
import { catalogueCommands, getLibrary, isModified, materialCommands, ready } from "./library";
import { linkConstructions, normOf, readProject, writeOlder } from "./older";
import { preview } from "./preview";
import { constructionReport, exportReport, previewReport, ventilationReport, windowReport } from "./reports";

const params = new Map((list as { id: string; params: { required?: string[] } }[]).map((c) => [c.id, c.params]));
/** What a new thing cannot do without cannot be taken away from one either. A room and an element have a usual value for it. */
export function needed(id: string, given: Params): void {
  if (!id.includes(".update") || /^(room|element)\./.test(id)) return;
  const gone = params.get(id.replace(".update", ".add"))?.required?.find((name) => name in given && given[name] == null);
  if (gone) throw new Error(`${id}: ${gone} cannot be taken away.`);
}

type Doc = HeatlossDocument;
/** The new document, and the answer when there is one. */
type Done = Doc | [Doc, unknown];
type Command = (doc: Doc, params: Params) => Done | Promise<Done>;

const text = (value: unknown) => String(value);

const { building_type, qv10, total_floor_area, security_class } = emptyDocument("").project.building;
const BUILDING = { building_type, qv10, total_floor_area, security_class };
const VENTILATION = { system_type: "system_c" };
const ROOM = { name: "", function: "living_room", floor_area: 0, heating_system: "radiator_ht" };
const ELEMENT = { description: "", area: 0, u_value: 0, boundary_type: "exterior", material_type: "masonry" };

/** The list with one of its things changed. */
function change<T extends { id?: string | null }>(items: T[], id: unknown, what: string, to: (item: T) => T): T[] {
  if (!items.some((item) => item.id === id)) throw new Error(`There is no ${what} ${text(id)}.`);
  return items.map((item) => (item.id === id ? to(item) : item));
}

function without<T extends { id?: string | null }>(items: T[], id: unknown, what: string): T[] {
  if (!items.some((item) => item.id === id)) throw new Error(`There is no ${what} ${text(id)}.`);
  return items.filter((item) => item.id !== id);
}

const withProject = (doc: Doc, project: Partial<Project>): Doc => ({ ...doc, project: { ...doc.project, ...project } });
const withModel = (doc: Doc, model: Partial<Model>): Doc => ({ ...doc, model: { ...doc.model, ...model } });
const withBalance = (doc: Doc, balance: Partial<VentilationState>): Doc => ({ ...doc, ventilation: { ...doc.ventilation, ...balance } });
const leaveOut = <T>(record: Record<string, T>, gone: (key: string, value: T) => boolean) => Object.fromEntries(Object.entries(record).filter(([key, value]) => !gone(key, value)));
const room = (doc: Doc, id: unknown) => {
  const found = doc.project.rooms.find((r) => r.id === id);
  if (!found) throw new Error(`There is no room ${text(id)}.`);
  return found;
};

/** The room of an element. Two rooms of an imported project can have an element with the same id. */
function roomOf(doc: Doc, { id, roomId }: Params): Room {
  const rooms = doc.project.rooms.filter((r) => (roomId == null || r.id === roomId) && r.constructions.some((c) => c.id === id));
  if (!rooms[0]) throw new Error(`There is no element ${text(id)}${roomId == null ? "" : ` in room ${text(roomId)}`}.`);
  if (rooms.length > 1) throw new Error(`These rooms all have an element ${text(id)}: ${rooms.map((r) => r.id).join(", ")}. Give roomId.`);
  return rooms[0];
}

/**
 * A new thing gets a path of its own, also when it came with an id such as "OP-2": two people who both make an OP-2 then have two.
 * Only what comes from an older file has a path that follows from its id.
 */
function withPaths(doc: Doc, kind: string, was: { id: string }[] | null | undefined, now: { id: string }[] | null | undefined): Doc {
  const made = (now ?? []).filter(({ id }) => !UUID.test(id) && !was?.some((one) => one.id === id));
  return made.length ? { ...doc, paths: { ...doc.paths, ...Object.fromEntries(made.map(({ id }) => [`${kind}:${id}`, newId()])) } } : doc;
}

// Keep supplied window results and derive missing ones as in the report.
function completeWindow(element: ConstructionElement): ConstructionElement {
  const w = element.uw_breakdown;
  if (!w || (w.a_g_m2 != null && w.a_f_m2 != null && w.l_g_m != null && w.u_w != null)) return element;
  const { geometry, u_w } = calculateUw(fromUwBreakdown(w));
  return { ...element, uw_breakdown: {
    ...w, a_g_m2: w.a_g_m2 ?? geometry.a_g_m2, a_f_m2: w.a_f_m2 ?? geometry.a_f_m2,
    l_g_m: w.l_g_m ?? geometry.l_g_m, u_w: w.u_w ?? u_w,
  } };
}

function editElement(current: ConstructionElement, fields: Params) {
  const next = changed(current, fields, ELEMENT);
  return fields.uw_breakdown ? completeWindow(next) : next;
}

const element = (fields: Params) => editElement({ ...createConstruction(), id: newId() }, fields);
const DRAWN_DEFAULTS = { function: "custom", height: 2600 } as const;

/** The number a drawn room gets: the floor, and the next one on it. */
function nextNumber(rooms: ModelRoom[], floor: number): string {
  const numbers = rooms.map(roomNumber).filter((n) => n.startsWith(`${floor}.`)).map((n) => parseInt(n.slice(`${floor}.`.length), 10)).filter((n) => !Number.isNaN(n));
  return `${floor}.${String(Math.max(0, ...numbers) + 1).padStart(2, "0")}`;
}

function addDrawn(doc: Doc, given: Params[]): [Doc, string[]] {
  const rooms = [...doc.model.rooms];
  for (const fields of given) rooms.push({ ...DRAWN_DEFAULTS, number: nextNumber(rooms, Number(fields.floor)), ...fields, id: newId() } as ModelRoom);
  return [withModel(doc, { rooms }), rooms.slice(doc.model.rooms.length).map((r) => r.id)];
}

function removeDrawn(doc: Doc, ids: unknown[]): Doc {
  const { model } = doc;
  for (const id of ids) without(model.rooms, id, "drawn room");
  const inRoom = (key: string) => ids.includes(key);
  const onWall = (key: string) => ids.includes(key.slice(0, key.lastIndexOf(":")));
  return withModel(doc, {
    rooms: model.rooms.filter((r) => !ids.includes(r.id)),
    windows: model.windows.filter((w) => !ids.includes(w.roomId)),
    doors: model.doors.filter((d) => !ids.includes(d.roomId)),
    wallConstructions: leaveOut(model.wallConstructions, onWall),
    wallBoundaryTypes: leaveOut(model.wallBoundaryTypes, onWall),
    floorConstructions: leaveOut(model.floorConstructions, inRoom),
    roofConstructions: leaveOut(model.roofConstructions, inRoom),
  });
}

function drawnRoom(doc: Doc, id: unknown) {
  if (!doc.model.rooms.some((r) => r.id === id)) throw new Error(`There is no drawn room ${text(id)}.`);
}

/** A construction of the project, or the one that was copied from the same entry of the catalogue before. */
function addConstruction(all: ProjectConstruction[], { id, ...fields }: Params): [ProjectConstruction[], string] {
  const same = fields.catalogueSourceId != null && all.find((c) => c.catalogueSourceId === fields.catalogueSourceId);
  if (same) return [all, same.id];
  const layers = (fields.layers ?? []) as ProjectConstruction["layers"];
  const made = changed({ id: typeof id === "string" && !all.some((c) => c.id === id) ? id : newId() } as ProjectConstruction, { ...fields, layers, uValue: normalizeProjectConstructionUValue(layers, fields.uValue as number | undefined) });
  return [[...all, made], made.id];
}

/** Every item of a list has an id. */
const identified = <T extends { id?: string | null }>(items: T[]): T[] => items.map((item) => (item.id ? item : { ...item, id: newId() }));

/** `ventilationUnit.*`: how many of a unit there are. */
function assign(balance: VentilationState, unitId: string, count: unknown): VentilationState {
  if (count === undefined) return balance;
  const current = balance.unitAssignments ?? [];
  const aantal = Number(count ?? 0);
  const known = current.some((a) => a.unitId === unitId);
  const unitAssignments = aantal <= 0 ? current.filter((a) => a.unitId !== unitId) : known ? current.map((a) => (a.unitId === unitId ? { ...a, aantal } : a)) : [...current, { unitId, aantal }];
  const { unitAssignments: _, ...rest } = balance;
  return unitAssignments.length ? { ...rest, unitAssignments } : rest;
}

function switchNorm(doc: Doc, norm: ActiveNorm): Done {
  if (doc.norm === norm) return [doc, { heatingWithoutEqual: 0 }];
  const { project } = doc;
  let heatingWithoutEqual = 0;
  const heating = (system: HeatingSystem | undefined) => {
    if (norm === "isso53" ? isIsso51Heating(system) && LOSSY_51_TO_53_HEATING_KEYS.has(system) : isIsso53Heating(system) && LOSSY_53_TO_51_HEATING_KEYS.has(system)) heatingWithoutEqual++;
    return mapHeatingSystem(system, doc.norm, norm);
  };
  const default_heating_system = heating(project.building.default_heating_system);
  const rooms = project.rooms.map((r) => ({
    ...r,
    heating_system: heating(r.heating_system),
    ...(norm === "isso51" && { function: mapRoom53To51(doc.isso53Rooms[r.id] ?? { ...DEFAULT_ISSO53_ROOM }) }),
  }));
  const building = { ...project.building, default_heating_system, ...(norm === "isso51" && { building_type: deriveIsso51BuildingTypeFromIsso53(doc.isso53Building) }) };
  return [{
    ...withProject(doc, { rooms, building }),
    norm,
    isso53Building: norm === "isso53" ? deriveIsso53BuildingFromIsso51(project) : structuredClone(DEFAULT_ISSO53_BUILDING),
    isso53Rooms: norm === "isso53" ? deriveIsso53RoomsFromIsso51(project) : {},
  }, { heatingWithoutEqual }];
}

/** Read the imported project independently of the drawing and identities of any previous tab. */
function replaced(doc: Doc, raw: unknown, fields: Partial<Doc>): Doc {
  const project = readProject(raw);
  const linked = linkConstructions(project, fields.model?.projectConstructions ?? doc.model.projectConstructions, doc.id);
  return {
    ...emptyDocument(doc.id),
    paths: doc.paths,
    norm: normOf(project) === "isso53" ? "isso53" : doc.norm,
    ...fields,
    project: linked.project,
    model: { ...(fields.model ?? doc.model), projectConstructions: linked.constructions },
  };
}

const base64 = (bytes: Uint8Array) => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
};

/** What document.inspect gives: pictures only say how long they are. */
function shown(value: unknown): unknown {
  if (typeof value === "string") return value.length > 2000 ? `(${value.length} characters)` : value;
  if (Array.isArray(value)) return value.map(shown);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shown(v)]));
  return value;
}

function inspect(doc: Doc, part: unknown): unknown {
  const { rooms, ...project } = doc.project;
  const { projectConstructions: constructions, ...model } = doc.model;
  const parts: Record<string, object> = {
    project: { norm: doc.norm, project, location: doc.sharedExtra, isso53Building: doc.isso53Building },
    rooms: { rooms, isso53Rooms: doc.isso53Rooms },
    constructions: { constructions, materials: doc.materials },
    ventilation: { ventilationBalance: doc.ventilation },
    energy: { energy: doc.energy, bengGeometry: doc.bengGeometry, uniecReference: doc.uniecReference },
    calculations: { cooling: doc.cooling, tojuli: doc.tojuli, rainwater: doc.rainwater, ramp: doc.ramp },
    report: { report: { ...DEFAULT_REPORT, ...doc.report } },
    model: { model },
    result: { result: doc.result, resultOutdated: outdated(doc) },
  };
  return shown(typeof part === "string" ? parts[part] : Object.assign({}, ...Object.values(parts)));
}

export const commands: Record<string, Command> = {
  "document.inspect": (doc, { part }) => [doc, inspect(doc, part)],
  "document.preview": (doc) => [doc, { html: preview(doc) }],

  // The project and the building
  "project.update": (doc, fields) => withProject(doc, { info: { ...changed(doc.project.info, fields), name: fields.name === undefined ? doc.project.info.name : text(fields.name ?? "") } }),
  "building.update": (doc, { frame_u_value, ...fields }) => {
    const next = withProject(doc, { building: changed(doc.project.building, fields, BUILDING) });
    if (frame_u_value === undefined) return next;
    const { frameUValueOverride: _, ...project } = next.project;
    return { ...next, project: typeof frame_u_value === "number" && frame_u_value > 0 ? { ...project, frameUValueOverride: frame_u_value } : project };
  },
  "climate.update": (doc, fields) => withProject(doc, { climate: changed(doc.project.climate, fields) }),
  "ventilation.update": (doc, fields) => {
    // When the recovery controls disappear, a hidden manual temperature must not override outdoor air.
    const clear = doc.project.ventilation.has_heat_recovery &&
      (fields.has_heat_recovery === false || fields.has_heat_recovery === null) && !("supply_temperature" in fields);
    return withProject(doc, { ventilation: changed(doc.project.ventilation, clear ? { ...fields, supply_temperature: null } : fields, VENTILATION) });
  },
  "location.update": (doc, fields) => ({ ...doc, sharedExtra: changed(doc.sharedExtra, fields, DEFAULT_SHARED_EXTRA) }),
  "norm.set": (doc, { norm }) => ({ ...doc, norm: norm as ActiveNorm }),
  "norm.switch": (doc, { norm }) => switchNorm(doc, norm as ActiveNorm),
  "isso53.updateBuilding": (doc, { heatingUp, ...fields }) => {
    const { isso53Building: now } = doc;
    return { ...doc, isso53Building: { ...changed(now, fields, DEFAULT_ISSO53_BUILDING), heatingUp: heatingUp ? changed(now.heatingUp, heatingUp, DEFAULT_ISSO53_BUILDING.heatingUp) : now.heatingUp } };
  },
  "isso53.updateRoom": (doc, { id, ...fields }) => {
    const key = room(doc, id).id;
    return { ...doc, isso53Rooms: { ...doc.isso53Rooms, [key]: changed(doc.isso53Rooms[key] ?? ({ ...DEFAULT_ISSO53_ROOM } as Isso53RoomState), fields, DEFAULT_ISSO53_ROOM) } };
  },
  "zone.add": (doc, { name }) => {
    const id = newId();
    return [withProject(doc, { building: { ...doc.project.building, zones: [...(doc.project.building.zones ?? []), { id, name: text(name) }] } }), { id }];
  },
  "zone.update": (doc, { id, name }) => withProject(doc, { building: { ...doc.project.building, zones: change(doc.project.building.zones ?? [], id, "zone", (zone) => ({ ...zone, name: text(name) })) } }),
  "zone.remove": (doc, { id }) => withProject(doc, {
    building: { ...doc.project.building, zones: without(doc.project.building.zones ?? [], id, "zone") },
    rooms: doc.project.rooms.map(({ zoneId, ...r }) => (zoneId === undefined || zoneId === id ? r : { ...r, zoneId })),
  }),

  // Rooms and what is around them
  "room.add": (doc, { id, constructions, ...fields }) => {
    const made = changed({ ...createRoom(doc.project.building.default_heating_system), id: typeof id === "string" ? id : newId() }, fields, ROOM);
    if (doc.project.rooms.some((r) => r.id === made.id)) throw new Error(`There is a room ${made.id} already.`);
    made.constructions = ((constructions ?? []) as Params[]).map(element);
    return [withProject(withPaths(doc, "room", doc.project.rooms, [made]), { rooms: [...doc.project.rooms, made] }), { id: made.id }];
  },
  "room.update": (doc, { id, ...fields }) => withProject(doc, { rooms: change(doc.project.rooms, id, "room", (r) => changed(r, fields, ROOM)) }),
  "room.remove": (doc, { id }) => ({
    ...withProject(doc, { rooms: without(doc.project.rooms, id, "room") }),
    isso53Rooms: leaveOut(doc.isso53Rooms, (key) => key === id),
    ventilation: { ...doc.ventilation, terminals: doc.ventilation.terminals.filter((t) => t.roomId !== id), rooms: leaveOut(doc.ventilation.rooms, (key) => key === id) },
  }),
  "room.setHeatingSystem": (doc, { system }) => withProject(doc, { rooms: doc.project.rooms.map((r) => ({ ...r, heating_system: system as HeatingSystem })) }),
  "element.add": (doc, { roomId, ...fields }) => {
    const made = element(fields);
    const { id } = room(doc, roomId);
    return [withProject(doc, { rooms: change(doc.project.rooms, id, "room", (r) => ({ ...r, constructions: [...r.constructions, made] })) }), { id: made.id }];
  },
  "element.update": (doc, params) => {
    const { id, roomId: _, ...fields } = params;
    const { id: inside } = roomOf(doc, params);
    return withProject(doc, { rooms: change(doc.project.rooms, inside, "room", (r) => ({ ...r, constructions: change(r.constructions, id, "element", (c) => editElement(c, fields)) })) });
  },
  "element.remove": (doc, params) => {
    const { id: inside } = roomOf(doc, params);
    return withProject(doc, { rooms: change(doc.project.rooms, inside, "room", (r) => ({ ...r, constructions: without(r.constructions, params.id, "element") })) });
  },

  // Constructions
  "construction.add": (doc, fields) => {
    const [projectConstructions, id] = addConstruction(doc.model.projectConstructions, { ...fields, id: undefined });
    return [withModel(doc, { projectConstructions }), { id }];
  },
  "construction.addAll": (doc, { constructions }) => {
    let all = doc.model.projectConstructions;
    const ids = (constructions as Params[]).map((fields) => {
      const [next, id] = addConstruction(all, fields);
      all = next;
      return id;
    });
    return [withModel(doc, { projectConstructions: all }), { ids }];
  },
  "construction.update": async (doc, { id, elements, ...fields }) => {
    const projectConstructions = change(doc.model.projectConstructions, id, "construction", (c) => {
      const updated = changed(c, fields);
      updated.layers ??= [];
      if (updated.layers.length) delete updated.uValue;
      return updated;
    });
    const next = withModel(doc, { projectConstructions });
    // A direct U-value edit on a frame must reach the calculation, even without the full layer editor.
    const affectsU = "uValue" in fields || "layers" in fields || "verticalPosition" in fields;
    if (!(elements ?? affectsU)) return next;
    const syncAll = Object.keys(fields).length === 0;
    const construction = projectConstructions.find((c) => c.id === id)!;
    const { name, layers, materialType, verticalPosition } = construction;
    // A linked element needs the new layer values before its U-value is calculated.
    if (fields.layers && missingMaterials(next).length) await ready();
    return withProject(next, {
      rooms: next.project.rooms.map((r) => (r.constructions.some((c) => c.project_construction_id === id) ? {
        ...r,
        constructions: r.constructions.map((c) => (c.project_construction_id !== id ? c : changed(c, {
          ...((syncAll || "name" in fields) && { description: name }),
          ...((syncAll || "materialType" in fields) && { material_type: materialType }),
          ...((syncAll || "verticalPosition" in fields) && { vertical_position: verticalPosition }),
          ...((syncAll || "layers" in fields) && { layers: layers.length ? structuredClone(layers) : null }),
          ...((syncAll || affectsU) && { u_value: getProjectConstructionUValue(construction, c.u_value) }),
        }))),
      } : r)),
    });
  },
  "construction.remove": (doc, { id }) => {
    const { model } = doc;
    const gone = (_: string, value: string) => value === id;
    return withModel(doc, {
      projectConstructions: without(model.projectConstructions, id, "construction"),
      wallConstructions: leaveOut(model.wallConstructions, gone), floorConstructions: leaveOut(model.floorConstructions, gone), roofConstructions: leaveOut(model.roofConstructions, gone),
    });
  },
  "rcSheet.update": (doc, { sheet }) => {
    const { rcDraft: _, ...model } = doc.model;
    return { ...doc, model: sheet ? { ...model, rcDraft: sheet as Model["rcDraft"] } : model };
  },

  // The ventilation balance
  "ventilationBalance.setSystem": (doc, { system }) => withBalance(doc, { system: system as VentilationState["system"] }),
  "ventilationBalance.updateRoom": (doc, { id, ...fields }) => {
    const key = room(doc, id).id;
    const now: VentilationRoomState = doc.ventilation.rooms[key] ?? { ventilationFunction: DEFAULT_BBL_FUNCTION, requiredSupplyDm3s: 0, requiredExhaustDm3s: 0 };
    return withBalance(doc, { rooms: { ...doc.ventilation.rooms, [key]: changed(now, fields) } });
  },
  "terminal.add": (doc, fields) => {
    room(doc, fields.roomId);
    const made = changed({ id: newId(), source: "manual" } as VentilationTerminal, fields);
    return [withBalance(doc, { terminals: [...doc.ventilation.terminals, made] }), { id: made.id }];
  },
  "terminal.update": (doc, { id, ...fields }) => {
    if (fields.roomId != null) room(doc, fields.roomId);
    return withBalance(doc, { terminals: change(doc.ventilation.terminals, id, "terminal", (t) => changed(t, fields)) });
  },
  "terminal.remove": (doc, { id }) => withBalance(doc, { terminals: without(doc.ventilation.terminals, id, "terminal") }),
  "ventilationUnit.add": (doc, { count, ...fields }) => {
    const units = doc.ventilation.units ?? [];
    const made = changed({ id: newId(), source: "custom" } as VentilationUnit, fields);
    const balance = units.some((u) => u.id === made.id) ? doc.ventilation : { ...doc.ventilation, units: [...units, made] };
    return [{ ...doc, ventilation: assign(balance, made.id, count) }, { id: made.id }];
  },
  "ventilationUnit.update": (doc, { id, count, ...fields }) => {
    const units = change(doc.ventilation.units ?? [], id, "ventilation unit", (u) => changed(u, fields));
    return { ...doc, ventilation: assign({ ...doc.ventilation, units }, text(id), count) };
  },
  "ventilationUnit.remove": (doc, { id }) => {
    const { units, ...rest } = doc.ventilation;
    const left = without(units ?? [], id, "ventilation unit");
    return { ...doc, ventilation: assign({ ...rest, ...(left.length > 0 && { units: left }) }, text(id), 0) };
  },

  // BENG
  "energy.update": (doc, { pv, ...fields }) => {
    const energy = changed((doc.energy ?? {}) as EnergyInput, fields);
    const panels = pv as EnergyInput["pv"];
    if (panels?.length) energy.pv = identified(panels);
    else if (pv !== undefined) delete energy.pv;
    return { ...doc, energy };
  },
  "energy.clear": (doc) => ({ ...doc, energy: null }),
  "beng.update": (doc, fields) => {
    const geometry = changed((doc.bengGeometry ?? {}) as BengGeometry, fields);
    if (geometry.opaque_defs) geometry.opaque_defs = identified(geometry.opaque_defs);
    if (geometry.window_defs) geometry.window_defs = identified(geometry.window_defs);
    if (geometry.zones) geometry.zones = identified(geometry.zones).map((zone) => ({ ...zone, gevels: identified(zone.gevels ?? []) }));
    const was = doc.bengGeometry;
    let next = withPaths(doc, "bengOpaque", was?.opaque_defs, geometry.opaque_defs);
    next = withPaths(next, "bengWindow", was?.window_defs, geometry.window_defs);
    next = withPaths(next, "bengZone", was?.zones, geometry.zones);
    for (const zone of geometry.zones ?? []) next = withPaths(next, `bengBoundary ${pathOf(next, "bengZone", zone.id)}`, was?.zones?.find((z) => z.id === zone.id)?.gevels, zone.gevels);
    return { ...next, bengGeometry: geometry };
  },
  "beng.clear": (doc) => ({ ...doc, bengGeometry: null }),

  // Calculating: in Rust, on this computer or on the server (src-tauri/src/tool.rs, lib/browserCalls.ts)
  "calculation.run": async (doc) => {
    const result = doc.norm === "isso53"
      ? await host.call<Result>("calculate_v2", buildV2PayloadIsso53(doc.project, doc.sharedExtra, doc.isso53Building, doc.isso53Rooms))
      : await host.call<Result>("calculate", prepareProjectForCalculation(doc.project, doc.model.projectConstructions));
    return [{ ...doc, result, calculatedFrom: inputHash(doc) }, result];
  },
  "calculation.beng": async (doc) => {
    const energy = doc.energy && Object.values(doc.energy).some((v) => (Array.isArray(v) ? v.length > 0 : !!v)) ? doc.energy : undefined;
    const payload = { ...buildV2Payload(doc.project, doc.sharedExtra), energy, beng_geometry: doc.bengGeometry ?? undefined };
    return [doc, await host.call<BengResult>("compute_beng", { project: payload })];
  },
  "calculation.tojuli": async (doc, { inputs }) => {
    const { product: _, ...own } = doc.tojuli ?? DEFAULT_TOJULI;
    return [doc, await host.call("tojuli_calculate", { project: buildV2Payload(doc.project, doc.sharedExtra), inputs: inputs ?? own })];
  },
  "calculation.cooling": async (doc, input) => [doc, await host.call("simplified_cooling", changed(doc.cooling ?? DEFAULT_COOLING, input, DEFAULT_COOLING))],

  // The input of the smaller calculations
  "tojuli.update": (doc, { ...fields }) => {
    // Another system is not the product it was taken from any more.
    if (fields.system !== undefined && fields.product === undefined) fields.product = null;
    return { ...doc, tojuli: changed(doc.tojuli ?? DEFAULT_TOJULI, fields, DEFAULT_TOJULI) };
  },
  "tojuli.clear": (doc) => ({ ...doc, tojuli: null }),
  "cooling.update": (doc, fields) => ({ ...doc, cooling: changed(doc.cooling ?? DEFAULT_COOLING, fields, DEFAULT_COOLING) }),
  "cooling.clear": (doc) => ({ ...doc, cooling: null }),
  "rainwater.update": (doc, fields) => ({ ...doc, rainwater: changed(doc.rainwater ?? DEFAULT_RAINWATER, fields, DEFAULT_RAINWATER) }),
  "rainwater.addSurface": (doc, fields) => {
    const { surfaces, ...rest } = doc.rainwater ?? DEFAULT_RAINWATER;
    const made = newRoofSurface(newId(), surfaces.length + 1);
    return [{ ...doc, rainwater: { ...rest, surfaces: [...surfaces, changed(made, fields, made)] } }, { id: made.id }];
  },
  "rainwater.updateSurface": (doc, { id, ...fields }) => {
    const { surfaces, ...rest } = doc.rainwater ?? DEFAULT_RAINWATER;
    return { ...doc, rainwater: { ...rest, surfaces: change(surfaces, id, "roof surface", (s) => changed(s, fields, { ...newRoofSurface("", 1), name: "" })) } };
  },
  "rainwater.removeSurface": (doc, { id }) => {
    const { surfaces, ...rest } = doc.rainwater ?? DEFAULT_RAINWATER;
    return { ...doc, rainwater: { ...rest, surfaces: without(surfaces, id, "roof surface") } };
  },
  "rainwater.clear": (doc) => ({ ...doc, rainwater: null }),
  "rainwater.calculate": (doc) => [doc, calculateHwa(doc.rainwater ?? DEFAULT_RAINWATER)],
  "ramp.update": (doc, { ...fields }) => {
    const now = doc.ramp ?? DEFAULT_RAMP;
    // Another kind of garage has another smallest width, and a slope that was given is no longer the point.
    if (fields.garageTypeId != null && fields.garageTypeId !== now.garageTypeId) {
      fields.breedteMm ??= getGarageType(fields.garageTypeId as HellingbaanInput["garageTypeId"]).breedteMinMm;
      fields.hellingOverridePercent ??= null;
    }
    return { ...doc, ramp: changed(now, fields, DEFAULT_RAMP) };
  },
  "ramp.clear": (doc) => ({ ...doc, ramp: null }),
  "ramp.calculate": (doc) => [doc, calculateHellingbaan(doc.ramp ?? DEFAULT_RAMP)],

  // The reports
  "report.update": (doc, fields) => ({ ...doc, report: changed(doc.report, fields) }),
  "report.export": async (doc, { path, overwrite: _, ...only }) => [doc, await exportReport(doc, path, only)],
  "report.preview": async (doc, only) => [doc, await previewReport(doc, only)],
  "report.ventilation": async (doc, { path }) => [doc, await ventilationReport(doc, path)],
  "report.construction": async (doc, { path, id, sheet }) => {
    const rcDraft = sheet as Model["rcDraft"];
    // A given sheet is not in the project, so its materials can still have to come from the library.
    if (rcDraft && missingMaterials(withModel(doc, { rcDraft })).length) await ready();
    return [doc, await constructionReport(doc, path, id, rcDraft)];
  },
  "report.window": async (doc, { path, id, roomId, window }) => {
    const given = id == null ? undefined : roomOf(doc, { id, roomId }).constructions.find((c) => c.id === id)?.uw_breakdown;
    return [doc, await windowReport(path, given ?? (window as UwBreakdown | undefined))];
  },

  // The library: of the app, not of the project (library.ts)
  ...Object.fromEntries(Object.entries({ material: materialCommands, catalogue: catalogueCommands }).flatMap(([group, all]) =>
    Object.entries(all).map(([name, command]) => [`${group}.${name}`, (async (doc, params) => [doc, await command(params)]) as Command]))),

  // The drawing
  "model.addRoom": (doc, fields) => {
    const [next, [id]] = addDrawn(doc, [fields]);
    return [next, { id }];
  },
  "model.updateRoom": (doc, { id, ...fields }) => withModel(doc, { rooms: change(doc.model.rooms, id, "drawn room", (r) => changed(r, fields)) }),
  "model.removeRoom": (doc, { id }) => removeDrawn(doc, [id]),
  "model.changeRooms": (doc, { remove, add, update }) => {
    let next = removeDrawn(doc, (remove ?? []) as string[]);
    for (const { id, ...fields } of (update ?? []) as Params[]) next = withModel(next, { rooms: change(next.model.rooms, id, "drawn room", (r) => changed(r, fields)) });
    const [added, ids] = addDrawn(next, (add ?? []) as Params[]);
    return [added, { ids }];
  },
  "model.addWindow": (doc, fields) => {
    drawnRoom(doc, fields.roomId);
    const id = newId();
    return [withModel(doc, { windows: [...doc.model.windows, { ...fields, id } as unknown as Model["windows"][number]] }), { id }];
  },
  "model.updateWindow": (doc, { id, ...fields }) => withModel(doc, { windows: change(doc.model.windows, id, "drawn window", (w) => changed(w, fields)) }),
  "model.removeWindow": (doc, { id }) => withModel(doc, { windows: without(doc.model.windows, id, "drawn window") }),
  "model.addDoor": (doc, fields) => {
    drawnRoom(doc, fields.roomId);
    const id = newId();
    return [withModel(doc, { doors: [...doc.model.doors, { swing: "left", ...fields, id } as unknown as Model["doors"][number]] }), { id }];
  },
  "model.updateDoor": (doc, { id, ...fields }) => withModel(doc, { doors: change(doc.model.doors, id, "drawn door", (d) => changed(d, fields)) }),
  "model.removeDoor": (doc, { id }) => withModel(doc, { doors: without(doc.model.doors, id, "drawn door") }),
  "model.assign": async (doc, params) => {
    const { roomId, part, wallIndex, boundary } = params;
    if (!doc.project.rooms.some((r) => r.id === roomId)) drawnRoom(doc, roomId);
    if (part === "wall" && wallIndex == null) throw new Error("model.assign needs wallIndex for a wall.");
    if (part !== "wall" && boundary !== undefined) throw new Error("Only a wall has a boundary.");
    const key = part === "wall" ? `${text(roomId)}:${text(wallIndex)}` : text(roomId);
    // One of the person's own library is only on this computer, so the project gets a copy.
    let { construction } = params;
    if (construction != null && !doc.model.projectConstructions.some((c) => c.id === construction)) {
      await ready();
      const own = getLibrary().catalogue.find((entry) => entry.id === construction && (!entry.isBuiltIn || isModified("catalogue", entry.id)));
      if (own) {
        const { id, isBuiltIn: _, boundaryType: __, ...fields } = own;
        const [projectConstructions, copy] = addConstruction(doc.model.projectConstructions, { ...fields, catalogueSourceId: id });
        doc = withModel(doc, { projectConstructions });
        construction = copy;
      }
    }
    const record = ({ wall: "wallConstructions", floor: "floorConstructions", roof: "roofConstructions" } as const)[part as "wall"];
    return withModel(doc, {
      ...("construction" in params && { [record]: { ...leaveOut(doc.model[record], (k) => k === key), ...(construction != null && { [key]: text(construction) }) } }),
      ...("boundary" in params && { wallBoundaryTypes: { ...leaveOut(doc.model.wallBoundaryTypes, (k) => k === key), ...(boundary != null && boundary !== "auto" && { [key]: boundary as never }) } }),
    });
  },
  "model.import": (doc, { rooms, windows, doors, boundaries }) => {
    // The shared validators check named fields. The wall map has dynamic keys.
    for (const [key, value] of Object.entries(boundaries ?? {})) {
      if (!/^.+:[0-9]+$/.test(key)) throw new Error(`model.import: expected roomId:edgeIndex (such as R1:0), got ${key}.`);
      if (typeof value !== "string" || !Object.hasOwn(BOUNDARY_TYPE_LABELS, value)) {
        throw new Error(`model.import: boundaries[${key}] must be one of ${Object.keys(BOUNDARY_TYPE_LABELS).join(", ")}.`);
      }
    }
    // The ids in an import are only there to point at each other with; each room gets one of its own.
    const drawn: ModelRoom[] = [];
    const ids = new Map<string, string>();
    for (const { id: old, ...r } of rooms as ModelRoom[]) {
      const made = { ...r, function: r.function ?? DRAWN_DEFAULTS.function, height: r.height ?? DRAWN_DEFAULTS.height, id: newId(), number: r.number ?? ((old && roomNumber({ id: old })) || nextNumber([...drawn, ...(rooms as ModelRoom[]).filter((o) => o.id)], r.floor)) };
      ids.set(old ?? made.number, made.id);
      drawn.push(made);
    }
    const inside = <T extends { roomId: string }>(items: T[]) => items.map((item) => ({ ...item, roomId: ids.get(item.roomId) ?? item.roomId }));
    const wall = (key: string) => {
      const at = key.lastIndexOf(":");
      return `${ids.get(key.slice(0, at)) ?? key.slice(0, at)}${key.slice(at)}`;
    };
    return withModel(doc, {
      rooms: drawn,
      windows: inside(identified((windows ?? []) as Model["windows"])),
      doors: inside(identified((doors ?? []) as Model["doors"])),
      wallConstructions: {}, floorConstructions: {}, roofConstructions: {},
      wallBoundaryTypes: Object.fromEntries(Object.entries((boundaries ?? {}) as Model["wallBoundaryTypes"]).map(([key, value]) => [wall(key), value])),
    });
  },
  "model.export": async (doc, { path }) => {
    const { rooms, windows, doors } = doc.model;
    if (!rooms.length) throw new Error("There are no rooms in the drawing.");
    const file = modelToIfcx(rooms, windows, doors, { projectName: doc.project.info.name || "Model", author: "Open Heatloss Studio" });
    return [doc, { path: await host.writeText(text(path), "ifcx", JSON.stringify(file, null, 2)) }];
  },
  "model.clear": (doc) => withModel(doc, { rooms: [], windows: [], doors: [], wallConstructions: {}, floorConstructions: {}, roofConstructions: {}, wallBoundaryTypes: {} }),
  "model.setUnderlay": (doc, fields) => withModel(doc, { underlay: { x: 0, y: 0, opacity: 0.3, rotation: 0, locked: false, ...fields } as Model["underlay"] }),
  "model.updateUnderlay": (doc, fields) => {
    if (!doc.model.underlay) throw new Error("There is no picture under the drawing.");
    return withModel(doc, { underlay: { ...doc.model.underlay, ...changed({}, fields) } });
  },
  "model.removeUnderlay": (doc) => withModel(doc, { underlay: null }),

  // Another format
  "project.exportJson": async (doc, { path }) => [doc, { path: await host.writeText(text(path), "json", writeOlder(doc, "json")) }],
  "project.exportStep": async (doc, { path }) => [doc, { path: await host.writeText(text(path), "ifc", generateIfcStepFromProject(doc.project)) }],
  "project.schema": async (doc, { name }) => [doc, await host.call("get_schema", name)],

  // Another project
  "project.import": (doc, { project, norm, constructions, boundaries, geometry }) => {
    const imported = (geometry ?? null) as Model["importGeometry"];
    if (imported) {
      for (const { polygon } of imported.roomPolygons) {
        if (polygon.some(point => point.length !== 2)) throw new Error("project.import: each room polygon point must be [x, y] in metres.");
      }
      for (const { vertices } of [...imported.constructionGeometries, ...imported.openingGeometries]) {
        if (vertices.some(point => point.length !== 3)) throw new Error("project.import: each surface vertex must be [x, y, z] in metres.");
      }
    }
    const model = {
      ...doc.model,
      ...(constructions ? { projectConstructions: identified(constructions as ProjectConstruction[]).map(c => ({ ...c, layers: c.layers ?? [] })) } : {}),
      importedBoundaries: identified((boundaries ?? []) as Model["importedBoundaries"]),
      importGeometry: imported,
    };
    const next = replaced(doc, project, { model, ...(norm ? { norm: norm as ActiveNorm } : {}) });
    return withProject(next, {
      rooms: next.project.rooms.map(room => ({ ...room, constructions: room.constructions.map(completeWindow) })),
    });
  },
  "project.importVabi": async (doc, { path }) => replaced(doc, await host.call("import_vabi", base64(await host.readBytes(text(path)))), { model: emptyModel(), norm: "isso51" }),
  "project.importUniec": async (doc, { path }) => {
    const { project, certified, warnings } = await host.call<Uniec3ImportResult>("import_uniec3", base64(await host.readBytes(text(path))));
    const { project: v1, sharedExtra } = splitV2ForStore(project);
    const energy = project.energy ?? null;
    const next = replaced(doc, v1, {
      sharedExtra, uniecReference: certified, bengGeometry: project.beng_geometry ?? null,
      energy: energy && { ...energy, ...(energy.pv && { pv: identified(energy.pv) }) },
    });
    return [next, { name: project.shared.name, warnings }];
  },
};
