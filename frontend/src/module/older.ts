// The formats from before .ifcx: `.ifcenergy`, an IFCX file with the whole project as one value, and `.json`. They are read and
// written with everything that is in the document, and what this version does not know in them goes back into them.
import type { ProjectConstruction } from "../components/modeller/types";
import { idFrom, newId } from "../openaec-kit/ids";
import { categoryFromElement, constructionFingerprint } from "../lib/constructionCatalogue";
import { isIsso53Heating } from "../lib/normSwitch";
import type { Project, Room } from "../types";
import { DEFAULT_ISSO53_BUILDING, DEFAULT_SHARED_EXTRA, type ActiveNorm, type SharedExtra } from "../types/projectV2";
import { readRcDraft } from "../lib/rcDraft";
import { MATERIALS_DATABASE } from "../lib/materialsDatabase";
import { completeWindow } from "./window";
import { emptyDocument, emptyModel, readIsso53Building, readVentilation, stable, withBuildingDefaults, type HeatlossDocument, type Model, type Older, type Result } from "./document";

type Fields = Record<string, unknown>;

export const ENVELOPE_NS = "isso51::envelope::v1";
/** Where the project was in the text of an `.ifcenergy` file. */
const PLACE = '"@openaec::heatloss::envelope"';
const JSON_SCHEMA = "isso51-project-v1";
const THERMAL_SOURCES = ["revit-eam", "revit-raycast", "ifc"];

const object = (value: unknown): Fields | undefined => (value && typeof value === "object" && !Array.isArray(value) ? (value as Fields) : undefined);

/** Check the project of a file, and give it the fields that later versions need. */
export function readProject(raw: unknown, source: "file" | "command"): Project {
  const obj = object(raw);
  if (!obj) throw new Error("Project data is geen geldig object");
  for (const field of ["building", "climate", "ventilation"]) if (!object(obj[field])) throw new Error(`Verplicht veld '${field}' ontbreekt`);
  if (!Array.isArray(obj.rooms)) throw new Error("Verplicht veld 'rooms' ontbreekt of is geen array");
  const project = obj as unknown as Project;
  const { zones, ...building } = project.building;
  const system = building.default_heating_system ?? "radiator_ht";
  const info = object(obj.info) as unknown as Project["info"] | undefined;
  return {
    ...project,
    info: { ...info, name: info?.name ?? "" },
    building: { ...withBuildingDefaults(building), ...(Array.isArray(zones) && { zones }) },
    rooms: project.rooms.map((room, i) => {
      const id = room.id ?? idFrom(`room ${i}`, room.name ?? "");
      const constructions = (room.constructions ?? []).map((c, j) =>
        completeWindow({ ...c, id: c.id ?? idFrom(`element ${j}`, id) }, source));
      return { ...room, id, heating_system: room.heating_system ?? system, constructions } as Room;
    }),
  };
}

export function readResult(raw: unknown): Result | null {
  if (raw == null) return null;
  const obj = object(raw);
  if (!obj) throw new Error("Result data is geen geldig object");
  if (!Array.isArray(obj.rooms)) throw new Error("Result mist verplicht veld 'rooms' of is geen array");
  if (!object(obj.summary)) throw new Error("Result mist verplicht veld 'summary'");
  return obj as unknown as Result;
}

/** The norm of a project from before it was in the file: only ISSO 53 has these heating systems. */
export const normOf = (project: Project): ActiveNorm =>
  [project.building.default_heating_system, ...project.rooms.map((r) => r.heating_system)].some((system) => isIsso53Heating(system)) ? "isso53" : "isso51";

/** Give every element of a room the construction of the project it is made of, and make the ones that are not there. */
export function linkConstructions(project: Project, constructions: ProjectConstruction[], within: string): { project: Project; constructions: ProjectConstruction[] } {
  const all = [...constructions];
  const known = new Set(all.map((c) => c.id));
  const byPrint = new Map<string, string>();
  const rooms = project.rooms.map((room) => ({
    ...room,
    constructions: room.constructions.map((element) => {
      if (element.project_construction_id && known.has(element.project_construction_id)) return element;
      const layers = stable(element.layers ?? []);
      const original = constructionFingerprint(element);
      const print = original + "|" + layers;
      let id = byPrint.get(print) ?? all.find((c) => c.name === element.description && c.materialType === element.material_type && c.verticalPosition === (element.vertical_position ?? "wall")
        && stable(c.layers) === layers && (c.layers.length > 0 || c.uValue === element.u_value))?.id;
      if (!id) {
        // Preserve the deterministic ids of earlier imports unless two layer stacks used to collide.
        id = `proj-${idFrom(original, within)}`;
        if (all.some(c => c.id === id)) id = `proj-${idFrom(print, within)}`;
        all.push({
          id, name: element.description, category: categoryFromElement(element), materialType: element.material_type, verticalPosition: element.vertical_position ?? "wall",
          layers: element.layers ? structuredClone(element.layers) : [], ...(!element.layers?.length && { uValue: element.u_value }),
        });
      }
      byPrint.set(print, id);
      return { ...element, project_construction_id: id };
    }),
  }));
  return { project: { ...project, rooms }, constructions: all };
}

/** Everything in a list gets an id of its own; the same one every time the file is opened. */
const withIds = <T extends { id?: string | null }>(kind: string, within: string, items: T[]) => items.map((item, i) => (item.id ? item : { ...item, id: idFrom(`${kind} ${i}`, within) }));

const DRAWING = ["rooms", "windows", "doors", "projectConstructions", "importedBoundaries"] as const;
const RECORDS = ["wallConstructions", "floorConstructions", "roofConstructions", "wallBoundaryTypes"] as const;

function readModel(raw: Fields, id: string): { model: Model; rest?: Fields } {
  const model = emptyModel() as unknown as Fields;
  const rest = { ...raw };
  for (const name of DRAWING) { if (Array.isArray(raw[name])) model[name] = raw[name]; delete rest[name]; }
  for (const name of RECORDS) { if (object(raw[name])) model[name] = raw[name]; delete rest[name]; }
  for (const name of ["underlay", "importGeometry"]) { model[name] = object(raw[name]) ?? null; delete rest[name]; }
  const draft = readRcDraft(raw.rcDraft as Model["rcDraft"]);
  if (draft) model.rcDraft = draft;
  if (draft || raw.rcDraft == null) delete rest.rcDraft;
  const read = model as unknown as Model;
  read.windows = withIds("window", id, read.windows);
  read.doors = withIds("door", id, read.doors);
  return { model: read, ...(Object.keys(rest).length > 0 && { rest }) };
}

/** What both formats have, beside their own names. */
function fill(id: string, given: Fields, modeller: Fields, older: Older): HeatlossDocument {
  const { project: raw, result, norm, isso53, sharedExtra, ventilation, energy, bengGeometry, uniecReference, calculatedFrom, materials, cooling, tojuli, rainwater, ramp, report, ...rest } = given;
  const doc = emptyDocument(id);
  const { model, rest: drawing } = readModel(modeller, id);
  const project = readProject(raw, "file");
  // A file from before the constructions of a project: they are made from its elements. In a later one an element without is meant so.
  const linked = modeller.projectConstructions === undefined ? linkConstructions(project, [], id) : { project, constructions: model.projectConstructions };
  doc.project = linked.project;
  doc.model = { ...model, projectConstructions: linked.constructions };
  doc.result = readResult(result);
  doc.norm = norm === "isso51" || norm === "isso53" ? norm : normOf(doc.project);
  const { building, rooms, ...extra } = object(isso53) ?? {};
  if (Object.keys(extra).length) older.isso53 = extra;
  doc.isso53Building = readIsso53Building(object(building));
  doc.isso53Rooms = (object(rooms) ?? {}) as unknown as HeatlossDocument["isso53Rooms"];
  doc.sharedExtra = { ...DEFAULT_SHARED_EXTRA, ...object(sharedExtra) };
  doc.ventilation = readVentilation(ventilation);
  const systems = object(energy) as HeatlossDocument["energy"];
  doc.energy = systems ? { ...systems, ...(systems.pv && { pv: withIds("pv", id, systems.pv) }) } : null;
  doc.bengGeometry = (object(bengGeometry) ?? null) as HeatlossDocument["bengGeometry"];
  doc.uniecReference = (object(uniecReference) ?? null) as HeatlossDocument["uniecReference"];
  doc.materials = Array.isArray(materials) ? materials.filter((m) => typeof object(m)?.id === "string") : [];
  doc.cooling = (object(cooling) ?? null) as HeatlossDocument["cooling"];
  doc.tojuli = (object(tojuli) ?? null) as HeatlossDocument["tojuli"];
  doc.rainwater = (Array.isArray(object(rainwater)?.surfaces) ? rainwater : null) as HeatlossDocument["rainwater"];
  doc.ramp = (object(ramp) ?? null) as HeatlossDocument["ramp"];
  doc.report = object(report) ?? {};
  doc.calculatedFrom = typeof calculatedFrom === "string" ? calculatedFrom : null;
  doc.older = { ...older, ...(Object.keys(rest).length > 0 && { rest }), ...(drawing && { modeller: drawing }) };
  return doc;
}

let builtIn: Map<string, string> | undefined;
const builtInMaterials = () => (builtIn ??= new Map(MATERIALS_DATABASE.map(({ isBuiltIn: _, ...m }) => [m.id, stable(m)])));

const meaningful = (extra: SharedExtra) => Object.values(extra).some((v) => v !== null && v !== undefined && v !== "");

/** The fields of the document in both formats. What is as in a new project is left out, as these formats always did. */
function empty(doc: HeatlossDocument): Fields {
  const { terminals, rooms, system, units, unitAssignments } = doc.ventilation;
  const isso53 = doc.older?.isso53 || doc.norm === "isso53" || doc.norm !== normOf(doc.project) || Object.keys(doc.isso53Rooms).length > 0 || JSON.stringify(doc.isso53Building) !== JSON.stringify(DEFAULT_ISSO53_BUILDING);
  // These formats never had materials: only the ones that another computer or version would not know the same.
  const materials = doc.materials.filter((m) => stable(m) !== builtInMaterials().get(m.id));
  return {
    ...(materials.length && { materials }),
    ...(doc.cooling && { cooling: doc.cooling }),
    ...(doc.tojuli && { tojuli: doc.tojuli }),
    ...(doc.rainwater && { rainwater: doc.rainwater }),
    ...(doc.ramp && { ramp: doc.ramp }),
    ...(Object.keys(doc.report).length > 0 && { report: doc.report }),
    ...(isso53 && { norm: doc.norm, isso53: { ...doc.older?.isso53, building: doc.isso53Building, rooms: doc.isso53Rooms } }),
    ...(meaningful(doc.sharedExtra) && { sharedExtra: doc.sharedExtra }),
    ...((terminals.length || Object.keys(rooms).length || system || units?.length || unitAssignments?.length) && { ventilation: doc.ventilation }),
    ...(doc.energy && { energy: doc.energy }),
    ...(doc.bengGeometry && { bengGeometry: doc.bengGeometry }),
    ...(doc.uniecReference && { uniecReference: doc.uniecReference }),
    ...(doc.calculatedFrom && { calculatedFrom: doc.calculatedFrom }),
  };
}

function drawing(doc: HeatlossDocument): Fields {
  const { rcDraft, importedBoundaries, importGeometry, ...model } = doc.model;
  return { ...doc.older?.modeller, ...model, ...(rcDraft && { rcDraft }), ...(importedBoundaries.length && { importedBoundaries }), ...(importGeometry && { importGeometry }) };
}

// ---- .ifcenergy ----

/** Where the value of the project is in the text: from the first character to the one after the last. */
function placeOfEnvelope(text: string): [number, number] {
  const key = text.indexOf(JSON.stringify(ENVELOPE_NS));
  let at = text.indexOf(":", key + ENVELOPE_NS.length + 2) + 1;
  while (/\s/.test(text[at] ?? "")) at++;
  const start = at;
  let depth = 0;
  for (; at < text.length; at++) {
    const c = text[at];
    if (c === '"') while (text[++at] !== '"' && at < text.length) { if (text[at] === "\\") at++; }
    else if (c === "{" || c === "[") depth++;
    else if ((c === "}" || c === "]") && --depth === 0) return [start, at + 1];
  }
  throw new Error("Bestand is geen geldig .ifcenergy");
}

function readEnergy(text: string, file: Fields): HeatlossDocument {
  const entry = (file.data as { path?: string; attributes?: Fields }[]).find((node) => object(node?.attributes?.[ENVELOPE_NS]));
  if (!entry) throw new Error(`Geen ${ENVELOPE_NS} attribute gevonden in IFCX-document`);
  const { version: _, exportedAt, modeller, ...given } = entry.attributes![ENVELOPE_NS] as Fields;
  if (!given.project) throw new Error(`IFCX envelope (${ENVELOPE_NS}) mist 'project' veld`);
  const [start, end] = placeOfEnvelope(text);
  const id = entry.path ?? idFrom("project", String(object(file.header)?.id ?? ""));
  return fill(id, given, object(modeller) ?? {}, { frame: text.slice(0, start) + PLACE + text.slice(end), ...(typeof exportedAt === "string" && { exportedAt }) });
}

/** A new `.ifcenergy` file, with the project, its site and its building. */
function newFrame(doc: HeatlossDocument): string {
  const uri = (code: string) => ({ code, uri: `https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/${code}` });
  const [site, building] = [idFrom("site", doc.id), idFrom("ifcenergy building", doc.id)];
  const name = doc.project.info.name;
  return JSON.stringify({
    header: { id: doc.id, ifcxVersion: "ifcx_alpha", dataVersion: "1.0.0", author: "Open Heatloss Studio", timestamp: "" },
    imports: [{ uri: "https://ifcx.dev/@standards.buildingsmart.org/ifc/core/ifc@v5a.ifcx" }, { uri: "https://ifcx.dev/@standards.buildingsmart.org/ifc/core/prop@v5a.ifcx" }],
    schemas: {},
    data: [
      { path: doc.id, children: { Site: site }, attributes: { "bsi::ifc::class": uri("IfcProject"), "bsi::ifc::prop::Name": name || "Project", [ENVELOPE_NS]: JSON.parse(PLACE) } },
      { path: site, children: { Building: building }, attributes: { "bsi::ifc::class": uri("IfcSite") } },
      { path: building, attributes: { "bsi::ifc::class": uri("IfcBuilding"), "bsi::ifc::prop::Name": name || "Building" } },
    ],
  }, null, 2);
}

function writeEnergy(doc: HeatlossDocument): string {
  const envelope = { ...doc.older?.rest, version: "1.0.0", exportedAt: doc.older?.exportedAt ?? "", project: doc.project, result: doc.result, modeller: drawing(doc), ...empty(doc) };
  const frame = doc.older?.frame ?? newFrame(doc);
  const at = frame.indexOf(PLACE);
  return frame.slice(0, at) + JSON.stringify(envelope, null, 2) + frame.slice(at + PLACE.length);
}

// ---- .json ----

function writeJson(doc: HeatlossDocument): string {
  const { projectConstructions, ...modeller } = drawing(doc);
  return JSON.stringify({ ...doc.older?.rest, version: "1.0.0", schema: JSON_SCHEMA, exported_at: doc.older?.exportedAt ?? "", project: doc.project, result: doc.result, project_constructions: projectConstructions, modeller, ...empty(doc) }, null, 2);
}

/** A project as the server keeps it, or as a `.json` file: with everything around it, or only the project itself. */
function readJsonProject(file: Fields, id: string): HeatlossDocument {
  if (file.schema !== JSON_SCHEMA || !file.project) return fill(id, { project: file }, {}, {});
  const { version: _, schema: __, exported_at, project_constructions, modeller, ...given } = file;
  return fill(id, given, { ...object(modeller), projectConstructions: project_constructions }, typeof exported_at === "string" ? { exportedAt: exported_at } : {});
}

/** The file is an export of Revit or an IFC model, for the import, not a project. */
export class ThermalExport extends Error {
  /** `text` is the file. */
  constructor(readonly text = "") {
    super("This is a thermal export of Revit or IFC, not a project. Import it with the thermal import of the app.");
  }
}

export function readOlder(text: string): HeatlossDocument {
  let file: Fields | undefined;
  try {
    file = object(JSON.parse(text.replace(/^\uFEFF/, "")));
  } catch {
    throw new Error("Ongeldig JSON-bestand");
  }
  if (!file) throw new Error("Ongeldig bestandsformaat");
  if (typeof file.source === "string" && THERMAL_SOURCES.includes(file.source)) throw new ThermalExport(text);
  return object(file.header) && Array.isArray(file.data) ? readEnergy(text, file) : readJsonProject(file, idFrom("project", text));
}

export const writeOlder = (doc: HeatlossDocument, kind: string) => (kind === "ifcenergy" ? writeEnergy(doc) : writeJson(doc));

/** A project as versions before the commands kept it in the browser. */
export const fromBrowser = ({ project, result, norm, isso53Building, isso53Rooms, sharedExtra, ventilation, energy, bengGeometry, uniecReference }: Fields, modeller: Fields): HeatlossDocument =>
  fill(newId(), { project, result, norm, isso53: { building: isso53Building, rooms: isso53Rooms }, sharedExtra, ventilation, energy, bengGeometry, uniecReference }, modeller, {});
