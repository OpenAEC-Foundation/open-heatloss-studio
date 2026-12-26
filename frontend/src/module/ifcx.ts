// The .ifcx of a project (openaec/GIDS.md): every room, element and construction is a node of its own. Saving goes through
// openaec-file, which keeps all that is not from this app; here is only what the document itself knows. Fields that this version
// does not know stay on the thing they belong to, because the rest of an attribute goes along.
import { idFrom } from "../openaec-kit/ids";
import type { PvInput } from "../types/beng";
import type { BengAdjacency, BengBoundary, BengGeometry, BengZone } from "../types/bengGeometry";
import type { ConstructionElement, Project, Room } from "../types";
import type { Material } from "../lib/materialsDatabase";
import type { HwaInput } from "../types/hwa";
import { DEFAULT_RAINWATER } from "../types/inputs";
import { DEFAULT_SHARED_EXTRA } from "../types/projectV2";
import type { VentilationState, VentilationUnitAssignment } from "../types/ventilation";
import type { ImportGeometry, ModelRoom, WallBoundaryType } from "../components/modeller/types";
import { emptyDocument, readIsso53Building, type HeatlossDocument, type Result } from "./document";
import { completeWindow } from "./window";
import { OWN, schemas } from "./schemas";

type Fields = Record<string, unknown>;
/** The fields, and after them the ones that are not there: a file does not say null, and the order of the fields stays. */
const withRest = (fields: Fields, rest: Fields): Fields => ({ ...fields, ...Object.fromEntries(Object.entries(rest).filter(([name]) => !(name in fields))) });
/** What is not in the file when a material does not have it. */
const NO_VALUES = { brand: null, lambda: null, lambdaWet: null, rho: null, rdFixed: null, sdFixed: null, alpha: null, keywords: [] };
interface Node { path: string; children?: Record<string, string | null>; attributes?: Fields }

export const RELEASE = "https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v2026.52.1/openaec.ifcx";
const CLASS = "bsi::ifc::class";
const NAME = "bsi::ifc::prop::Name";
const AREA = "bsi::ifc::prop::NetFloorArea";
const HEIGHT = "bsi::ifc::prop::Height";
const METADATA = "openaec::project::metadata";
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const ifcClass = (code: string) => ({ [CLASS]: { code, uri: `https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/${code}` } });
const ELEMENT_CLASS: Record<string, string> = { wall: "IfcWall", floor: "IfcSlab", ceiling: "IfcRoof" };
const TYPE_CLASS: Record<string, string> = { wall: "IfcWallType", floor: "IfcSlabType", ceiling: "IfcRoofType" };

/** Without what is empty: in IFCX null takes a value away, and a field that is not there says the same. */
function filled(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null));
}
const isEmpty = (fields: Fields) => Object.keys(fields).length === 0;

/** The path of a thing: its own when it had one, its id when that is a UUID, and otherwise one that follows from its id. */
export const pathOf = (doc: HeatlossDocument, kind: string, id: string): string => doc.paths[`${kind}:${id}`] ?? (UUID.test(id) ? id : idFrom(`${kind}:${id}`, doc.id));

// ---- Writing ----

export function writeIfcx(doc: HeatlossDocument): string {
  const nodes = new Map<string, Required<Node>>();
  const paths = new Map<string, string>();

  function place(kind: string, id: string, parent: string | null, attributes: Fields): string {
    let path = kind === "project" ? id : pathOf(doc, kind, id);
    for (let n = 2; nodes.has(path); n++) path = idFrom(`${kind}:${id}#${n}`, doc.id);
    if (!paths.has(`${kind}:${id}`)) paths.set(`${kind}:${id}`, path);
    nodes.set(path, { path, children: {}, attributes: { ...(path !== id && !["project", "building"].includes(kind) && { [`${OWN}id`]: id }), ...attributes } });
    if (parent) nodes.get(parent)!.children[path] = path;
    return path;
  }
  /** Things point at each other with a path; an id of something that is not there stays what it is. */
  const to = (kind: string, id: unknown) => (typeof id === "string" ? (paths.get(`${kind}:${id}`) ?? id) : id);
  const set = (path: string, term: string, fields: Fields | null | undefined) => {
    if (fields) nodes.get(path)!.attributes[OWN + term] = filled(fields);
  };

  const { project, model, ventilation: balance } = doc;
  const { zones, ...building } = project.building;
  const { name, project_number, client, cover_image, header_image, footer_image, ...info } = project.info;
  const root = place("project", doc.id, null, {
    ...ifcClass("IfcProject"),
    [NAME]: name,
    [METADATA]: { name, ...(project_number && { number: project_number }), ...(client && { client }) },
  });
  const home = place("building", "building", root, { ...ifcClass("IfcBuilding"), [NAME]: name });

  // First every thing gets its place, because things point at each other.
  for (const { id, name, ...rest } of zones ?? []) set(place("zone", id, home, { ...ifcClass("IfcZone"), [NAME]: name }), "zone", rest);
  const rooms = project.rooms.map((room) => [room, place("room", room.id, home, {
    ...ifcClass("IfcSpace"), [NAME]: room.name, [AREA]: room.floor_area, ...(room.height != null && { [HEIGHT]: room.height }),
  })] as const);
  const constructions = model.projectConstructions.map((one) => [one, place("construction", one.id, root, {
    ...ifcClass(one.category === "kozijnen_vullingen" ? "IfcWindowType" : (TYPE_CLASS[one.verticalPosition] ?? "IfcBuildingElementType")), [NAME]: one.name,
  })] as const);
  for (const { id, name, isBuiltIn: _, ...rest } of doc.materials) set(place("material", id, root, { ...ifcClass("IfcMaterial"), [NAME]: name }), "material", rest);
  const drawn = model.rooms.map((room) => [room, place("drawnRoom", room.id, root, { [NAME]: room.name })] as const);

  // The project
  set(root, "project", { norm: doc.norm, calculatedFrom: doc.calculatedFrom });
  if (!isEmpty(texts(info))) set(root, "info", texts(info));
  set(root, "coverImage", cover_image as Fields | null);
  set(root, "headerImage", header_image as Fields | null);
  set(root, "footerImage", footer_image as Fields | null);
  set(root, "uniec", doc.uniecReference as Fields | null);
  set(root, "rcSheet", model.rcDraft as Fields | undefined);
  if (!isEmpty(doc.report)) set(root, "report", doc.report as Fields);
  const { info: _info, building: _building, climate: _climate, rooms: _rooms, ventilation: _ventilation, frameUValueOverride: _frame, ...extra } = project;
  if (doc.older || !isEmpty(extra)) nodes.get(root)!.attributes[`${OWN}other`] = {
    ...doc.older, ...(!isEmpty(extra) && { project: extra }),
  };

  // The building
  set(home, "building", { ...building, frameUValueOverride: project.frameUValueOverride });
  set(home, "climate", project.climate as Fields);
  set(home, "ventilation", project.ventilation as unknown as Fields);
  const { terminals, rooms: roomBalance, units = [], unitAssignments = [], ...balanceRest } = balance;
  if (!isEmpty(filled(balanceRest))) set(home, "ventilationBalance", balanceRest);
  if (!isEmpty(filled(doc.sharedExtra as Fields))) set(home, "location", doc.sharedExtra as Fields);
  set(home, "isso53Building", doc.isso53Building as unknown as Fields);
  if (doc.energy) {
    const { heating, dhw, ventilation, cooling, automation, pv = [], ...rest } = doc.energy;
    set(home, "energy", rest);
    set(home, "heating", heating as Fields | null);
    set(home, "dhw", dhw as Fields | null);
    set(home, "energyVentilation", ventilation as Fields | null);
    set(home, "cooling", cooling as Fields | null);
    set(home, "automation", automation as Fields | null);
    for (const { id, name, ...rest } of pv) set(place("pv", id!, home, { ...ifcClass("IfcSolarDevice"), ...(name && { [NAME]: name }) }), "pv", rest);
  }

  // The smaller calculations
  set(home, "coolingEstimate", doc.cooling as Fields | null);
  set(home, "tojuli", doc.tojuli as Fields | null);
  set(home, "ramp", doc.ramp as Fields | null);
  if (doc.rainwater) {
    const { surfaces, ...rest } = doc.rainwater;
    set(home, "rainwater", rest);
    for (const { id, name, ...rest } of surfaces) set(place("roofSurface", id, home, { ...ifcClass("IfcRoof"), [NAME]: name }), "roofSurface", rest);
  }

  // The rooms
  const { summary, rooms: found = [], ...resultRest } = (doc.result ?? {}) as unknown as { summary?: Fields; rooms?: Fields[] };
  const isso53Result = !!summary && "totalBuildingHeatLoss" in summary;
  const [results, others] = [new Map<string, Fields>(), [] as Fields[]];
  for (const one of found) {
    const id = String(one[isso53Result ? "roomId" : "room_id"]);
    if (paths.has(`room:${id}`) && !results.has(id)) results.set(id, one);
    else others.push(one);
  }
  if (summary) set(home, isso53Result ? "isso53BuildingResult" : "buildingResult", { ...summary, ...resultRest });
  if (others.length) nodes.get(home)!.attributes[`${OWN}otherResults`] = others;
  for (const [room, path] of rooms) {
    const { id, name: _, floor_area, height, constructions: elements, ...rest } = room;
    set(path, "room", { ...rest, air_source_room_id: to("room", rest.air_source_room_id), zoneId: to("zone", rest.zoneId) });
    // With two rooms of one id, what is kept by id belongs to the first.
    if (paths.get(`room:${id}`) === path) {
      set(path, "isso53Room", doc.isso53Rooms[id] as Fields | undefined);
      const air = roomBalance[id];
      set(path, "roomVentilation", air && { ...air, airSourceRoomId: to("room", air.airSourceRoomId) });
      const result = results.get(id);
      if (result) {
        const { room_id: _, roomId: __, ...rest } = result;
        set(path, isso53Result ? "isso53RoomResult" : "roomResult", rest);
      }
    }
    for (const element of elements) {
      const { id, description, layers, uw_breakdown, ...rest } = element;
      const kind = uw_breakdown ? "IfcWindow" : (ELEMENT_CLASS[element.vertical_position ?? "wall"] ?? "IfcBuildingElement");
      const at = place(`element ${room.id}`, id, path, { ...ifcClass(kind), [NAME]: description });
      set(at, "element", { ...rest, adjacent_room_id: to("room", rest.adjacent_room_id), project_construction_id: to("construction", rest.project_construction_id) });
      if (layers) nodes.get(at)!.attributes[`${OWN}layers`] = layers;
      set(at, "uw", uw_breakdown as Fields | undefined);
    }
  }
  const orphans = Object.fromEntries(Object.entries(doc.isso53Rooms).filter(([id]) => !paths.has(`room:${id}`)));
  const orphanAir = Object.fromEntries(Object.entries(roomBalance).filter(([id]) => !paths.has(`room:${id}`)));
  if (!isEmpty(orphans)) nodes.get(home)!.attributes[`${OWN}otherIsso53Rooms`] = orphans;
  if (!isEmpty(orphanAir)) nodes.get(home)!.attributes[`${OWN}otherRoomVentilation`] = orphanAir;

  // Constructions, and the ventilation balance
  for (const [{ id: _, name: __, layers, ...rest }, path] of constructions) {
    set(path, "construction", rest);
    nodes.get(path)!.attributes[`${OWN}layers`] = layers;
  }
  for (const { id, roomId, ...rest } of terminals) {
    const room = to("room", roomId) as string;
    set(place("terminal", id, nodes.has(room) ? room : home, ifcClass("IfcAirTerminal")), "terminal", { roomId: room, ...rest });
  }
  for (const { id, ...rest } of units) {
    const assigned = unitAssignments.filter((a) => a.unitId === id).map(({ unitId: _, ...a }) => filled(a));
    set(place("ventilationUnit", id, home, { ...ifcClass("IfcUnitaryEquipment"), [NAME]: `${rest.fabrikant} ${rest.model}`.trim() }), "ventilationUnit", { ...rest, ...(assigned.length && { assigned }) });
  }
  const loose = unitAssignments.filter((a) => !units.some((u) => u.id === a.unitId));
  if (loose.length) nodes.get(home)!.attributes[`${OWN}otherUnits`] = loose;

  // The geometry of NTA 8800
  if (doc.bengGeometry) {
    const { opaque_defs = [], window_defs = [], zones = [], ...rest } = doc.bengGeometry;
    set(home, "bengGeometry", rest as Fields);
    for (const { id, ...rest } of opaque_defs) set(place("bengOpaque", id, home, {}), "bengOpaque", rest);
    for (const { id, ...rest } of window_defs) set(place("bengWindow", id, home, {}), "bengWindow", rest);
    for (const { id, gevels = [], ...rest } of zones) {
      const zone = place("bengZone", id, home, {});
      set(zone, "bengZone", rest);
      for (const { id, grenst_aan, ramen, ...rest } of gevels) {
        const at = place(`bengBoundary ${zone}`, id, zone, {});
        set(at, "bengBoundary", { ...rest, constructie_ref: to("bengOpaque", rest.constructie_ref), ...(ramen?.length && { ramen: ramen.map((r) => filled({ ...r, kozijn_ref: to("bengWindow", r.kozijn_ref) })) }) });
        set(at, "bengAdjacency", adjacency(grenst_aan));
      }
    }
  }

  // The drawing of the modeller
  const wallsOf = (id: string) => {
    const walls = new Map<number, Fields>();
    const collect = (from: Record<string, string>, name: string, as: (value: string) => unknown) => {
      for (const [key, value] of Object.entries(from)) {
        const at = key.lastIndexOf(":");
        if (key.slice(0, at) !== id) continue;
        const wall = Number(key.slice(at + 1));
        walls.set(wall, { wall, ...walls.get(wall), [name]: as(value) });
      }
    };
    collect(model.wallConstructions, "construction", (v) => to("construction", v));
    collect(model.wallBoundaryTypes, "boundary", (v) => v);
    return [...walls.values()].sort((a, b) => Number(a.wall) - Number(b.wall));
  };
  for (const [{ id, name: _, ...rest }, path] of drawn) {
    const walls = wallsOf(id);
    set(path, "drawnRoom", {
      ...rest, floorConstruction: to("construction", model.floorConstructions[id]), roofConstruction: to("construction", model.roofConstructions[id]),
      ...(walls.length && { walls }),
    });
  }
  for (const { id, roomId, ...rest } of model.windows) {
    const room = to("drawnRoom", roomId) as string;
    set(place("drawnWindow", id!, nodes.has(room) ? room : root, {}), "drawnWindow", { roomId: room, ...rest });
  }
  for (const { id, roomId, ...rest } of model.doors) {
    const room = to("drawnRoom", roomId) as string;
    set(place("drawnDoor", id!, nodes.has(room) ? room : root, {}), "drawnDoor", { roomId: room, ...rest });
  }
  const known = new Set(model.rooms.map((r) => r.id));
  const elsewhere = Object.fromEntries(Object.entries({
    wallConstructions: model.wallConstructions, floorConstructions: model.floorConstructions, roofConstructions: model.roofConstructions, wallBoundaryTypes: model.wallBoundaryTypes,
  }).map(([name, record]) => [name, Object.fromEntries(Object.entries(record).filter(([key]) => !known.has(name.startsWith("wall") ? key.slice(0, key.lastIndexOf(":")) : key)))]).filter(([, record]) => !isEmpty(record as Fields)));
  if (!isEmpty(elsewhere)) nodes.get(root)!.attributes[`${OWN}otherAssignments`] = elsewhere;
  if (model.underlay) set(place("underlay", "underlay", root, {}), "underlay", model.underlay as unknown as Fields);

  // What a Revit or IFC export gave
  for (const { id, ...rest } of model.importedBoundaries) set(place("importedBoundary", id, root, {}), "importedBoundary", { ...rest, roomId: to("room", rest.roomId), adjacentRoomId: to("room", rest.adjacentRoomId) });
  if (model.importGeometry) {
    const { roomPolygons, constructionGeometries, openingGeometries, ...rest } = model.importGeometry;
    set(root, "importedGeometry", rest as Fields);
    for (const { roomId, ...rest } of roomPolygons) set(place("importedFootprint", roomId, root, {}), "importedFootprint", { roomId: to("room", roomId), ...rest });
    for (const [of, list] of [["construction", constructionGeometries], ["opening", openingGeometries]] as const) {
      for (const { id, ...rest } of list) set(place(`importedSurface ${of}`, id, root, {}), "importedSurface", { of, ...rest });
    }
  }

  const header = { id: doc.id, ifcxVersion: "ifcx_alpha", dataVersion: "1.0.0", author: "", timestamp: "" };
  // In the order of the children, which is how it is read again: a terminal comes after the walls of its room.
  const data = inOrder(nodes, root).map(({ path, children, attributes }) => JSON.stringify({ path, ...(!isEmpty(children) && { children }), ...(!isEmpty(attributes) && { attributes }) }));
  return `{\n"header": ${JSON.stringify(header)},\n"imports": [${JSON.stringify({ uri: RELEASE })}],\n"schemas": ${JSON.stringify(schemas)},\n"data": [\n${data.join(",\n")}\n]\n}\n`;
}

/** The nodes, each before its children; what nobody has as a child comes last. */
function inOrder(nodes: Map<string, Required<Node>>, first: string | undefined): Required<Node>[] {
  const seen = new Set<Required<Node>>();
  const visit = (path: string | null | undefined) => {
    const node = nodes.get(path ?? "");
    if (!node || seen.has(node)) return;
    seen.add(node);
    Object.values(node.children).forEach(visit);
  };
  visit(first);
  for (const path of nodes.keys()) visit(path);
  return [...seen];
}

const texts = (fields: object) => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== ""));

function adjacency(to: BengAdjacency): Fields {
  if (typeof to === "string") return { kind: to };
  const [kind, value] = Object.entries(to)[0] ?? ["", {}];
  return { kind, ...(value as Fields) };
}

function readAdjacency({ kind, ...value }: Fields): BengAdjacency {
  return (kind === "buitenlucht" || kind === "aos_forfaitair" ? { [kind]: value } : kind) as BengAdjacency;
}

// ---- Reading ----

/** The nodes of a file. In IFCX a path can be there more than once: the last value of a key counts, and null takes it away. */
function compose(text: string): { header: Fields; nodes: Map<string, Required<Node>> } {
  let file: { header?: unknown; data?: unknown };
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("This is not an IFCX file: it is not JSON.");
  }
  if (!file || typeof file !== "object" || !file.header || typeof file.header !== "object" || !Array.isArray(file.data)) throw new Error("This is not an IFCX file: it has no header or no data.");
  const nodes = new Map<string, Required<Node>>();
  for (const node of file.data as Node[]) {
    if (!node || typeof node.path !== "string") continue;
    const into = nodes.get(node.path) ?? { path: node.path, children: {}, attributes: {} };
    nodes.set(node.path, into);
    for (const part of ["children", "attributes"] as const) {
      for (const [key, value] of Object.entries(node[part] ?? {})) {
        if (value === null) delete into[part][key];
        else (into[part] as Fields)[key] = value;
      }
    }
  }
  return { header: file.header as Fields, nodes };
}

const codeOf = (node: Required<Node>) => (node.attributes[CLASS] as { code?: unknown } | undefined)?.code;

/** The document in an .ifcx. Of a file that this app never saved it is an empty one, on the project that is in it. */
export function readIfcx(text: string): HeatlossDocument {
  const { header, nodes } = compose(text);
  const all = [...nodes.values()];
  const own = (node: Required<Node> | undefined, term: string) => {
    const value = node?.attributes[OWN + term];
    return value && typeof value === "object" && !Array.isArray(value) ? (structuredClone(value) as Fields) : undefined;
  };
  const root = all.find((n) => own(n, "project")) ?? all.find((n) => codeOf(n) === "IfcProject");
  const doc = emptyDocument(root?.path ?? idFrom(String(header.id ?? ""), all[0]?.path ?? ""));

  // So a new order of the rooms is kept.
  const order = inOrder(nodes, root?.path);

  const ids = new Map<string, string>();
  const things = (kind: string) => {
    const found = [];
    for (const node of order) {
      const fields = own(node, kind);
      if (!fields) continue;
      const id = idOf(kind, node);
      if (!ids.has(`${kind}:${node.path}`)) ids.set(`${kind}:${node.path}`, id);
      remember(kind, id, node.path);
      found.push({ node, id, fields, name: String(node.attributes[NAME] ?? "") });
    }
    return found;
  };
  const claimed = new Set<string>();
  /** Two people can give out the same id: the second thing is then known by its path. */
  const idOf = (kind: string, node: Required<Node>) => {
    const id = node.attributes[`${OWN}id`];
    return typeof id === "string" && !claimed.has(`${kind}:${id}`) ? id : node.path;
  };
  const remember = (kind: string, id: string, path: string) => {
    const key = `${kind}:${id}`;
    if (!claimed.has(key) && (UUID.test(id) ? id : idFrom(key, doc.id)) !== path) doc.paths[key] = path;
    claimed.add(key);
  };
  const from = (kind: string, path: unknown) => (typeof path === "string" ? (ids.get(`${kind}:${path}`) ?? path) : undefined);
  /** With the fields that point at another thing, when they are there. */
  const pointing = (fields: Fields, to: Record<string, string>) => {
    for (const [field, kind] of Object.entries(to)) if (field in fields) fields[field] = from(kind, fields[field]);
    return fields;
  };

  const home = order.find((n) => own(n, "building")) ?? order.find((n) => codeOf(n) === "IfcBuilding");
  if (home) remember("building", "building", home.path);

  // The project
  const metadata = (root?.attributes[METADATA] ?? {}) as { name?: string; number?: string; client?: string };
  const { norm, calculatedFrom } = own(root, "project") ?? {};
  doc.norm = norm === "isso53" ? "isso53" : "isso51";
  doc.calculatedFrom = typeof calculatedFrom === "string" ? calculatedFrom : null;
  doc.project.info = {
    ...own(root, "info"),
    name: String(metadata.name ?? root?.attributes[NAME] ?? ""),
    ...(metadata.number && { project_number: metadata.number }),
    ...(metadata.client && { client: metadata.client }),
    ...filled({ cover_image: own(root, "coverImage"), header_image: own(root, "headerImage"), footer_image: own(root, "footerImage") }),
  };
  doc.uniecReference = own(root, "uniec") ?? null;
  doc.older = own(root, "other") ?? null;
  if (doc.older?.project) doc.project = { ...doc.older.project, ...doc.project };
  const sheet = own(root, "rcSheet");
  doc.report = own(root, "report") ?? {};
  if (sheet) doc.model.rcDraft = sheet as unknown as HeatlossDocument["model"]["rcDraft"];

  // The building
  const saved = own(home, "building");
  if (saved) {
    const { frameUValueOverride, ...building } = saved;
    doc.project.building = building as unknown as Project["building"];
    if (typeof frameUValueOverride === "number") doc.project.frameUValueOverride = frameUValueOverride;
    doc.project.climate = own(home, "climate") ?? {};
    doc.project.ventilation = (own(home, "ventilation") ?? doc.project.ventilation) as unknown as Project["ventilation"];
    doc.isso53Building = readIsso53Building(own(home, "isso53Building"));
  }
  doc.sharedExtra = { ...DEFAULT_SHARED_EXTRA, ...own(home, "location") };
  const energy = own(home, "energy");
  if (energy) {
    const pv = things("pv").map(({ id, name, fields }) => ({ id, ...(name && { name }), ...fields }) as unknown as PvInput);
    doc.energy = {
      ...energy,
      ...filled({ heating: own(home, "heating"), dhw: own(home, "dhw"), ventilation: own(home, "energyVentilation"), cooling: own(home, "cooling"), automation: own(home, "automation") }),
      ...(pv.length && { pv }),
    };
  }

  // The smaller calculations
  doc.cooling = (own(home, "coolingEstimate") ?? null) as HeatlossDocument["cooling"];
  doc.tojuli = (own(home, "tojuli") ?? null) as HeatlossDocument["tojuli"];
  doc.ramp = (own(home, "ramp") ?? null) as HeatlossDocument["ramp"];
  const surfaces = things("roofSurface").map(({ id, name, fields }) => withRest({ ...fields, id, name }, { flatRoofFinish: null }));
  const rainwater = own(home, "rainwater");
  if (rainwater || surfaces.length) doc.rainwater = { ...DEFAULT_RAINWATER, ...rainwater, surfaces: surfaces as unknown as HwaInput["surfaces"] };

  // What others point at comes first
  doc.materials = things("material").map(({ id, name, fields }) => withRest({ ...fields, id, name }, NO_VALUES) as unknown as Material);
  const zones = things("zone");
  const rooms = things("room");
  const constructions = things("construction");
  const drawn = things("drawnRoom");

  if (zones.length) doc.project.building.zones = zones.map(({ id, name, fields }) => ({ ...fields, id, name }));
  doc.model.projectConstructions = constructions.map(({ node, id, name, fields }) => ({
    ...fields, id, name, layers: list(node.attributes[`${OWN}layers`]),
  }) as unknown as HeatlossDocument["model"]["projectConstructions"][number]);

  // The rooms
  const isso53Summary = own(home, "isso53BuildingResult");
  const summary = isso53Summary ?? own(home, "buildingResult");
  const results: Fields[] = [];
  const balance: VentilationState = { ...(own(home, "ventilationBalance") ?? {}), terminals: [], rooms: {} };
  doc.project.rooms = rooms.map(({ node, id, name, fields }) => {
    const isso53 = own(node, "isso53Room");
    if (isso53) doc.isso53Rooms[id] ??= isso53 as unknown as HeatlossDocument["isso53Rooms"][string];
    const air = own(node, "roomVentilation");
    if (air) balance.rooms[id] ??= pointing(air, { airSourceRoomId: "room" }) as unknown as VentilationState["rooms"][string];
    const result = own(node, isso53Summary ? "isso53RoomResult" : "roomResult");
    if (result) results.push({ [isso53Summary ? "roomId" : "room_id"]: id, ...result });
    const elements = Object.values(node.children).flatMap((path) => {
      const at = nodes.get(path!);
      const fields = own(at, "element");
      if (!at || !fields) return [];
      const own_ = at.attributes[`${OWN}id`];
      const element = typeof own_ === "string" ? own_ : at.path;
      remember(`element ${id}`, element, at.path);
      const layers = at.attributes[`${OWN}layers`];
      return [completeWindow({
        ...pointing(fields, { adjacent_room_id: "room", project_construction_id: "construction" }),
        id: element, description: String(at.attributes[NAME] ?? ""), ...(Array.isArray(layers) && { layers: list(layers) }), ...filled({ uw_breakdown: own(at, "uw") }),
      } as unknown as ConstructionElement, "file")];
    });
    const area = node.attributes[AREA];
    const height = node.attributes[HEIGHT];
    return {
      ...pointing(fields, { air_source_room_id: "room", zoneId: "zone" }),
      id, name, floor_area: typeof area === "number" ? area : 0, ...(typeof height === "number" && { height }), constructions: elements,
    } as unknown as Room;
  });
  Object.assign(doc.isso53Rooms, own(home, "otherIsso53Rooms"));
  Object.assign(balance.rooms, own(home, "otherRoomVentilation"));
  if (summary) doc.result = { rooms: [...results, ...list(home?.attributes[`${OWN}otherResults`])], summary } as unknown as Result;

  // The ventilation balance
  balance.terminals = things("terminal").map(({ id, fields }) => ({ id, ...pointing(fields, { roomId: "room" }) }) as unknown as VentilationState["terminals"][number]);
  const assignments: VentilationUnitAssignment[] = [];
  const units = things("ventilationUnit").map(({ id, fields: { assigned, ...rest } }) => {
    for (const one of list<Omit<VentilationUnitAssignment, "unitId">>(assigned)) assignments.push({ unitId: id, ...one });
    return { id, ...rest } as unknown as NonNullable<VentilationState["units"]>[number];
  });
  assignments.push(...list<VentilationUnitAssignment>(home?.attributes[`${OWN}otherUnits`]));
  if (units.length) balance.units = units;
  if (assignments.length) balance.unitAssignments = assignments;
  doc.ventilation = balance;

  // The geometry of NTA 8800
  const geometry = own(home, "bengGeometry");
  if (geometry) {
    const opaque = things("bengOpaque").map(({ id, fields }) => ({ id, ...fields }));
    const windows = things("bengWindow").map(({ id, fields }) => ({ id, ...fields }));
    const zones = things("bengZone").map(({ node, id, fields }) => {
      const gevels = Object.values(node.children).flatMap((path) => {
        const at = nodes.get(path!);
        const fields = own(at, "bengBoundary");
        if (!at || !fields) return [];
        const id = idOf(`bengBoundary ${node.path}`, at);
        remember(`bengBoundary ${node.path}`, id, at.path);
        const ramen = list<Fields>(fields.ramen).map((r) => pointing(r, { kozijn_ref: "bengWindow" }));
        return [{ ...pointing(fields, { constructie_ref: "bengOpaque" }), id, grenst_aan: readAdjacency(own(at, "bengAdjacency") ?? {}), ...(ramen.length && { ramen }) } as unknown as BengBoundary];
      });
      return { id, ...fields, gevels } as unknown as BengZone;
    });
    doc.bengGeometry = { ...geometry, ...(opaque.length && { opaque_defs: opaque }), ...(windows.length && { window_defs: windows }), ...(zones.length && { zones }) } as unknown as BengGeometry;
  }

  // The drawing
  const { model } = doc;
  model.rooms = drawn.map(({ node, id, name, fields: { walls, floorConstruction, roofConstruction, ...rest } }) => {
    if (floorConstruction) model.floorConstructions[id] = from("construction", floorConstruction)!;
    if (roofConstruction) model.roofConstructions[id] = from("construction", roofConstruction)!;
    for (const { wall, construction, boundary } of list<{ wall: number; construction?: string; boundary?: WallBoundaryType }>(walls)) {
      if (construction) model.wallConstructions[`${id}:${wall}`] = from("construction", construction)!;
      if (boundary) model.wallBoundaryTypes[`${id}:${wall}`] = boundary;
    }
    // The number of a room of an older file that somebody else gave out too.
    const twice = id === node.path && node.attributes[`${OWN}id`];
    return { ...(typeof twice === "string" && { number: twice }), ...rest, id, name } as unknown as ModelRoom;
  });
  model.windows = things("drawnWindow").map(({ id, fields }) => ({ id, ...pointing(fields, { roomId: "drawnRoom" }) }) as unknown as HeatlossDocument["model"]["windows"][number]);
  model.doors = things("drawnDoor").map(({ id, fields }) => ({ id, ...pointing(fields, { roomId: "drawnRoom" }) }) as unknown as HeatlossDocument["model"]["doors"][number]);
  for (const [name, record] of Object.entries(own(root, "otherAssignments") ?? {})) Object.assign(model[name as "wallConstructions"] ?? {}, record);
  model.underlay = (things("underlay")[0]?.fields ?? null) as HeatlossDocument["model"]["underlay"];

  // What a Revit or IFC export gave
  model.importedBoundaries = things("importedBoundary").map(({ id, fields }) => ({ id, ...pointing(fields, { roomId: "room", adjacentRoomId: "room" }) }) as unknown as HeatlossDocument["model"]["importedBoundaries"][number]);
  const imported = own(root, "importedGeometry");
  if (imported) {
    const surfaces = order.flatMap((node) => {
      const fields = own(node, "importedSurface");
      if (!fields) return [];
      const { of, ...rest } = fields;
      const own_ = node.attributes[`${OWN}id`];
      const id = typeof own_ === "string" ? own_ : node.path;
      remember(`importedSurface ${String(of)}`, id, node.path);
      return [{ of, surface: { id, ...rest } }];
    });
    const surfacesOf = (what: string) => surfaces.filter((s) => s.of === what).map((s) => s.surface);
    model.importGeometry = {
      ...imported,
      roomPolygons: things("importedFootprint").map(({ id, fields }) => ({ ...fields, roomId: id })),
      constructionGeometries: surfacesOf("construction"),
      openingGeometries: surfacesOf("opening"),
    } as unknown as ImportGeometry;
  }
  return doc;
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (structuredClone(value) as T[]) : []);

/** There is something of this app in it. */
export const isOurs = (text: string) => text.includes(`"${OWN}project"`);
