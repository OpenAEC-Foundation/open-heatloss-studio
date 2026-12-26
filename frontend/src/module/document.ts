// The document of Open Heatloss Studio: everything a project consists of. The screen shows it through the stores in
// src/store, a command changes it (commands.ts), and ifcx.ts and older.ts read and write it.
import type { UnderlayImage } from "../components/modeller/types";
import type {
  ImportGeometry, ImportedBoundary, ModelDoor, ModelRoom, ModelWindow, ProjectConstruction, WallBoundaryType,
} from "../components/modeller/types";
import { newId } from "../openaec-kit/ids";
import type { Material } from "../lib/materialsDatabase";
import type { RcDraft } from "../lib/rcDraft";
import type { Project, ProjectResult } from "../types";
import type { BengGeometry } from "../types/bengGeometry";
import type { EnergyInput } from "../types/beng";
import type { Isso53ProjectResult } from "../types/isso53Result";
import {
  DEFAULT_ISSO53_BUILDING, DEFAULT_SHARED_EXTRA, normalizeIsso53HeatingUp,
  type ActiveNorm, type Isso53BuildingState, type Isso53RoomState, type SharedExtra,
} from "../types/projectV2";
import type { HellingbaanInput } from "../types/hellingbaan";
import type { HwaInput } from "../types/hwa";
import type { CoolingInput, ReportOptions, TojuliInput } from "../types/inputs";
import type { Uniec3CertifiedResults } from "../types/uniec";
import { VENTILATION_SYSTEMS, type VentilationState } from "../types/ventilation";

export type Result = ProjectResult | Isso53ProjectResult;

/** What was drawn or imported in the modeller. */
export interface Model {
  rooms: ModelRoom[];
  windows: ModelWindow[];
  doors: ModelDoor[];
  projectConstructions: ProjectConstruction[];
  underlay: UnderlayImage | null;
  /** By `room:wall`, and by room for floors and roofs: the id of a construction of the project or the catalogue. */
  wallConstructions: Record<string, string>;
  floorConstructions: Record<string, string>;
  roofConstructions: Record<string, string>;
  wallBoundaryTypes: Record<string, WallBoundaryType>;
  importedBoundaries: ImportedBoundary[];
  importGeometry: ImportGeometry | null;
  /** The sheet of the Rc calculator. */
  rcDraft?: RcDraft;
}

/** What an older format held that is not in the document, to write it back in that format. */
export interface Older {
  /** The `.ifcenergy` file, with {@link ENVELOPE} where the project was. */
  frame?: string;
  /** Fields beside the project that this version does not know. */
  rest?: Record<string, unknown>;
  project?: Record<string, unknown>;
  isso53?: Record<string, unknown>;
  modeller?: Record<string, unknown>;
  exportedAt?: string;
}

export interface HeatlossDocument {
  /** The path of the project in the .ifcx. */
  id: string;
  norm: ActiveNorm;
  project: Project;
  isso53Building: Isso53BuildingState;
  isso53Rooms: Record<string, Isso53RoomState>;
  sharedExtra: SharedExtra;
  ventilation: VentilationState;
  energy: EnergyInput | null;
  bengGeometry: BengGeometry | null;
  uniecReference: Uniec3CertifiedResults | null;
  result: Result | null;
  /** The input `result` was calculated from ({@link inputHash}); null when that is not known. */
  calculatedFrom: string | null;
  model: Model;
  /** Every material that a layer in the project is of, with its values (materials.ts). */
  materials: Material[];
  /** The input of the smaller calculations; null when nobody gave any. */
  cooling: CoolingInput | null;
  tojuli: TojuliInput | null;
  rainwater: HwaInput | null;
  ramp: HellingbaanInput | null;
  /** What the person chose for the report. */
  report: Partial<ReportOptions>;
  older: Older | null;
  /** The path in the .ifcx of a thing that does not follow from its id, by `kind:id`. */
  paths: Record<string, string>;
}

const DEFAULT_PROJECT: Project = {
  info: { name: "" },
  building: {
    building_type: "terraced", qv10: 100, total_floor_area: 80, security_class: "b", has_night_setback: true, warmup_time: 2,
    num_floors: 1, default_heating_system: "radiator_ht", aggregation_method: "vabi_compat",
  },
  climate: { theta_e: -10, theta_b_residential: 17, theta_b_non_residential: 14, wind_factor: 1.0, theta_water: 5 },
  ventilation: { system_type: "system_c", has_heat_recovery: false },
  rooms: [],
};

export const emptyModel = (): Model => ({
  rooms: [], windows: [], doors: [], projectConstructions: [], underlay: null, wallConstructions: {}, floorConstructions: {},
  roofConstructions: {}, wallBoundaryTypes: {}, importedBoundaries: [], importGeometry: null,
});

export const emptyDocument = (id = newId()): HeatlossDocument => ({
  id,
  norm: "isso51",
  project: structuredClone(DEFAULT_PROJECT),
  isso53Building: structuredClone(DEFAULT_ISSO53_BUILDING),
  isso53Rooms: {},
  sharedExtra: { ...DEFAULT_SHARED_EXTRA },
  ventilation: { terminals: [], rooms: {} },
  energy: null,
  bengGeometry: null,
  uniecReference: null,
  result: null,
  calculatedFrom: null,
  model: emptyModel(),
  materials: [],
  cooling: null,
  tojuli: null,
  rainwater: null,
  ramp: null,
  report: {},
  older: null,
  paths: {},
});

/** An ISSO 53 building from a file or a browser of an older version, with every field it needs. */
export const readIsso53Building = (raw: Partial<Isso53BuildingState> | null | undefined): Isso53BuildingState => ({
  ...structuredClone(DEFAULT_ISSO53_BUILDING),
  ...raw,
  heatingUp: { ...(raw?.heatingUp as object | undefined), ...normalizeIsso53HeatingUp(raw?.heatingUp) },
});

export function readVentilation(raw: unknown): VentilationState {
  const v = (raw && typeof raw === "object" ? raw : {}) as Partial<VentilationState>;
  const { terminals, rooms, system, units, unitAssignments, ...rest } = v;
  return {
    ...rest,
    ...(system && system in VENTILATION_SYSTEMS && { system }),
    terminals: Array.isArray(terminals) ? terminals : [],
    rooms: rooms && typeof rooms === "object" ? rooms : {},
    ...(Array.isArray(units) && units.length > 0 && { units }),
    ...(Array.isArray(unitAssignments) && unitAssignments.length > 0 && { unitAssignments }),
  };
}

export const withBuildingDefaults = (building: Project["building"]): Project["building"] => ({
  ...building,
  aggregation_method: building.aggregation_method ?? "vabi_compat",
  infiltration_method: building.infiltration_method ?? "per_exterior_area",
});

/** A short text that changes with everything the heat loss calculation reads. */
export function inputHash(doc: HeatlossDocument): string {
  const { info: _, building, ...rest } = doc.project;
  // Old file readers make these defaults explicit. That does not change calculation inputs.
  const project = { ...rest, building: withBuildingDefaults(building) };
  const isso53 = doc.norm === "isso53" && [doc.isso53Building, doc.isso53Rooms, doc.sharedExtra];
  // The order of the fields is not part of it: it changes when a file is opened again.
  const text = stable([doc.norm, project, isso53, doc.model.projectConstructions.map(({ id, category }) => [id, category])]);
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b + text.charCodeAt(i), 0x2c1b3c6d) ^ (b >>> 15);
  }
  return ((a >>> 0).toString(16) + (b >>> 0).toString(16).padStart(8, "0")).padStart(16, "0");
}

/** JSON with the fields in alphabetical order, and without what is empty. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join()}]`;
  if (!value || typeof value !== "object") return JSON.stringify(value) ?? "null";
  const fields = Object.entries(value).filter(([, v]) => v !== undefined && v !== null).sort(([x], [y]) => (x < y ? -1 : 1));
  return `{${fields.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join()}}`;
}

/** The result was calculated from something else than what is in the document now. */
export const outdated = (doc: HeatlossDocument) => doc.result !== null && (doc.calculatedFrom !== inputHash(doc) || (doc.norm === "isso53") !== ("totalBuildingHeatLoss" in doc.result.summary));

/** The thing with the fields that were given. null takes one away, or brings back the usual value of one that has to be there. */
export function changed<T extends object>(thing: T, fields: object, usual: object = {}): T {
  const out = { ...thing } as Record<string, unknown>;
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined || value === null) {
      if (name in usual) out[name] = (usual as Record<string, unknown>)[name];
      else delete out[name];
    } else out[name] = value;
  }
  return out as T;
}
