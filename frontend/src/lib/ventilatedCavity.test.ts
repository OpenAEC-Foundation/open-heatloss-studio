import { describe, expect, it } from "vitest";
import { calculateGlaser } from "./glaserCalculation";
import { MATERIALS_DATABASE } from "./materialsDatabase";
import { calculateRc } from "./rcCalculation";
import { calculateYearlyMoisture, MONTHLY_CLIMATE_NL } from "./yearlyMoistureCalculation";

function layer(name: string, thickness: number) {
  const material = MATERIALS_DATABASE.find((m) => m.name === name);
  if (!material) throw new Error(name);
  return { materialId: material.id, thickness };
}

const core = [
  layer("Gipskartonplaat", 12), layer("PE-folie 0.15mm", 0.15),
  layer("OSB", 10), layer("PIR", 100), layer("125G (dampopen gevel)", 0.1),
];
const cavity = layer("Spouw (sterk gevent.) Rd=0", 22);
const aluminium = layer("Aluminium", 2);
const wall = [...core, cavity, aluminium];
const winter = { position: "wall", thetaI: 20, thetaE: -10, rhI: 50, rhE: 90 } as const;

describe("Sterk geventileerde gevel", () => {
  it("legt het buitenklimaat direct na de gevelfolie", () => {
    const profile = calculateGlaser({ ...winter, layers: wall });
    expect(profile.hasCondensation).toBe(false);
    expect(profile.layerNames).toHaveLength(5);
    // sd binnen = 0.096 + 7.5 + 0.3 + 5, sd buiten = 0.14 m.
    const pir = profile.interfacePoints[4]!;
    expect(pir.pActual).toBeCloseTo(243.44, 2);
    expect(pir.temperature).toBeCloseTo(-9.176, 3);
    expect(pir.pSat).toBeCloseTo(278.99, 2);
    expect(profile.interfacePoints[5]!.pActual).toBeCloseTo(profile.pE);
  });

  it("geeft het hele jaar nul condensaat", () => {
    const year = calculateYearlyMoisture(wall, "wall", 20, 50)!;
    expect(year.maxMa).toBe(0);
    expect(year.months).toHaveLength(12);
    expect(year.months.every(m => m.ma === 0)).toBe(true);
    expect(year.hasRisk).toBe(false);
    expect(year.driesOut).toBe(true);
  });

  it("telt ook isolatie en stijlen buiten de spouw niet mee", () => {
    const exterior = { ...layer("PIR", 70), stud: { ...layer("OSB", 10), width: 40, spacing: 600 } };
    const result = calculateRc([...wall, exterior], "wall");
    expect(result.layers).toHaveLength(8);
    expect(result.rSe).toBe(0.13);
    expect(result.rc).toBeCloseTo(4.472749, 6);
    expect(result.rTotal).toBeCloseTo(4.732749, 6);
    expect(result.uValue).toBeCloseTo(0.211, 3);
    expect(calculateRc(wall, "ceiling").rSe).toBe(0.10);
    expect(calculateRc(wall, "floor").rSe).toBe(0.17);
  });

  it.each(["Spouw (niet gevent.) Rd=0.17", "Spouw (gevent.) Rd=0.09"])(
    "behoudt de bekleding bij %s", (name) => {
      const layers = [...core, layer(name, 22), aluminium];
      expect(calculateRc(layers, "wall").rSe).toBe(0.04);
      expect(calculateGlaser({ ...winter, layers }).hasCondensation).toBe(true);
      const year = calculateYearlyMoisture(layers, "wall", 20, 50)!;
      expect(year.months[11]!.ma).toBeGreaterThan(0);
      expect(year.months[6]!.ma).toBe(0);
      expect(year.driesOut).toBe(true);
    },
  );

  it("signaleert blijvende ophoping bij een koud jaar zonder droging", () => {
    const cold = MONTHLY_CLIMATE_NL.map(m => ({ ...m, thetaE: -5, rhE: 90 }));
    const year = calculateYearlyMoisture([...core, aluminium], "wall", 20, 50, cold)!;
    expect(year.months.every(m => m.gc > 0)).toBe(true);
    expect(year.driesOut).toBe(false);
  });
});
