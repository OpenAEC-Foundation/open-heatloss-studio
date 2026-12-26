import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import { PageHeader } from "../components/layout/PageHeader";
import { useNormSwitch } from "../components/layout/NormSwitchContext";
import { VentilationPanel } from "../components/projectSetup/VentilationPanel";
import { Isso53BuildingFields } from "../components/projectSetup/Isso53BuildingFields";
import { useProjectStore } from "../store/projectStore";
import { formatArea, formatDecimals } from "../lib/formatNumber";
import { useRunCalculation } from "../hooks/useRunCalculation";
import { useToastStore } from "../store/toastStore";
import {
  AGGREGATION_METHOD_LABELS,
  BUILDING_MASS_C_EFF,
  BUILDING_MASS_LABELS,
  BUILDING_TYPE_LABELS,
  cEffToBuildingMass,
  DEFAULT_AGGREGATION_METHOD,
  DEFAULT_HEATING_CONTROL_TYPE,
  DEFAULT_INFILTRATION_METHOD,
  DEFAULT_THETA_WATER,
  FROST_PROTECTION_LABELS,
  FROST_PROTECTION_SUPPLY_TEMP,
  getHeatingSystemLabels,
  HEATING_CONTROL_TYPE_LABELS,
  INFILTRATION_METHOD_LABELS,
  isFloorHeating,
  SECURITY_CLASS_LABELS,
} from "../lib/constants";
import type {
  AggregationMethod,
  Building,
  DesignConditions,
  FrostProtectionType,
  HeatingControlType,
  HeatingSystem,
  InfiltrationMethod,
  VentilationConfig,
} from "../types";
import { runCommand } from "../lib/screenCommands";

const BULK_APPLY_CONFIRM_THRESHOLD = 5;
const DEFAULT_HEATING_SYSTEM_ISSO51: HeatingSystem = "radiator_ht";
const DEFAULT_HEATING_SYSTEM_ISSO53: HeatingSystem = "radiatorenConvHtEnLuchtverwarming";

function toOptions(labels: Record<string, string>) {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}

const updateBuilding = (partial: Partial<Building>) => runCommand("building.update", { ...partial });
const updateClimate = (partial: Partial<DesignConditions>) => runCommand("climate.update", { ...partial });
const updateVentilation = (partial: Partial<VentilationConfig>) => runCommand("ventilation.update", { ...partial });
const setFrameUValueOverride = (frame_u_value: number | null) => runCommand("building.update", { frame_u_value });
const applyHeatingSystemToAllRooms = (system: HeatingSystem) => runCommand("room.setHeatingSystem", { system });
const setAggregationMethod = (aggregation_method: AggregationMethod) => updateBuilding({ aggregation_method });

export function WarmteverliesInstellingen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    project,
    norm,
    isCalculating,
  } = useProjectStore();
  const { openNormSwitch } = useNormSwitch();
  const addToast = useToastStore((s) => s.addToast);
  const runCalculation = useRunCalculation();

  const { building, climate, ventilation } = project;

  // Norm-aware afgeleide constanten — bepalen welke verwarmingssysteem-
  // set en welke labels we tonen, en welke tabel-tooltip de norm-referentie
  // krijgt. Default verwarmingssysteem volgt de norm-specifieke fallback.
  const isIsso53 = norm === "isso53";
  const heatingLabels = getHeatingSystemLabels(isIsso53 ? "isso53" : "isso51");
  const defaultHeatingSystem = isIsso53
    ? DEFAULT_HEATING_SYSTEM_ISSO53
    : DEFAULT_HEATING_SYSTEM_ISSO51;
  const heatingTableRef = isIsso53 ? "ISSO 53 Tabel 2.3" : "ISSO 51 Tabel 2.12";
  const neighbourResidentialLabel = isIsso53
    ? "Buurgebouw θ_b (verwarmd)"
    : "Buurwoning θ_b (wonen)";
  const neighbourNonResidentialLabel = isIsso53
    ? "Buurgebouw θ_b (onverwarmd)"
    : "Buurwoning θ_b (overig)";

  const handleCalculate = useCallback(async () => {
    const ok = await runCalculation();
    if (ok) {
      navigate("/results");
    }
  }, [runCalculation, navigate]);

  const numVal = (v: string) => (v === "" ? 0 : Number(v));

  // Bij een volledig-vloerverwarmingsproject vervalt de opwarmtoeslag Φ_hu
  // (ISSO 51:2023 §4.3, traag systeem) — de nachtreductie werkt uitsluitend
  // via die toeslag en heeft dan geen effect op de berekening. Toon een
  // toelichting bij de checkbox zodat dit geen "kapotte" indruk wekt.
  const allRoomsFloorHeating =
    project.rooms.length > 0 &&
    project.rooms.every((r) => isFloorHeating(r.heating_system));

  const title = t("warmteverliesInstellingen.title", "Warmteverlies-instellingen");

  return (
    <div>
      <PageHeader
        title={title}
        actions={
          <Button
            onClick={handleCalculate}
            disabled={isCalculating || project.rooms.length === 0}
          >
            {isCalculating ? "Berekenen..." : "Berekenen"}
          </Button>
        }
      />

      <div className="space-y-6 p-6">
        {/* Actieve rekennorm — wissel-trigger (ISSO 51 ↔ 53).
            Voorheen verstopt in Backstage onder Voorkeuren; verhuisd naar
            de instellingen-pagina omdat reken-instellingen hier thuis-
            horen. Zie sessie 2026-05-26. */}
        <Card>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs uppercase tracking-wider text-on-surface-muted">
                Actieve rekennorm
              </div>
              <div className="mt-0.5 text-lg font-semibold text-on-surface">
                {norm === "isso53"
                  ? "ISSO 53 — Utiliteit"
                  : "ISSO 51 — Woningen"}
              </div>
              <p className="mt-1 text-[11px] leading-tight text-on-surface-muted">
                Wisselen converteert je projectdata en maakt een backup.
                Eén project kan slechts één rekennorm hanteren.
              </p>
            </div>
            <Button variant="secondary" onClick={openNormSwitch}>
              Norm wisselen…
            </Button>
          </div>
        </Card>

        {isIsso53 && <Isso53BuildingFields />}

        {/* Building */}
        <Card title="Gebouw">
          <div className="grid grid-cols-3 gap-4">
            {!isIsso53 && (
              <Select
                id="building_type"
                label="Gebouwtype"
                value={building.building_type}
                options={toOptions(BUILDING_TYPE_LABELS)}
                onChange={(e) =>
                  updateBuilding({ building_type: e.target.value as Building["building_type"] })
                }
              />
            )}
            <Input
              id="total_floor_area"
              min={0}
              label="Gebruiksoppervlak Ag"
              type="number"
              unit="m²"
              value={building.total_floor_area}
              onChange={(e) => updateBuilding({ total_floor_area: numVal(e.target.value) })}
            />
            {/* qv10 voor ISSO 53 verborgen: de luchtdichtheidsklasse in de
                ISSO 53-instellingen hierboven (Isso53BuildingFields) is daar
                leidend. */}
            {!isIsso53 && (
              <>
                <Input
                  id="qv10"
                  min={0}
                  label="Luchtdichtheid qv10 (totaal)"
                  type="number"
                  unit="dm³/s"
                  value={building.qv10}
                  onChange={(e) => updateBuilding({ qv10: numVal(e.target.value) })}
                />
                <Input
                  id="qv10_spec"
                  min={0}
                  label="qv10;spec (BENG)"
                  type="number"
                  step={0.01}
                  unit="dm³/(s·m²)"
                  value={
                    building.total_floor_area > 0
                      ? Number((building.qv10 / building.total_floor_area).toFixed(3))
                      : ""
                  }
                  onChange={(e) => {
                    const spec = numVal(e.target.value);
                    if (building.total_floor_area > 0) {
                      updateBuilding({ qv10: spec * building.total_floor_area });
                    }
                  }}
                />
              </>
            )}
            {!isIsso53 && (
              <>
                <Select
                  id="security_class"
                  label="Zekerheidsklasse"
                  value={building.security_class}
                  options={toOptions(SECURITY_CLASS_LABELS)}
                  onChange={(e) =>
                    updateBuilding({ security_class: e.target.value as Building["security_class"] })
                  }
                />
                <Input
                  id="num_floors"
                  integer
                  min={0}
                  label="Aantal verdiepingen"
                  type="number"
                  value={building.num_floors ?? 1}
                  onChange={(e) => updateBuilding({ num_floors: Math.max(1, numVal(e.target.value)) })}
                />
                <Input
                  id="warmup_time"
                  min={0}
                  label="Opwarmtijd"
                  type="number"
                  unit="uur"
                  value={building.warmup_time ?? 2}
                  onChange={(e) => updateBuilding({ warmup_time: numVal(e.target.value) })}
                />
              </>
            )}
            <div>
              <Select
                id="default_heating_system"
                label="Standaard verwarmingssysteem"
                value={building.default_heating_system ?? defaultHeatingSystem}
                options={toOptions(heatingLabels)}
                onChange={(e) =>
                  updateBuilding({
                    default_heating_system: e.target.value as HeatingSystem,
                  })
                }
              />
              <p className="mt-1 text-[10px] leading-tight text-on-surface-muted">
                Wordt gebruikt bij nieuwe vertrekken. Gebruik de knop hieronder
                om dit systeem op alle bestaande vertrekken toe te passen.
                Bepaalt Δθ₁/Δθ₂/Δθᵥ correcties ({heatingTableRef}).
              </p>
              <p className="mt-1 text-[10px] leading-tight text-on-surface-muted">
                De opwarmtoeslag Φ_hu vervalt automatisch zodra álle vertrekken
                een vloerverwarming-variant hebben. Stel het verwarmingssysteem
                per vertrek in (Verwarming-kolom), of gebruik “Toepassen op alle
                vertrekken”.
              </p>
              <Button
                variant="ghost"
                size="sm"
                className="mt-2"
                onClick={() => {
                  const system =
                    building.default_heating_system ?? defaultHeatingSystem;
                  const count = project.rooms.length;
                  if (count === 0) {
                    addToast("Geen vertrekken om aan te passen", "info", 2000);
                    return;
                  }
                  if (count > BULK_APPLY_CONFIRM_THRESHOLD) {
                    const label = heatingLabels[system] ?? system;
                    if (
                      !window.confirm(
                        `Weet je zeker dat je "${label}" wilt toepassen op alle ${count} vertrekken? Dit overschrijft eventuele per-vertrek afwijkingen.`,
                      )
                    ) {
                      return;
                    }
                  }
                  applyHeatingSystemToAllRooms(system);
                  addToast(
                    `Verwarmingssysteem toegepast op ${count} vertrekken`,
                    "success",
                    2500,
                  );
                }}
              >
                Toepassen op alle vertrekken
              </Button>
            </div>
          </div>
          {!isIsso53 && (
            <div className="mt-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={building.has_night_setback ?? false}
                  onChange={(e) => updateBuilding({ has_night_setback: e.target.checked })}
                  className="rounded border-[var(--oaec-border)] accent-primary"
                />
                Nachtreductie
              </label>
              {allRoomsFloorHeating && (
                <p className="mt-1 max-w-md text-[10px] leading-tight text-on-surface-muted">
                  Alle vertrekken hebben vloerverwarming → de opwarmtoeslag
                  Φ_hu vervalt (ISSO 51 §4.3, traag systeem); nachtreductie
                  heeft daarom geen effect op de berekening.
                </p>
              )}
            </div>
          )}
          {!isIsso53 && (
          <div className="mt-4 grid grid-cols-3 gap-4">
            <div>
              <Input
                id="frame_u_override"
                allowEmpty
                label="U-waarde kozijnen (override)"
                type="number"
                unit="W/(m²·K)"
                step={0.1}
                min={0}
                max={10}
                value={project.frameUValueOverride ?? ""}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === "") {
                    setFrameUValueOverride(null);
                  } else {
                    setFrameUValueOverride(Number(raw));
                  }
                }}
              />
              <p className="mt-1 text-[10px] leading-tight text-on-surface-muted">
                Leeg laten voor individuele waarden per element. Vervangt
                in de berekening alle U-waarden van kozijnen en vullingen
                (categorie kozijnen_vullingen) in één keer.
              </p>
            </div>
            <div className="col-span-2">
              <Select
                id="aggregation_method"
                label="Aggregatiemethode"
                value={
                  building.aggregation_method ?? DEFAULT_AGGREGATION_METHOD
                }
                options={toOptions(AGGREGATION_METHOD_LABELS)}
                onChange={(e) =>
                  setAggregationMethod(e.target.value as AggregationMethod)
                }
              />
              <p className="mt-1 text-[10px] leading-tight text-on-surface-muted">
                Bepaalt hoe Φ_T,iae op gebouwniveau wordt geaggregeerd.
                Vabi-conform sluit transmissie via onverwarmde ruimtes uit
                van het basis-verlies op gebouwniveau (markt-conventie).
                Norm-strict volgt §3.5.1 letterlijk en geeft ~17% hoger
                aansluitvermogen.
              </p>
            </div>
            <div>
              <Select
                id="heating_control_type"
                label="Regeltype installatie"
                value={
                  building.heating_control_type ?? DEFAULT_HEATING_CONTROL_TYPE
                }
                options={toOptions(HEATING_CONTROL_TYPE_LABELS)}
                onChange={(e) =>
                  updateBuilding({
                    heating_control_type: e.target.value as HeatingControlType,
                  })
                }
              />
              <p className="mt-1 text-[10px] leading-tight text-on-surface-muted">
                ISSO 51:2023 §4.3 — stuurt de opwarmtoeslag Φ_hu. Per zone →
                P×A_g, zelflerend → 0.
              </p>
            </div>
            <div className="col-span-2">
              <Select
                id="infiltration_method"
                label="Infiltratiemethode"
                value={
                  building.infiltration_method ?? DEFAULT_INFILTRATION_METHOD
                }
                options={toOptions(INFILTRATION_METHOD_LABELS)}
                onChange={(e) =>
                  updateBuilding({
                    infiltration_method: e.target.value as InfiltrationMethod,
                  })
                }
              />
              <p className="mt-1 text-[10px] leading-tight text-on-surface-muted">
                Bepaalt de infiltratie-rekenketen (Φ_i). Vabi-conform/Gemeten
                qv10 voor Vabi-matching; per-gevel is de legacy 2017-default.
              </p>
            </div>
            <div>
              <Select
                id="building_mass"
                label="Gebouwzwaarte (keuzehulp)"
                value={cEffToBuildingMass(building.c_eff)}
                options={toOptions(BUILDING_MASS_LABELS)}
                onChange={(e) => {
                  const key = e.target.value;
                  // "custom" laat c_eff ongemoeid — puur een display-state.
                  if (key === "custom") return;
                  updateBuilding({
                    c_eff: BUILDING_MASS_C_EFF[key as "light" | "medium" | "heavy"],
                  });
                }}
              />
              <p className="mt-1 text-[10px] leading-tight text-on-surface-muted">
                Vult forfaitaire waarden in (Licht 15 / Gemiddeld 50 / Zwaar 75
                Wh/(m³·K), ISSO 53 Tabel 2.4). ISSO 51:2023 Tabel 2.10 splitst
                intern op de grens 70: Licht én Gemiddeld vallen in "ZL+L+M",
                alleen Zwaar in "Z".
              </p>
            </div>
            <div>
              <Input
                id="c_eff"
                allowEmpty
                label="Effectieve warmtecapaciteit c_eff"
                type="number"
                unit="Wh/(m³·K)"
                value={building.c_eff ?? ""}
                onChange={(e) => {
                  const raw = e.target.value;
                  updateBuilding({
                    c_eff: raw === "" ? null : numVal(raw),
                  });
                }}
              />
              <p className="mt-1 text-[10px] leading-tight text-on-surface-muted">
                Handmatige invoer blijft mogelijk (de keuzehulp toont dan
                "Aangepast"). Leeg laten voor de conservatieve aanname "zwaar".
              </p>
            </div>
            <div className="col-span-3 flex flex-wrap items-center gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={building.built_after_2015 ?? true}
                  onChange={(e) =>
                    updateBuilding({ built_after_2015: e.target.checked })
                  }
                  className="rounded border-[var(--oaec-border)] accent-primary"
                />
                Nieuwbouw (na 2015)
              </label>
            </div>
          </div>
          )}
        </Card>

        {/* V2 Ventilation (TO-juli / NTA 8800) — sidecar + V1 spiegel */}
        <VentilationPanel />

        {/* Climate */}
        <Card title="Klimaat (ontwerpcondities)">
          <div className="grid grid-cols-4 gap-4">
            <Input
              id="theta_e"
              label="Buitentemperatuur θ_e"
              type="number"
              unit="°C"
              value={climate.theta_e ?? -10}
              onChange={(e) => updateClimate({ theta_e: numVal(e.target.value) })}
            />
            <Input
              id="theta_b_res"
              label={neighbourResidentialLabel}
              type="number"
              unit="°C"
              value={climate.theta_b_residential ?? 17}
              onChange={(e) => updateClimate({ theta_b_residential: numVal(e.target.value) })}
            />
            <Input
              id="theta_b_nonres"
              label={neighbourNonResidentialLabel}
              type="number"
              unit="°C"
              value={climate.theta_b_non_residential ?? 14}
              onChange={(e) => updateClimate({ theta_b_non_residential: numVal(e.target.value) })}
            />
            <Input
              id="wind_factor"
              label="Windfactor"
              type="number"
              value={climate.wind_factor ?? 1.0}
              onChange={(e) => updateClimate({ wind_factor: numVal(e.target.value) })}
            />
            <Input
              id="theta_water"
              label="Watertemperatuur θ_w"
              type="number"
              unit="°C"
              value={climate.theta_water ?? DEFAULT_THETA_WATER}
              onChange={(e) => updateClimate({ theta_water: numVal(e.target.value) })}
            />
          </div>
          <p className="mt-2 text-xs text-on-surface-muted">
            Watertemperatuur is een engineering-aanname voor grensvlakken aan water
            (bv. woonboten). Geen norm-waarde; default {DEFAULT_THETA_WATER} °C is
            conservatief voor Nederlandse binnenwateren in winterconditie. Komt
            automatisch terug in het PDF-rapport als er water-grensvlakken in het
            project zitten.
          </p>
        </Card>

        {/* WTW vorstbeveiliging — alleen tonen als heat recovery actief */}
        {ventilation.has_heat_recovery && (
          <Card title="WTW vorstbeveiliging">
            <div className="grid grid-cols-3 gap-4">
              <Select
                id="frost_protection"
                label="Vorstbeveiliging"
                value={ventilation.frost_protection ?? "unknown"}
                options={toOptions(FROST_PROTECTION_LABELS)}
                onChange={(e) =>
                  updateVentilation({
                    frost_protection: e.target.value as FrostProtectionType,
                  })
                }
              />
              <div>
                <Input
                  id="supply_temperature"
                  allowEmpty
                  label="Toevoertemperatuur θ_t"
                  type="number"
                  unit="°C"
                  value={
                    ventilation.supply_temperature ??
                    FROST_PROTECTION_SUPPLY_TEMP[ventilation.frost_protection ?? "unknown"] ??
                    10
                  }
                  onChange={(e) =>
                    updateVentilation({
                      supply_temperature: e.target.value === "" ? null : numVal(e.target.value),
                    })
                  }
                />
                <p className="mt-1 text-[10px] leading-tight text-on-surface-muted">
                  ISSO 51 Tabel 2.14 (erratum). Wordt automatisch bepaald op basis
                  van vorstbeveiliging. Handmatig aanpassen overschrijft de tabelwaarde.
                </p>
              </div>
              <div className="flex items-center">
                <div className="rounded-md bg-[var(--oaec-accent-soft)] px-3 py-2 text-sm">
                  <span className="text-on-surface-muted">ΔT ventilatie: </span>
                  <span className="font-semibold tabular-nums">
                    {formatDecimals(20 - (ventilation.supply_temperature ?? FROST_PROTECTION_SUPPLY_TEMP[ventilation.frost_protection ?? "unknown"] ?? 10))}
                  </span>
                  <span className="text-on-surface-muted"> K</span>
                  <span className="ml-2 text-xs text-on-surface-muted">(bij θ_i = 20°C)</span>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* Rooms hint */}
        {project.rooms.length === 0 && (
          <Card>
            <div className="flex flex-col items-center gap-2 py-2">
              <p className="text-sm text-on-surface-muted">
                Voeg vertrekken toe om de berekening te kunnen starten.
              </p>
              <Button variant="secondary" size="sm" onClick={() => navigate("/rooms")}>
                Vertrekken invoeren
              </Button>
            </div>
          </Card>
        )}

        {/* Room count summary */}
        {project.rooms.length > 0 && (
          <Card title={`Vertrekken (${project.rooms.length})`}>
            <ul className="space-y-1">
              {project.rooms.map((room) => (
                <li
                  key={room.id}
                  className="flex items-center justify-between rounded px-2 py-1 text-sm hover:bg-[var(--oaec-hover)]"
                >
                  <span className="font-medium">{room.name}</span>
                  <span className="font-mono text-xs text-on-surface-muted">
                    {formatArea(room.floor_area)} m²
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
