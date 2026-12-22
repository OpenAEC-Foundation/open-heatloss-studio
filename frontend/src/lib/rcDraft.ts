import type { ProjectConstruction } from "../components/modeller/types";

export interface RcDraft extends Pick<ProjectConstruction, "category" | "materialType" | "layers"> {
  thetaI: number;
  thetaE: number;
  rhI: number;
  rhE: number;
  climateValue: string;
  fastenerEnabled: boolean;
  fastenerMaterialIndex: number;
  fastenerDiameter: number;
  fastenerCountPerM2: number;
  fastenerPenetration: number;
}

export function readRcDraft(value?: RcDraft): RcDraft | undefined {
  if (!value || !Array.isArray(value.layers) || !value.layers.length ||
      !value.layers.every(l => l && typeof l.materialId === "string" && Number.isFinite(l.thickness)) ||
      !["wanden", "vloeren_plafonds", "daken"].includes(value.category) ||
      !["masonry", "non_masonry"].includes(value.materialType) ||
      typeof value.climateValue !== "string" || typeof value.fastenerEnabled !== "boolean" ||
      ![value.thetaI, value.thetaE, value.rhI, value.rhE, value.fastenerMaterialIndex,
        value.fastenerDiameter, value.fastenerCountPerM2, value.fastenerPenetration].every(Number.isFinite)) {
    return undefined;
  }
  return value;
}
