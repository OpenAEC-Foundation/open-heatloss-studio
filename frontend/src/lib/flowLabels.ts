/** Een debiet als tekst, voor de schermen en het rapport. */
import { FLOW_UNIT_DECIMALS, FLOW_UNIT_LABELS, flowToDisplay, otherFlowUnit, type FlowDisplayUnit } from "../types/ventilation";
import { formatDecimals } from "./formatNumber";

/**
 * Store-waarde (dm³/s) → weergave-string in de gekozen eenheid, inclusief
 * eenheid-label. Afronding alleen hier (weergave): dm³/s op 1 decimaal,
 * m³/h op hele getallen ({@link FLOW_UNIT_DECIMALS}).
 */
export function flowDisplayLabel(dm3s: number, unit: FlowDisplayUnit): string {
  return `${formatDecimals(flowToDisplay(dm3s, unit), FLOW_UNIT_DECIMALS[unit])} ${FLOW_UNIT_LABELS[unit]}`;
}

/** Weergave-string in de *andere* eenheid (secundair, tussen haakjes). */
export function flowSecondaryLabel(
  dm3s: number,
  unit: FlowDisplayUnit,
): string {
  return flowDisplayLabel(dm3s, otherFlowUnit(unit));
}

/**
 * "12.5 dm³/s" — dm³/s primair (vaste eenheid). Gebruikt door contexten die
 * NIET met de UI-toggle meeschakelen: het rapport
 * (`lib/ventilationReportBuilder.ts`, genormeerd op dm³/s) en het
 * Modeller-zijpaneel.
 */
export function flowLabel(dm3s: number): string {
  return flowDisplayLabel(dm3s, "dm3s");
}

/** "45 m³/h" — vaste m³/h-weergave (zie {@link flowLabel} voor de context). */
export function m3hLabel(dm3s: number): string {
  return flowDisplayLabel(dm3s, "m3h");
}
