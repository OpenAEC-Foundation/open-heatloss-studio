// A project with everything in it that the app can make, for the tests and for openaec/everything.ifcx.
import type { Params } from "../openaec-kit/session";

// One transparent pixel, so the report and the drawing can actually decode the image.
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=";

/** The commands that make it, one after the other. `$name` is the id that the command with this name gave. */
export const everything: [string, Params, string?][] = [
  ["project.update", {
    name: "Alles in één", project_number: "2026-001", address: "Dorpsstraat 1, Zwijndrecht", client: "OpenAEC", date: "2026-01-31", engineer: "OpenAEC", notes: "Regel 1\nRegel 2 “é €”",
    cover_image: { data: png, media_type: "image/png", filename: "voor.png" }, header_image: { data: png, media_type: "image/png" }, footer_image: { data: png, media_type: "image/png" },
    report_style: { margin_top_mm: 20, accent_color_hex: "#d97706" },
  }],
  ["building.update", { building_type: "detached", qv10: 87.5, total_floor_area: 142.3, security_class: "a", built_after_2015: true, c_eff: 50, heating_control_type: "per_zone", has_night_setback: true, warmup_time: 2, building_height: 9.2, num_floors: 3, default_heating_system: "radiator_lt", aggregation_method: "vabi_compat", infiltration_method: "per_exterior_area", frame_u_value: 1.1 }],
  ["climate.update", { theta_e: -9, theta_b_residential: 16, theta_b_non_residential: 13, wind_factor: 1.1, theta_water: 4 }],
  ["ventilation.update", { system_type: "system_d", has_heat_recovery: true, heat_recovery_efficiency: 0.9, frost_protection: "central_enthalpy", supply_temperature: 16, has_preheating: true, preheating_temperature: 2 }],
  ["location.update", { postcode: "3331 AA", location: "Zwijndrecht", notes: "Hoekkavel", construction_year: 2026, num_storeys: 3, building_type: { kind: "woning", subtype: "detached" }, q_v10_spec_dm3_s_m2: 0.4, infiltration_m3_per_h: 30, mechanical_supply_m3_per_h: 150, mechanical_exhaust_m3_per_h: 150 }],
  ["isso53.updateBuilding", { buildingShape: "eenLaagMetKap", constructionYear: 2020, heatingUp: { setbackActive: true, pWPerM2Override: 12 } }],
  ["zone.add", { name: "Begane grond" }, "zone"],
  ["zone.add", { name: "Verdieping" }],
  ["construction.add", { name: "Stuc 10 | KZS 100", category: "wanden", materialType: "masonry", verticalPosition: "wall", catalogueSourceId: "spouwmuur-nieuwbouw", layers: [{ materialId: "afwerking-stucwerk-gips", thickness: 10 }, { materialId: "metselwerk-kalkzandsteen", thickness: 100, lambdaOverride: 0.9 }, { materialId: "isolatie-kunststof-pir", thickness: 110, stud: { materialId: "hout-naaldhout", width: 38, spacing: 600 } }], ifcSource: { wallTypeName: "NL_buitenwand", globalId: "2O2Fr$t4X7Zf8NOew3FNr2", originalMaterialNames: ["kalkzandsteen"] } }, "wall"],
  ["construction.add", { name: "Triple glas", category: "kozijnen_vullingen", materialType: "non_masonry", verticalPosition: "wall", uValue: 0.8 }, "glass"],
  ["room.add", { name: "Hal", function: "hallway", floor_area: 8, height: 2.6 }, "hall"],
  ["room.add", {
    name: "Woonkamer", function: "living_room", custom_temperature: 21, floor_area: 40.5, height: 2.7, heating_system: "floor_heating_main_low", ventilation_rate: 36.45, has_mechanical_exhaust: false, has_mechanical_supply: true,
    fraction_outside_air: 1, supply_air_temperature: 16, internal_air_temperature: 20, air_source_room_id: "$hall", clamp_positive: true, zoneId: "$zone",
  }, "living"],
  ["element.add", { roomId: "$living", description: "Voorgevel", area: 12.3, u_value: 0.21, boundary_type: "exterior", material_type: "masonry", vertical_position: "wall", temperature_factor: 1, use_forfaitaire_thermal_bridge: true, custom_delta_u_tb: 0.02, project_construction_id: "$wall", catalog_ref: "cat-1", layers: [{ materialId: "metselwerk-kalkzandsteen", thickness: 100 }] }, "facade"],
  ["element.add", { roomId: "$living", description: "Wand naar hal", area: 9, u_value: 2.1, boundary_type: "adjacent_room", adjacent_room_id: "$hall", adjacent_temperature: 15 }],
  ["element.add", { roomId: "$living", description: "Begane grondvloer", area: 40.5, u_value: 0.25, boundary_type: "ground", vertical_position: "floor", has_embedded_heating: true, ground_params: { u_equivalent: 0.13, ground_water_factor: 1, fg2: 0.4 } }],
  ["element.add", {
    roomId: "$living", description: "Raam", area: 4.2, u_value: 1.05, boundary_type: "exterior", material_type: "non_masonry", project_construction_id: "$glass",
    uw_breakdown: { width_mm: 2000, height_mm: 2100, frame_width_mm: 80, pane_columns: 2, pane_rows: 1, u_g: 0.6, u_g_source: "Drievoudig", u_f: 1.1, u_f_source: "Kunststof", spacer: "warm_edge_foam", psi_g: 0.04, psi_g_is_manual: false, a_g_m2: 3.5, a_f_m2: 0.7, l_g_m: 11.2, u_w: 1.05 },
  }],
  ["isso53.updateRoom", { id: "$living", gebruiksFunctie: "kantoor", ruimteType: "vergaderruimte", personen: 4, infiltrationReductionZ: 0.5, isUnheated: false }],
  ["ventilationBalance.setSystem", { system: "D" }],
  ["ventilationBalance.updateRoom", { id: "$living", ventilationFunction: "verblijfsruimte", requiredSupplyDm3s: 28.4, requiredExhaustDm3s: 0, airSourceRoomId: "$hall", occupancy: 4 }],
  ["terminal.add", { roomId: "$living", type: "supply", wallIndex: 1, offsetMm: 400, flowDm3s: 14.2, mark: "T1" }],
  ["terminal.add", { roomId: "$hall", type: "exhaust", positionMm: { x: 1200, y: 800 }, source: "revit" }],
  ["ventilationUnit.add", { id: "zehnder-q350", type: "wtw", fabrikant: "Zehnder", model: "ComfoAir Q350", capaciteitM3h: 350, rendement: 0.92, geluidDb: 38, source: "catalog", count: 2 }],
  ["energy.update", {
    heating: { generator: "heat_pump_air", cop: 4.1, emission: "floor_heating", coverage_fraction: 1, source: { kind: "kwaliteitsverklaring", reference: "20201234" } }, dhw: { generator: "heat_pump", efficiency: 2.8, dwtw: { efficiency: 0.5 }, has_solar_boiler: true, solar_boiler_fraction: 0.4 },
    ventilation: { system: "D", wtw_efficiency: 0.9, sfp_w_per_m3h: 0.3, bypass_enabled: true }, cooling: { generator: "free_cooling", free_cooling_fraction: 0.8 }, automation: { bacs_class: "B" },
    pv: [{ name: "Zuid", peak_power_kwp: 4.2, azimuth_degrees: 180, tilt_degrees: 35, shadow_factor: 0.95 }, { peak_power_kwp: 2, azimuth_degrees: 90, tilt_degrees: 10 }],
  }],
  ["beng.update", {
    opaque_defs: [{ id: "OP-1", omschrijving: "Gevel", kind: "gevel", thermal: { rc: 4.7 } }, { id: "OP-2", kind: "vloer", thermal: { u: 0.2 } }],
    window_defs: [{ id: "K-1", kind: "raam", u_w_per_m2k: 1.1, ggl: 0.5, area_m2: 2.4 }],
    zones: [{ id: "RZ-1", naam: "Rekenzone", a_g_m2: 120, woningtype: "vrijstaand", gevels: [
      { id: "G-1", omschrijving: "Zuidgevel", vlak_type: "gevel", grenst_aan: { buitenlucht: { orientatie: "zuid" } }, bruto_buiten_opp_m2: 45, helling_deg: 90, constructie_ref: "OP-1", ramen: [{ kozijn_ref: "K-1", aantal: 3, belemmering: "minimal", zonwering: { f_c: 0.2, control: "automatic" }, zomernachtventilatie: true }] },
      { id: "G-2", vlak_type: "vloer", grenst_aan: "vloer_op_maaiveld_boven_grond", bruto_buiten_opp_m2: 60, omtrek_p_m: 32, constructie_ref: "OP-2" },
    ] }],
  }],
  ["model.addRoom", { name: "Woonkamer", function: "living_room", polygon: [{ x: 0, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 4500 }, { x: 0, y: 4500 }], floor: 0, height: 2700, elevation: 0, temperature: 20 }, "drawn"],
  ["model.addRoom", { name: "Slaapkamer", polygon: [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 3000 }], floor: 1 }, "bedroom"],
  ["model.addWindow", { roomId: "$drawn", wallIndex: 0, offset: 1000, width: 1800, height: 1500, sillHeight: 900 }, "window"],
  ["model.addDoor", { roomId: "$drawn", wallIndex: 2, offset: 300, width: 930, swing: "right" }, "door"],
  ["model.assign", { roomId: "$drawn", part: "wall", wallIndex: 0, construction: "$wall", boundary: "exterior" }],
  ["model.assign", { roomId: "$drawn", part: "wall", wallIndex: 1, boundary: "neighbor" }],
  ["model.assign", { roomId: "$drawn", part: "floor", construction: "$wall" }],
  ["model.assign", { roomId: "$drawn", part: "roof", construction: "plat-dak-nieuwbouw" }],
  ["model.setUnderlay", { dataUrl: `data:image/png;base64,${png}`, fileName: "plattegrond.png", width: 12000, height: 9000 }],
  ["tojuli.update", { system: { type: "compression_cooling", scop_cooling: 4.6 }, distribution: { efficiency: 0.9 }, emission: { efficiency: 1, regulation_factor: 0.97 }, shading_factor: 0.8, heating_setpoint_c: 20, cooling_setpoint_c: 25, product: "koeling-1" }],
  ["cooling.update", { living_area_m2: 90, dwelling_count: 2, peak_hour: 16 }],
  ["rainwater.update", { rainIntensityLpMinM2: 1.8, systemMode: "uv", uvSystemCapacityLpMin: 1200 }],
  ["rainwater.addSurface", { name: "Zuid", lengthM: 10, widthM: 4.5, pitchDeg: 0, flatRoofFinish: "grind", facadeContributionM2: 6, downpipeCount: 2 }, "roof"],
  ["rainwater.addSurface", { areaInputMode: "vrij", areaM2: 32.5, pitchDeg: 45 }],
  ["ramp.update", { hoogteMm: 3000, garageTypeId: "openbaar", metOvergang: false, breedteMm: 3500, hellingOverridePercent: 12 }],
  ["report.update", { pageSize: "A3", orientation: "landscape", toc: false }],
  ["rcSheet.update", { sheet: { category: "daken", materialType: "non_masonry", layers: [{ materialId: "hout-osb", thickness: 18 }], thetaI: 20, thetaE: -10, rhI: 50, rhE: 80, climateValue: "norm", fastenerEnabled: true, fastenerMaterialIndex: 0, fastenerDiameter: 4, fastenerCountPerM2: 4, fastenerPenetration: 100 } }],
];

/** Give the commands; `run` gives the answer of one. The answer is the ids by name. */
export async function makeEverything(run: (id: string, params: Params) => unknown): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  const filled = (value: unknown): unknown => {
    if (typeof value === "string" && value.startsWith("$")) return ids[value.slice(1)] ?? value;
    if (Array.isArray(value)) return value.map(filled);
    return value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, filled(v)])) : value;
  };
  for (const [id, params, name] of everything) {
    const answer = (await run(id, filled(params) as Params)) as { id?: string } | undefined;
    if (name) ids[name] = answer!.id!;
  }
  return ids;
}
