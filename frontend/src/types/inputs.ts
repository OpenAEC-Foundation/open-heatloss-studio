/** Input of the smaller calculations, and what goes in the report. All of it is in the project (module/document.ts). */
import type { HellingbaanInput } from "./hellingbaan";
import type { HwaInput, HwaRoofSurface } from "./hwa";

/** The quick estimate of the cooling need; `SimplifiedCoolingRequest` in src-tauri/src/commands.rs. */
export interface CoolingInput {
  living_area_m2: number;
  other_area_m2: number;
  dwelling_count: number;
  persons_per_dwelling: number;
  infiltration_m3_per_h: number;
  natural_ventilation_m3_per_h: number;
  mechanical_supply_m3_per_h: number;
  peak_hour: number;
  construction_year: number;
  opaque_area_m2: number;
  solar_load_w: number;
  glazing_transmission_w: number;
}

export const DEFAULT_COOLING: CoolingInput = {
  living_area_m2: 80, other_area_m2: 40, dwelling_count: 1, persons_per_dwelling: 2.5, infiltration_m3_per_h: 100, natural_ventilation_m3_per_h: 0,
  mechanical_supply_m3_per_h: 150, peak_hour: 17, construction_year: 2020, opaque_area_m2: 100, solar_load_w: 4400, glazing_transmission_w: 286,
};

export type CoolingSystemKind = "compression_cooling" | "absorption_cooling" | "free_cooling";
export interface CoolingSystem {
  type: CoolingSystemKind;
  scop_cooling?: number;
  cop?: number;
  factor?: number;
}

/** TO-juli of the whole project; `TojuliInputs` in openaec-project-shared, with the product the system was taken from. */
export interface TojuliInput {
  system: CoolingSystem;
  distribution: { efficiency: number };
  emission: { efficiency: number; regulation_factor: number };
  shading_factor: number;
  heating_setpoint_c: number;
  cooling_setpoint_c: number;
  /** An id of the BCRG catalogue (lib/productCatalog.ts); not there when the system was typed. */
  product?: string;
}

export const DEFAULT_TOJULI: TojuliInput = {
  system: { type: "compression_cooling", scop_cooling: 3.5 },
  distribution: { efficiency: 0.95 },
  emission: { efficiency: 0.95, regulation_factor: 0.95 },
  shading_factor: 1.0,
  heating_setpoint_c: 20,
  cooling_setpoint_c: 24,
};

export const newRoofSurface = (id: string, number: number): HwaRoofSurface => ({
  id, name: `Dakvlak ${number}`, areaInputMode: "lxb", pitchDeg: 0, flatRoofFinish: null, facadeContributionM2: 0, downpipeCount: 1,
});

export const DEFAULT_RAINWATER: HwaInput = { surfaces: [], rainIntensityLpMinM2: 1.8, systemMode: "traditioneel" };

export const DEFAULT_RAMP: HellingbaanInput = { hoogteMm: 3600, garageTypeId: "stalling", metOvergang: true, breedteMm: 2750 };

export interface ReportSections {
  colofon: boolean;
  toc: boolean;
  uitgangspunten: boolean;
  constructies: boolean;
  vertrekkenOverzicht: boolean;
  perVertrek: boolean;
  diagrammen: boolean;
  gebouwresultaten: boolean;
  /** TO-juli vereenvoudigde koelbehoefte (NTA 8800 bijlage AA). Opt-in. */
  tojuli: boolean;
  backcover: boolean;
}

export interface ReportOptions extends ReportSections {
  pageSize: "A4" | "A3";
  orientation: "portrait" | "landscape";
}

export const DEFAULT_REPORT: ReportOptions = {
  pageSize: "A4", orientation: "portrait",
  colofon: true, toc: true, uitgangspunten: true, constructies: true, vertrekkenOverzicht: true, perVertrek: true, diagrammen: true, gebouwresultaten: true,
  tojuli: false, backcover: true,
};
