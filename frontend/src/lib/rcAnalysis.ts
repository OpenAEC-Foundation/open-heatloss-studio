/** Alles wat het Rc-rekenblad uitrekent, voor de pagina en voor het rapport. */
import type { VerticalPosition } from "../types";
import {
  CLIMATE_DEFAULT_SELECTION, CLIMATE_DEFAULT_STATION, CLIMATE_FORFAITAIR, decodeClimateValue, encodeClimateValue, getMonthlyClimate, listClimateOptions,
} from "./climateData";
import { calculateFastenerCorrection, diameterToCrossSection, FASTENER_MATERIALS } from "./fastenerCorrection";
import { calculateGlaser, GLASER_DEFAULTS } from "./glaserCalculation";
import { getMaterialById } from "./materialsDatabase";
import { calculateRc } from "./rcCalculation";
import type { RcDraft } from "./rcDraft";
import { calculateYearlyMoisture } from "./yearlyMoistureCalculation";

const CATEGORY_POSITION: Record<string, VerticalPosition> = { wanden: "wall", vloeren_plafonds: "floor", daken: "ceiling" };
export const positionOf = (category: string): VerticalPosition => CATEGORY_POSITION[category] ?? "wall";

/** Een nieuw blad: het klimaat van de norm, en geen bevestigingsmiddelen. */
export const DEFAULT_SHEET: Omit<RcDraft, "layers"> = {
  category: "wanden", materialType: "masonry",
  thetaI: GLASER_DEFAULTS.thetaI, thetaE: GLASER_DEFAULTS.thetaE, rhI: GLASER_DEFAULTS.rhI, rhE: GLASER_DEFAULTS.rhE,
  climateValue: encodeClimateValue(CLIMATE_DEFAULT_STATION, CLIMATE_DEFAULT_SELECTION),
  fastenerEnabled: false, fastenerMaterialIndex: 0, fastenerDiameter: 4, fastenerCountPerM2: 4, fastenerPenetration: 0,
};

export function analyseRc(sheet: RcDraft) {
  const { layers, thetaI, thetaE, rhI, rhE, climateValue } = sheet;
  const position = positionOf(sheet.category);
  const rcResult = calculateRc(layers, position);

  // Bevestigingsmiddelen: ΔU_f, door de isolatie heen als er geen diepte is gegeven
  const insulation = layers.find((l) => getMaterialById(l.materialId)?.category.startsWith("isolatie"))?.thickness ?? 0;
  const fastener = sheet.fastenerEnabled ? FASTENER_MATERIALS[sheet.fastenerMaterialIndex] : undefined;
  const deltaUf = !fastener ? 0 : calculateFastenerCorrection({
    lambdaFastener: fastener.lambdaFastener,
    crossSection: diameterToCrossSection(sheet.fastenerDiameter),
    countPerM2: sheet.fastenerCountPerM2,
    penetrationDepth: sheet.fastenerPenetration > 0 ? sheet.fastenerPenetration : insulation,
  }, insulation);

  // Het gekozen klimaat geldt alleen voor de vochtbalans, niet voor Glaser. Zonder gegevens telt de tabel van de norm.
  const { stationId, selection } = decodeClimateValue(climateValue);
  const climate = getMonthlyClimate(stationId, selection);
  const known = selection === CLIMATE_FORFAITAIR ? undefined : listClimateOptions().find((o) => o.value === climateValue);
  return {
    position, rcResult, deltaUf,
    glaserResult: calculateGlaser({ layers, position, thetaI, thetaE, rhI, rhE }),
    moistureResult: calculateYearlyMoisture(layers, position, thetaI, rhI, climate ?? undefined),
    climateUnavailable: climate === null,
    climateLabel: known?.label ?? "Forfaitair (norm)",
  };
}
