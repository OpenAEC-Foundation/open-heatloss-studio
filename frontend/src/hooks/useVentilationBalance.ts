/**
 * Gedeelde ventilatiebalans-state + handlers — één bron van waarheid voor het
 * Modeller-zijpaneel én de Ventilatiebalans-tab. Alles leest/schrijft direct
 * op `useProjectStore.ventilation`, dus een wijziging op de tab is meteen
 * zichtbaar in het zijpaneel en vice versa.
 */

import { useCallback, useMemo } from "react";

import { useProjectStore } from "../store/projectStore";
import {
  computeOverflowDistribution,
  defaultBblFunction,
  deriveVentilationDemand,
} from "../lib/ventilationBalance";
import { checkUnitCapacity, findCatalogUnit } from "../lib/ventilationUnits";
import type { BblFunctionKey, VentilationSystemKey, VentilationUnit } from "../types/ventilation";
import { runCommand } from "../openaec-kit/session";

const setSystem = (system: VentilationSystemKey) => runCommand("ventilationBalance.setSystem", { system });
const updateUnit = (id: string, partial: Partial<Omit<VentilationUnit, "id">>) => runCommand("ventilationUnit.update", { id, ...partial });
const removeUnit = (id: string) => runCommand("ventilationUnit.remove", { id });
const setUnitAssignment = (id: string, count: number) => runCommand("ventilationUnit.update", { id, count });

export function useVentilationBalance() {
  const project = useProjectStore((s) => s.project);
  const ventilation = useProjectStore((s) => s.ventilation);

  // Per-room BBL-eis (dm³/s), afgeleid uit project.rooms + bestaande sidecar.
  const ventilationRooms = useMemo(
    () => deriveVentilationDemand(project, ventilation.rooms),
    [project, ventilation.rooms],
  );

  // Gebouwbrede overdruk-verdeling: toevoer-overschot naar afvoerruimtes,
  // naar rato van oppervlak (plugin `_bereken_overdruk_verdeling`). Voedt de
  // overstroom-relaties/spleet-berekening in de Modeller.
  const overflowDistribution = useMemo(() => {
    const areasM2: Record<string, number> = {};
    for (const room of project.rooms) areasM2[room.id] = room.floor_area;
    return computeOverflowDistribution(ventilationRooms, areasM2);
  }, [project.rooms, ventilationRooms]);

  /** Schrijf de gebruiksfunctie-override voor een ruimte. */
  const changeFunction = useCallback(
    (roomId: string, fn: BblFunctionKey) => {
      runCommand("ventilationBalance.updateRoom", { id: roomId, ventilationFunction: fn });
    },
    [],
  );

  /**
   * Schrijf de bezetting (personen-toeslag). Schrijft óók de huidige
   * effectieve functie mee zodat een verse sidecar-entry niet terugvalt op de
   * generieke base-default ("verblijfsruimte") en daarmee bv. een
   * keuken-classificatie zou overschrijven.
   */
  const changeOccupancy = useCallback(
    (roomId: string, occupancy: number | undefined) => {
      const room = project.rooms.find((r) => r.id === roomId);
      const fn =
        ventilationRooms[roomId]?.ventilationFunction ??
        defaultBblFunction(String(room?.function ?? "custom"));
      runCommand("ventilationBalance.updateRoom", { id: roomId, ventilationFunction: fn, occupancy });
    },
    [ventilationRooms, project.rooms],
  );

  // Capaciteitstoets: toegewezen unit-capaciteit vs. de gecombineerde eis
  // (systeem-bewust, zie `combinedRequirementDm3s` in lib/ventilationUnits.ts).
  const unitCapacity = useMemo(() => {
    let supply = 0;
    let exhaust = 0;
    for (const vr of Object.values(ventilationRooms)) {
      supply += vr.requiredSupplyDm3s;
      exhaust += vr.requiredExhaustDm3s;
    }
    return checkUnitCapacity(
      ventilation.units,
      ventilation.unitAssignments,
      supply,
      exhaust,
      ventilation.system,
    );
  }, [
    ventilationRooms,
    ventilation.units,
    ventilation.unitAssignments,
    ventilation.system,
  ]);

  /**
   * Wijs een catalogus-unit toe: kopieer het catalogus-snapshot eenmalig naar
   * de project-unitbibliotheek (source "catalog") en zet het aantal.
   */
  const assignCatalogUnit = useCallback(
    (catalogId: string, aantal: number) => {
      const unit = findCatalogUnit(catalogId);
      if (!unit) return;
      runCommand("ventilationUnit.add", { ...unit, count: aantal });
    },
    [],
  );

  /** Voeg een custom unit toe en wijs hem direct toe (aantal 1). */
  const addCustomUnit = useCallback(
    (unit: Omit<VentilationUnit, "id" | "source">) => {
      runCommand("ventilationUnit.add", { ...unit, source: "custom", count: 1 });
    },
    [],
  );

  return {
    project,
    ventilation,
    ventilationRooms,
    overflowDistribution,
    changeFunction,
    changeOccupancy,
    setSystem,
    unitCapacity,
    assignCatalogUnit,
    addCustomUnit,
    updateUnit,
    removeUnit,
    setUnitAssignment,
  };
}
