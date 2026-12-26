import type { VerticalPosition } from "../types";
import { getMaterialById } from "./materialsDatabase";

const R_SI: Record<VerticalPosition, number> = {
  wall: 0.13,
  ceiling: 0.10,
  floor: 0.17,
};

/**
 * ISO 6946 en ISO 13788 §6.4.2: het buitenklimaat begint bij de eerste
 * sterk geventileerde spouw. Aan die zijde geldt de overgangsweerstand
 * voor stilstaande lucht. Alleen de sterke spouw heeft een vaste Rd van nul.
 */
export function constructionBoundary<T extends { materialId: string }>(
  layers: T[], position: VerticalPosition, materialById = getMaterialById,
) {
  const index = layers.findIndex(({ materialId }) => {
    const mat = materialById(materialId);
    return mat?.category === "spouw" && mat.rdFixed === 0;
  });
  const rSi = R_SI[position];
  return {
    activeLayers: index < 0 ? layers : layers.slice(0, index),
    rSi,
    rSe: index < 0 ? 0.04 : rSi,
  };
}
