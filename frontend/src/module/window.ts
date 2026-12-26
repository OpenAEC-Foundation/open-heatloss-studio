import { calculateUw, fromUwBreakdown, validateUwInput } from "../lib/uwCalculation";
import type { ConstructionElement } from "../types";

/** Apply the window editor's defaults before merging a command with an existing
 * element, or linking imported elements to project constructions. Never replace
 * values explicitly supplied by a caller or already saved in a file. */
export function completeWindow<T extends Partial<ConstructionElement>>(fields: T, source: "file" | "command"): T {
  const w = fields.uw_breakdown;
  if (!w) return fields;

  let breakdown = w;
  if (w.a_g_m2 == null || w.a_f_m2 == null || w.l_g_m == null || w.u_w == null) {
    const input = fromUwBreakdown(w);
    // An older file with insufficient inputs must still open for correction.
    if (source === "file" && validateUwInput(input).length) return fields;
    const { geometry, u_w } = calculateUw(input);
    breakdown = {
      ...w,
      a_g_m2: w.a_g_m2 ?? geometry.a_g_m2,
      a_f_m2: w.a_f_m2 ?? geometry.a_f_m2,
      l_g_m: w.l_g_m ?? geometry.l_g_m,
      u_w: w.u_w ?? u_w,
    };
  }
  return { ...fields, uw_breakdown: breakdown, u_value: fields.u_value ?? breakdown.u_w };
}
