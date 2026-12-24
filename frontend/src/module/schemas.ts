// What the terms of this app in an .ifcx mean: these definitions are in `schemas` of every file (openaec/GIDS.md), and belong in
// parts/open-heatloss-studio.ifcx of ifcx-schema too. `?` is a field that may be missing, `[]` a list, `->` a path of
// another node. The names of the fields are those of the calculation (schemas/v1/project.schema.json).

interface Field {
  dataType: string;
  optional?: true;
  objectRestrictions?: { values: Record<string, Field> };
  arrayRestrictions?: { value: Field };
}

const SHAPES: Record<string, string> = {
  Point: "x:Real y:Real",
  Stud: "materialId:String width:Real spacing:Real",
  Source: "kind:String reference:String?",
  Layer: "materialId:String thickness:Real lambdaOverride:Real? stud:Stud?",
  Ground: "u_equivalent:Real ground_water_factor:Real? fg2:Real?",
  Uw: "width_mm:Real height_mm:Real frame_width_mm:Real pane_columns:Integer pane_rows:Integer u_g:Real u_g_source:String? u_f:Real u_f_source:String? spacer:String? psi_g:Real psi_g_is_manual:Boolean a_g_m2:Real a_f_m2:Real l_g_m:Real u_w:Real",
  Kind: "kind:String subtype:String",
  HeatingUp: "setbackActive:Boolean regimeType:String setbackHoursWeekday:Real setbackHoursWeekend:Real degreesWeekday:Real degreesWeekend:Real airChanges:String warmupHoursWeekday:Real warmupHoursWeekend:Real mechanicalSupplyOff:Boolean pWPerM2Override:Real? simultaneityFactor:Real",
  Dwtw: "efficiency:Real douche_aandeel:Real? source:Source?",
  Style: "margin_top_mm:Real? margin_bottom_mm:Real? margin_horizontal_mm:Real? accent_color_hex:String?",
  Placement: "kozijn_ref:-> aantal:Integer? belemmering:String? zonwering:Shading? zomernachtventilatie:Boolean?",
  Shading: "f_c:Real control:String",
  Thermal: "rc:Real? u:Real?",
  Assigned: "aantal:Integer zoneId:String?",
  Wall: "wall:Integer construction:String? boundary:String?",
  Transmission: "h_t_exterior:Real h_t_adjacent_rooms:Real h_t_unheated:Real h_t_adjacent_buildings:Real h_t_ground:Real h_t_water:Real? phi_t:Real norm_refs:String[]?",
  Infiltration: "h_i:Real z_i:Real phi_i:Real norm_refs:String[]?",
  VentilationLoss: "h_v:Real f_v:Real q_v:Real phi_v:Real phi_vent:Real norm_refs:String[]?",
  HeatingUpLoss: "phi_hu:Real p:Real a_g:Real norm_refs:String[]?",
  SystemLoss: "phi_floor_loss:Real phi_wall_loss:Real phi_ceiling_loss:Real phi_system_total:Real norm_refs:String[]?",
  System: "type:String scop_cooling:Real? cop:Real? factor:Real?",
  Distribution: "efficiency:Real",
  Emission: "efficiency:Real regulation_factor:Real",
  IfcSource: "wallTypeName:String globalId:String originalMaterialNames:String[]",
};

const IMAGE = "data:String media_type:String filename:String?";
const TERMS: Record<string, string> = {
  id: "=String",
  // The project
  project: "norm:String calculatedFrom:String?",
  info: "address:String? date:String? engineer:String? notes:String? report_style:Style?",
  coverImage: IMAGE, headerImage: IMAGE, footerImage: IMAGE,
  uniec: "app_version:String? beng1_kwh_m2_jr:Real? beng1_limit_kwh_m2_jr:Real? beng2_kwh_m2_jr:Real? beng2_limit_kwh_m2_jr:Real? beng3_pct:Real? beng3_limit_pct:Real? tojuli:Real? tojuli_limit:Real? energy_label:String? heating_primary_kwh:Real? hot_water_primary_kwh:Real? cooling_primary_kwh:Real? fans_primary_kwh:Real? pv_production_kwh:Real? cooling_demand_kwh:Real? warmtebehoefte_kwh_m2:Real? vormfactor:Real? verlies_opp_m2:Real? gebruiks_opp_m2:Real?",
  rcSheet: "category:String materialType:String layers:Layer[] thetaI:Real thetaE:Real rhI:Real rhE:Real climateValue:String fastenerEnabled:Boolean fastenerMaterialIndex:Integer fastenerDiameter:Real fastenerCountPerM2:Real fastenerPenetration:Real",
  report: "pageSize:String? orientation:String? colofon:Boolean? toc:Boolean? uitgangspunten:Boolean? constructies:Boolean? vertrekkenOverzicht:Boolean? perVertrek:Boolean? diagrammen:Boolean? gebouwresultaten:Boolean? tojuli:Boolean? backcover:Boolean?",
  // The values a layer was calculated with; layers point at it with its id.
  material: "category:String brand:String? lambda:Real? lambdaWet:Real? mu:Real rho:Real? rdFixed:Real? sdFixed:Real? alpha:Real? keywords:String[] hatchPattern:String?",
  other: "=Object",
  // The building
  building: "building_type:String qv10:Real total_floor_area:Real security_class:String built_after_2015:Boolean? c_eff:Real? heating_control_type:String? has_night_setback:Boolean? warmup_time:Real? building_height:Real? num_floors:Integer? default_heating_system:String? aggregation_method:String? infiltration_method:String? frameUValueOverride:Real?",
  climate: "theta_e:Real? theta_b_residential:Real? theta_b_non_residential:Real? wind_factor:Real? theta_water:Real?",
  ventilation: "system_type:String has_heat_recovery:Boolean? heat_recovery_efficiency:Real? frost_protection:String? supply_temperature:Real? has_preheating:Boolean? preheating_temperature:Real?",
  ventilationBalance: "system:String?",
  location: "postcode:String? location:String? notes:String? construction_year:Integer? num_storeys:Integer? building_type:Kind? q_v10_spec_dm3_s_m2:Real? infiltration_m3_per_h:Real? mechanical_supply_m3_per_h:Real? mechanical_exhaust_m3_per_h:Real?",
  isso53Building: "buildingShape:String buildingPosition:String windPressureType:String thermalMass:String ventilationSystem:String bouwfase:String constructionYear:Integer? thetaMe:Real qv10KarClass:String heatingUp:HeatingUp",
  heating: "generator:String cop:Real? hr_class:String? district_factor:Real? emission:String? distribution_efficiency:Real? control_factor:Real? coverage_fraction:Real? source:Source?",
  dhw: "generator:String efficiency:Real? dwtw:Dwtw? has_solar_boiler:Boolean? solar_boiler_fraction:Real? source:Source?",
  energyVentilation: "system:String wtw_efficiency:Real? sfp_w_per_m3h:Real? bypass_enabled:Boolean? mechanical_supply_m3_per_h:Real? mechanical_exhaust_m3_per_h:Real? infiltration_m3_per_h:Real? source:Source?",
  cooling: "generator:String seer:Real? cop:Real? free_cooling_fraction:Real? source:Source?",
  // The input of the smaller calculations: a quick estimate of the cooling need, TO-juli, rainwater drains and a ramp for cars.
  coolingEstimate: "living_area_m2:Real other_area_m2:Real dwelling_count:Integer persons_per_dwelling:Real infiltration_m3_per_h:Real natural_ventilation_m3_per_h:Real mechanical_supply_m3_per_h:Real peak_hour:Integer construction_year:Integer opaque_area_m2:Real solar_load_w:Real glazing_transmission_w:Real",
  tojuli: "system:System distribution:Distribution emission:Emission shading_factor:Real heating_setpoint_c:Real cooling_setpoint_c:Real product:String?",
  rainwater: "rainIntensityLpMinM2:Real systemMode:String uvSystemCapacityLpMin:Real?",
  roofSurface: "areaInputMode:String lengthM:Real? widthM:Real? areaM2:Real? pitchDeg:Real flatRoofFinish:String? facadeContributionM2:Real downpipeCount:Integer afschotMmPerM:Real?",
  ramp: "hoogteMm:Real garageTypeId:String metOvergang:Boolean breedteMm:Real hellingOverridePercent:Real?",
  automation: "bacs_class:String",
  // There is a NTA 8800 energy input, or geometry, also when nothing is in it yet.
  energy: "=Object",
  bengGeometry: "=Object",
  // What the calculation gave, on the project and on each room. ISSO 51 and ISSO 53 each have their own fields.
  buildingResult: "total_envelope_loss:Real total_neighbor_loss:Real total_ventilation_loss:Real total_heating_up:Real total_system_losses:Real connection_capacity:Real collective_contribution:Real phi_hl_build:Real? phi_hl_verdeler:Real? aggregation_method:String?",
  roomResult: "room_name:String theta_i:Real transmission:Transmission infiltration:Infiltration ventilation:VentilationLoss heating_up:HeatingUpLoss system_losses:SystemLoss total_heat_loss:Real basis_heat_loss:Real extra_heat_loss:Real",
  isso53BuildingResult: "totalTransmissionLoss:Real totalVentilationLoss:Real totalVentilationFlow:Real totalInfiltrationLoss:Real totalHeatingUp:Real totalSystemLosses:Real totalInternalGains:Real totalBuildingHeatLoss:Real connectionCapacityIndividual:Real connectionCapacityCollective:Real shellHeatLoss:Real infiltrationReductionFactorZ:Real heatingUpSimultaneityFactor:Real infiltrationMethodOrigin:String",
  isso53RoomResult: "roomName:String thetaI:Real phiT:Real phiV:Real phiI:Real phiHu:Real phiSystem:Real phiGain:Real totalHeatLoss:Real hTExterior:Real hTAdjacentRooms:Real hTUnheated:Real hTAdjacentBuildings:Real hTGround:Real hV:Real hI:Real qV:Real",
  // Of rooms that are no longer there.
  otherResults: "=Object[]",
  otherIsso53Rooms: "=Object",
  otherRoomVentilation: "=Object",
  otherUnits: "=Object[]",
  otherAssignments: "=Object",
  // Things of their own
  zone: "=Object",
  room: "function:String heating_system:String custom_temperature:Real? ventilation_rate:Real? has_mechanical_exhaust:Boolean? has_mechanical_supply:Boolean? fraction_outside_air:Real? supply_air_temperature:Real? internal_air_temperature:Real? air_source_room_id:->? clamp_positive:Boolean? zoneId:->?",
  isso53Room: "gebruiksFunctie:String ruimteType:String personen:Real? infiltrationReductionZ:Real unheatedFactor:Real? isUnheated:Boolean?",
  roomVentilation: "ventilationFunction:String requiredSupplyDm3s:Real requiredExhaustDm3s:Real airSourceRoomId:->? occupancy:Real?",
  element: "area:Real u_value:Real boundary_type:String material_type:String vertical_position:String? temperature_factor:Real? adjacent_room_id:->? adjacent_temperature:Real? use_forfaitaire_thermal_bridge:Boolean? custom_delta_u_tb:Real? ground_params:Ground? has_embedded_heating:Boolean? project_construction_id:->? catalog_ref:String?",
  layers: "=Layer[]",
  uw: SHAPES.Uw!,
  construction: "category:String materialType:String verticalPosition:String uValue:Real? catalogueSourceId:String? ifcSource:IfcSource?",
  terminal: "roomId:-> type:String source:String wallIndex:Integer? offsetMm:Real? positionMm:Point? flowDm3s:Real? mark:String?",
  ventilationUnit: "type:String fabrikant:String model:String capaciteitM3h:Real rendement:Real? geluidDb:Real? source:String assigned:Assigned[]?",
  pv: "peak_power_kwp:Real azimuth_degrees:Real tilt_degrees:Real system_efficiency:Real? inverter_efficiency:Real? shadow_factor:Real? source:Source?",
  bengOpaque: "omschrijving:String? kind:String thermal:Thermal",
  bengWindow: "omschrijving:String? kind:String u_w_per_m2k:Real ggl:Real? area_m2:Real",
  bengZone: "naam:String? a_g_m2:Real bouwwijze_vloer:String? bouwwijze_wand:String? woningtype:String?",
  bengBoundary: "omschrijving:String? vlak_type:String bruto_buiten_opp_m2:Real helling_deg:Real? omtrek_p_m:Real? constructie_ref:-> ramen:Placement[]?",
  bengAdjacency: "kind:String orientatie:String?",
  drawnRoom: "number:String? function:String polygon:Point[] floor:Integer height:Real elevation:Real? temperature:Real? floorConstruction:String? roofConstruction:String? walls:Wall[]?",
  drawnWindow: "roomId:-> wallIndex:Integer offset:Real width:Real height:Real? sillHeight:Real?",
  drawnDoor: "roomId:-> wallIndex:Integer offset:Real width:Real height:Real? swing:String",
  underlay: "dataUrl:String fileName:String x:Real y:Real width:Real height:Real opacity:Real rotation:Real locked:Boolean",
  importedBoundary: "roomId:-> adjacentRoomId:-> orientation:String boundaryCondition:String area_m2:Real compass:String?",
  importedGeometry: "trueNorthDeg:Real?",
  importedFootprint: "roomId:-> polygon:Real[][] name:String? level:String? heightM:Real? floorZ:Real?",
  importedSurface: "of:String vertices:Real[][]",
};

function field(kind: string): Field {
  if (kind.endsWith("?")) return { ...field(kind.slice(0, -1)), optional: true };
  if (kind.endsWith("[]")) return { dataType: "Array", arrayRestrictions: { value: field(kind.slice(0, -2)) } };
  if (kind === "->") return { dataType: "Reference" };
  const shape = SHAPES[kind];
  return shape ? shaped(shape) : { dataType: kind };
}

const shaped = (shape: string): Field => ({
  dataType: "Object",
  objectRestrictions: { values: Object.fromEntries(shape.split(" ").map((part) => { const at = part.indexOf(":"); return [part.slice(0, at), field(part.slice(at + 1))]; })) },
});

export const OWN = "openaec::heatloss::";
export const schemas = Object.fromEntries(Object.entries(TERMS).map(([term, shape]) => [OWN + term, { value: shape.startsWith("=") ? field(shape.slice(1)) : shaped(shape) }]));

/** Attributes whose fields say something each by itself: two people may change one of them each. */
export const SEPARATE = ["openaec::project::metadata", ...["info", "building", "climate", "ventilation", "location", "isso53Building", "room", "isso53Room", "element", "construction", "report", "coolingEstimate", "tojuli", "rainwater", "roofSurface", "ramp"].map((term) => OWN + term)];
