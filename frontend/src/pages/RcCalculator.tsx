import { saveLocalFile } from "../lib/localFile";
import { isTauri } from "../lib/backend";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { GlaserDiagram } from "../components/construction/GlaserDiagram";
import { MoistureYearTable } from "../components/construction/MoistureYearTable";
import { PageHeader } from "../components/layout/PageHeader";
import { MaterialPicker } from "../components/construction/MaterialPicker";
import { Button } from "../components/ui/Button";
import {
  buildLayerName,
  CATALOGUE_CATEGORY_LABELS,
  type CatalogueCategory,
} from "../lib/constructionCatalogue";
import {
  calculateGlaser,
  GLASER_DEFAULTS,
} from "../lib/glaserCalculation";
import { getMaterialById, type Material } from "../lib/materialsDatabase";
import { buildRcReportData } from "../lib/rcReportBuilder";
import {
  calculateRc,
  RC_MIN_BOUWBESLUIT,
  type LayerInput,
  type FastenerConfig,
} from "../lib/rcCalculation";
import {
  calculateFastenerCorrection,
  diameterToCrossSection,
  FASTENER_MATERIALS,
} from "../lib/fastenerCorrection";
import { generateReportDirect } from "../lib/reportClient";
import { calculateYearlyMoisture } from "../lib/yearlyMoistureCalculation";
import {
  CLIMATE_DEFAULT_SELECTION,
  CLIMATE_DEFAULT_STATION,
  CLIMATE_FORFAITAIR,
  decodeClimateValue,
  encodeClimateValue,
  getMonthlyClimate,
  listClimateOptions,
} from "../lib/climateData";
import { useCatalogueStore } from "../store/catalogueStore";
import { useModellerStore } from "../components/modeller/modellerStore";
import { useToastStore } from "../store/toastStore";
import type { MaterialType, VerticalPosition } from "../types";
import { getState, runCommand, subscribe } from "../openaec-kit/session";
import { stable } from "../module/document";

// ---------- Constanten ----------

/** Categorieën die Rc-berekening ondersteunen (kozijnen niet). */
const RC_CATEGORIES: CatalogueCategory[] = [
  "wanden",
  "vloeren_plafonds",
  "daken",
];

const CATEGORY_POSITION: Record<string, VerticalPosition> = {
  wanden: "wall",
  vloeren_plafonds: "floor",
  daken: "ceiling",
};

const MATERIAL_TYPE_LABELS: Record<MaterialType, string> = {
  masonry: "Steenachtig",
  non_masonry: "Niet-steenachtig",
};

// ---------- Component ----------

export function RcCalculator() {
  const { front } = useSyncExternalStore(subscribe, getState);
  const [params] = useSearchParams();
  // Het blad staat hier en in het document. Wat dit blad zelf stuurde komt terug en verandert niets; bij iets anders
  // (ongedaan maken, een assistent) begint het opnieuw met wat er in het document staat.
  const now = stable(useModellerStore((s) => s.rcDraft) ?? null);
  const sent = useRef<string[]>([]);
  const before = useRef(now);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (before.current === now) return;
    before.current = now;
    const at = sent.current.indexOf(now);
    if (at >= 0) sent.current.splice(0, at + 1);
    else {
      sent.current = [];
      setVersion((v) => v + 1);
    }
  }, [now]);
  return <RcEditor key={JSON.stringify([front, params.toString(), version])} sent={sent} />;
}

function RcEditor({ sent }: { sent: RefObject<string[]> }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const editId = searchParams.get("edit");
  const editProjectId = searchParams.get("editProject");

  // Een expliciete bewerkopdracht gaat voor het losse rekenblad van de tab.
  const [draft] = useState(() => editId || editProjectId
    ? undefined : useModellerStore.getState().rcDraft);

  // Metadata
  const [name, setName] = useState("");
  const [category, setCategory] = useState<CatalogueCategory>(draft?.category ?? "wanden");
  const [materialType, setMaterialType] = useState<MaterialType>(draft?.materialType ?? "masonry");

  // Lagen
  const [layers, setLayers] = useState<LayerInput[]>(draft?.layers ?? [
    { materialId: "", thickness: 0 },
  ]);

  // Bevestigingsmiddelen
  const [fastenerEnabled, setFastenerEnabled] = useState(draft?.fastenerEnabled ?? false);
  const [fastenerMaterialIndex, setFastenerMaterialIndex] = useState(draft?.fastenerMaterialIndex ?? 0);
  const [fastenerDiameter, setFastenerDiameter] = useState(draft?.fastenerDiameter ?? 4);
  const [fastenerCountPerM2, setFastenerCountPerM2] = useState(draft?.fastenerCountPerM2 ?? 4);
  const [fastenerPenetration, setFastenerPenetration] = useState(draft?.fastenerPenetration ?? 0);

  // Klimaatcondities (Glaser)
  const [thetaI, setThetaI] = useState<number>(draft?.thetaI ?? GLASER_DEFAULTS.thetaI);
  const [thetaE, setThetaE] = useState<number>(draft?.thetaE ?? GLASER_DEFAULTS.thetaE);
  const [rhI, setRhI] = useState<number>(draft?.rhI ?? GLASER_DEFAULTS.rhI);
  const [rhE, setRhE] = useState<number>(draft?.rhE ?? GLASER_DEFAULTS.rhE);

  // KNMI-klimaatkeuze voor de jaarlijkse vochtbalans, als één encoded
  // dropdown-value (zie climateData.encodeClimateValue). Default = forfaitair
  // (norm), wat exact het bestaande resultaat reproduceert. Voedt UITSLUITEND
  // de vochtbalans, NIET de steady-state Glaser (-10 norm-vast).
  const [climateValue, setClimateValue] = useState<string>(
    draft?.climateValue ?? encodeClimateValue(CLIMATE_DEFAULT_STATION, CLIMATE_DEFAULT_SELECTION),
  );

  // Bewaar het werkblad los van de bibliotheek en gekoppelde constructies.
  const editing = !!(editId || editProjectId);
  useEffect(() => {
    if (editing) return;
    const sheet = layers.some(l => l.materialId) ? {
      layers, category, materialType, thetaI, thetaE, rhI, rhE, climateValue,
      fastenerEnabled, fastenerMaterialIndex, fastenerDiameter, fastenerCountPerM2, fastenerPenetration,
    } : null;
    const text = stable(sheet);
    if (text === (sent.current.at(-1) ?? stable(useModellerStore.getState().rcDraft ?? null))) return;
    sent.current.push(text);
    runCommand("rcSheet.update", { sheet });
  }, [sent, editing, layers, category, materialType, thetaI, thetaE, rhI, rhE, climateValue,
    fastenerEnabled, fastenerMaterialIndex, fastenerDiameter, fastenerCountPerM2, fastenerPenetration]);

  // MaterialPicker state
  const [pickerIndex, setPickerIndex] = useState<number | null>(null);
  const [pickerRect, setPickerRect] = useState<DOMRect | null>(null);
  const materialBtnRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  // Stud MaterialPicker state (aparte picker voor stijlmateriaal)
  const [studPickerIndex, setStudPickerIndex] = useState<number | null>(null);
  const [studPickerRect, setStudPickerRect] = useState<DOMRect | null>(null);
  const studMaterialBtnRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  // Tracks of de edit-load al succesvol is uitgevoerd. Voorkomt dat latere
  // store-updates (bv. na async persist hydratie) de user's edits overschrijven.
  const hasInitializedEditRef = useRef<boolean>(false);
  const hasInitializedEditProjectRef = useRef<boolean>(false);

  // Opslaan feedback
  const [saved, setSaved] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const addEntry = useCatalogueStore((s) => s.addEntry);
  const updateEntry = useCatalogueStore((s) => s.updateEntry);
  const allEntries = useCatalogueStore((s) => s.entries);
  const projectConstructions = useModellerStore((s) => s.projectConstructions);
  const addToast = useToastStore((s) => s.addToast);

  // Load entry when editing.
  // Re-runt bij allEntries-updates totdat initialisatie lukt (Zustand persist
  // hydrateert asynchroon, dus custom/modified entries zijn mogelijk nog niet
  // beschikbaar op eerste render). Zodra succesvol geladen, markeer via ref
  // zodat verdere store-updates de user's lopende edits niet overschrijven.
  useEffect(() => {
    if (!editId || hasInitializedEditRef.current) return;
    const entry = allEntries.find((e) => e.id === editId);
    if (!entry) return;
    setName(entry.name);
    setCategory(entry.category);
    setMaterialType(entry.materialType);
    if (entry.layers?.length) {
      setLayers(
        entry.layers.map((l) => ({
          materialId: l.materialId,
          thickness: l.thickness,
          lambdaOverride: l.lambdaOverride,
          stud: l.stud,
        })),
      );
    }
    hasInitializedEditRef.current = true;
  }, [editId, allEntries]);

  // Load project construction when editing from project constructions page.
  // Re-runt bij projectConstructions-updates tot initialisatie lukt; daarna
  // ref-guard zodat verdere store-updates de user's edits niet overschrijven.
  useEffect(() => {
    if (!editProjectId || hasInitializedEditProjectRef.current) return;
    const pc = projectConstructions.find((p) => p.id === editProjectId);
    if (!pc) return;
    setName(pc.name);
    setCategory(pc.category);
    setMaterialType(pc.materialType);
    if (pc.layers.length) {
      setLayers(
        pc.layers.map((l) => ({
          materialId: l.materialId,
          thickness: l.thickness,
          lambdaOverride: l.lambdaOverride,
          stud: l.stud,
        })),
      );
    }
    hasInitializedEditProjectRef.current = true;
  }, [editProjectId, projectConstructions]);

  // Afgeleide waarden
  const position = CATEGORY_POSITION[category] ?? "wall";

  const rcResult = useMemo(
    () => calculateRc(layers, position),
    [layers, position],
  );

  // Bevestigingsmiddelen ΔU_f
  const fastenerConfig: FastenerConfig | undefined = useMemo(() => {
    if (!fastenerEnabled) return undefined;
    const mat = FASTENER_MATERIALS[fastenerMaterialIndex];
    if (!mat) return undefined;

    // Bepaal isolatiedikte voor penetratie default
    const insulationLayer = layers.find((l) => {
      const m = getMaterialById(l.materialId);
      return m?.category.startsWith("isolatie");
    });
    const insulationThickness = insulationLayer?.thickness ?? 0;
    const penetration = fastenerPenetration > 0 ? fastenerPenetration : insulationThickness;

    return {
      lambdaFastener: mat.lambdaFastener,
      crossSection: diameterToCrossSection(fastenerDiameter),
      countPerM2: fastenerCountPerM2,
      penetrationDepth: penetration,
    };
  }, [fastenerEnabled, fastenerMaterialIndex, fastenerDiameter, fastenerCountPerM2, fastenerPenetration, layers]);

  const deltaUf = useMemo(() => {
    if (!fastenerConfig) return 0;
    const insulationLayer = layers.find((l) => {
      const m = getMaterialById(l.materialId);
      return m?.category.startsWith("isolatie");
    });
    return calculateFastenerCorrection(fastenerConfig, insulationLayer?.thickness ?? 0);
  }, [fastenerConfig, layers]);

  const glaserResult = useMemo(
    () =>
      calculateGlaser({
        layers,
        position,
        thetaI,
        thetaE,
        rhI,
        rhE,
      }),
    [layers, position, thetaI, thetaE, rhI, rhE],
  );

  // KNMI-klimaat afgeleiden voor de single-dropdown + vochtbalans.
  const climateOptions = useMemo(() => listClimateOptions(), []);
  const climateGroups = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const o of climateOptions) {
      if (o.group && !seen.has(o.group)) {
        seen.add(o.group);
        out.push(o.group);
      }
    }
    return out;
  }, [climateOptions]);
  // Decode de single-value terug naar (station, selectie) voor de rekenlaag.
  const { stationId: climateStationId, selection: climateSelection } = useMemo(
    () => decodeClimateValue(climateValue),
    [climateValue],
  );
  const selectedClimate = useMemo(
    () => getMonthlyClimate(climateStationId, climateSelection),
    [climateStationId, climateSelection],
  );
  // `null` (geen data voor deze selectie) → val terug op de norm-tabel; melding.
  const climateUnavailable = selectedClimate === null;
  // Leesbaar rapport-label: "Forfaitair (norm)" of "<station> — <jaar>".
  const climateLabel = useMemo(() => {
    if (climateSelection === CLIMATE_FORFAITAIR) {
      return "Forfaitair (norm)";
    }
    return (
      climateOptions.find((o) => o.value === climateValue)?.label ??
      "Forfaitair (norm)"
    );
  }, [climateOptions, climateValue, climateSelection]);

  const moistureResult = useMemo(
    () =>
      calculateYearlyMoisture(
        layers,
        position,
        thetaI,
        rhI,
        selectedClimate ?? undefined,
      ),
    [layers, position, thetaI, rhI, selectedClimate],
  );

  const rcMin = RC_MIN_BOUWBESLUIT[position];
  const meetsRequirement = rcResult.rc >= rcMin;
  const hasInhomogeneous = layers.some((l) => l.stud);
  const uCorrected = rcResult.uValue + deltaUf;

  // ---------- Laag-handlers ----------

  const handleAddLayer = useCallback(() => {
    setLayers((prev) => [...prev, { materialId: "", thickness: 0 }]);
  }, []);

  const handleRemoveLayer = useCallback((index: number) => {
    setLayers((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleMoveUp = useCallback((index: number) => {
    if (index === 0) return;
    setLayers((prev) => {
      const next = [...prev];
      const temp = next[index]!;
      next[index] = next[index - 1]!;
      next[index - 1] = temp;
      return next;
    });
  }, []);

  const handleMoveDown = useCallback((index: number) => {
    setLayers((prev) => {
      if (index >= prev.length - 1) return prev;
      const next = [...prev];
      const temp = next[index]!;
      next[index] = next[index + 1]!;
      next[index + 1] = temp;
      return next;
    });
  }, []);

  const handleThicknessChange = useCallback(
    (index: number, value: string) => {
      const thickness = Number(value) || 0;
      setLayers((prev) =>
        prev.map((l, i) => (i === index ? { ...l, thickness } : l)),
      );
    },
    [],
  );

  // ---------- Stud handlers ----------

  const handleToggleStud = useCallback((index: number) => {
    setLayers((prev) =>
      prev.map((l, i) => {
        if (i !== index) return l;
        if (l.stud) {
          // Verwijder stud
          const { stud: _, ...rest } = l;
          return rest;
        }
        // Voeg default stud toe
        return {
          ...l,
          stud: { materialId: "hout-naaldhout", width: 38, spacing: 600 },
        };
      }),
    );
  }, []);

  const handleStudWidthChange = useCallback((index: number, value: string) => {
    const width = Number(value) || 0;
    setLayers((prev) =>
      prev.map((l, i) =>
        i === index && l.stud ? { ...l, stud: { ...l.stud, width } } : l,
      ),
    );
  }, []);

  const handleStudSpacingChange = useCallback((index: number, value: string) => {
    const spacing = Number(value) || 0;
    setLayers((prev) =>
      prev.map((l, i) =>
        i === index && l.stud ? { ...l, stud: { ...l.stud, spacing } } : l,
      ),
    );
  }, []);

  // ---------- MaterialPicker handlers ----------

  const handleOpenPicker = useCallback((index: number) => {
    const btn = materialBtnRefs.current.get(index);
    if (btn) {
      setPickerRect(btn.getBoundingClientRect());
    }
    setPickerIndex(index);
  }, []);

  const handleSelectMaterial = useCallback(
    (material: Material) => {
      if (pickerIndex === null) return;
      setLayers((prev) =>
        prev.map((l, i) =>
          i === pickerIndex ? { ...l, materialId: material.id } : l,
        ),
      );
      setPickerIndex(null);
      setPickerRect(null);
    },
    [pickerIndex],
  );

  const handleClosePicker = useCallback(() => {
    setPickerIndex(null);
    setPickerRect(null);
  }, []);

  // Stud material picker
  const handleOpenStudPicker = useCallback((index: number) => {
    const btn = studMaterialBtnRefs.current.get(index);
    if (btn) {
      setStudPickerRect(btn.getBoundingClientRect());
    }
    setStudPickerIndex(index);
  }, []);

  const handleSelectStudMaterial = useCallback(
    (material: Material) => {
      if (studPickerIndex === null) return;
      setLayers((prev) =>
        prev.map((l, i) =>
          i === studPickerIndex && l.stud
            ? { ...l, stud: { ...l.stud, materialId: material.id } }
            : l,
        ),
      );
      setStudPickerIndex(null);
      setStudPickerRect(null);
    },
    [studPickerIndex],
  );

  const handleCloseStudPicker = useCallback(() => {
    setStudPickerIndex(null);
    setStudPickerRect(null);
  }, []);

  // ---------- Opslaan ----------

  const handleSave = useCallback(() => {
    const validLayers = layers.filter((l) => l.materialId);
    if (validLayers.length === 0) return;

    const layerName = buildLayerName(validLayers);
    const mappedLayers = validLayers.map((l) => ({
      materialId: l.materialId,
      thickness: l.thickness,
      lambdaOverride: l.lambdaOverride,
      stud: l.stud,
    }));
    const entryData = {
      name: layerName,
      category,
      uValue: Math.round(rcResult.uValue * 1000) / 1000,
      materialType,
      verticalPosition: position,
      layers: mappedLayers,
    };

    if (editProjectId) {
      const roundedU = Math.round(rcResult.uValue * 1000) / 1000;
      // Met `elements` gaan de gekoppelde elementen van alle vertrekken mee, zodat de berekening klopt.
      runCommand("construction.update", {
        id: editProjectId,
        name: layerName,
        category,
        materialType,
        verticalPosition: position,
        layers: mappedLayers,
        uValue: roundedU,
        elements: true,
      });
      setName(layerName);
    } else if (editId) {
      updateEntry(editId, entryData);
      setName(layerName);
    } else {
      addEntry(entryData);
    }

    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      if (editProjectId) navigate("/constructies");
      else if (editId) navigate("/library");
    }, 1000);
  }, [
    category,
    materialType,
    position,
    layers,
    rcResult.uValue,
    addEntry,
    updateEntry,
    editId,
    editProjectId,
    navigate,
  ]);

  const handleSaveToProject = useCallback(() => {
    const validLayers = layers.filter((l) => l.materialId);
    if (validLayers.length === 0) return;

    const layerName = buildLayerName(validLayers);
    runCommand("construction.add", {
      name: layerName,
      category,
      materialType,
      verticalPosition: position,
      layers: validLayers.map((l) => ({
        materialId: l.materialId,
        thickness: l.thickness,
        lambdaOverride: l.lambdaOverride,
        stud: l.stud,
      })),
    });

    addToast("Opgeslagen als projectconstructie", "success");
  }, [category, materialType, position, layers, addToast]);

  const handleGenerateReport = useCallback(async () => {
    setIsGenerating(true);
    const validLayers = layers.filter((l) => l.materialId);
    const reportName = validLayers.length > 0 ? buildLayerName(validLayers) : "constructie";
    try {
      const filename = reportName.replace(/[<>:"/\\|?*]/g, "-").slice(0, 120) + ".pdf";
      const message = await saveLocalFile(filename, async () => {
        const reportData = await buildRcReportData({
          name: reportName,
          category,
          materialType,
          position,
          layers,
          rcResult: { ...rcResult, deltaUf },
          glaserResult,
          moistureResult,
          thetaI,
          thetaE,
          rhI,
          rhE,
          climateLabel,
        });
        if (isTauri()) return generateReportDirect(reportData);
        const { createRcPdf } = await import("../lib/rcPdf");
        return createRcPdf(reportData);
      });
      if (message) addToast(message, "success", 6000);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Onbekende fout";
      addToast(`Rapport mislukt: ${message}`, "error", 5000);
    } finally {
      setIsGenerating(false);
    }
  }, [category, materialType, position, layers, rcResult, deltaUf, glaserResult, moistureResult, thetaI, thetaE, rhI, rhE, climateLabel, addToast]);

  const canSave = layers.some((l) => l.materialId);

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={editId || editProjectId ? "Constructie bewerken" : "Rc-waarde"}
        subtitle={
          editId || editProjectId
            ? name
            : "Constructie-opbouw samenstellen en opslaan"
        }
        actions={
          editId ? (
            <button
              type="button"
              onClick={() => navigate("/library")}
              className="rounded-md border border-[var(--oaec-border)] px-3 py-1.5 text-sm text-on-surface-secondary hover:bg-surface-alt"
            >
              Terug naar bibliotheek
            </button>
          ) : editProjectId ? (
            <button
              type="button"
              onClick={() => navigate("/constructies")}
              className="rounded-md border border-[var(--oaec-border)] px-3 py-1.5 text-sm text-on-surface-secondary hover:bg-surface-alt"
            >
              Terug naar projectconstructies
            </button>
          ) : undefined
        }
      />

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto max-w-3xl space-y-6">
          {/* Metadata */}
          <div className="grid grid-cols-2 gap-4">
            {/* Categorie */}
            <div>
              <label className="mb-1 block text-xs font-medium text-on-surface-muted">
                Categorie
              </label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as CatalogueCategory)
                }
                className="w-full rounded border border-[var(--oaec-border)] px-2.5 py-1.5 text-sm focus:border-primary focus:outline-none"
              >
                {RC_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATALOGUE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            {/* Materiaaltype */}
            <div>
              <label className="mb-1 block text-xs font-medium text-on-surface-muted">
                Materiaaltype
              </label>
              <select
                value={materialType}
                onChange={(e) =>
                  setMaterialType(e.target.value as MaterialType)
                }
                className="w-full rounded border border-[var(--oaec-border)] px-2.5 py-1.5 text-sm focus:border-primary focus:outline-none"
              >
                {(Object.entries(MATERIAL_TYPE_LABELS) as [MaterialType, string][]).map(
                  ([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </div>
          </div>

          {/* Lagen tabel */}
          <div className="rounded-lg border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)]">
            <div className="border-b border-[var(--oaec-border)] px-4 py-2.5">
              <h3 className="text-sm font-semibold text-on-surface-secondary">
                Constructie-opbouw
              </h3>
            </div>

            <div className="px-4 py-3">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--oaec-border)] text-left text-xs font-semibold uppercase tracking-wider text-on-surface-muted">
                    <th className="w-8 pb-2" />
                    <th className="pb-2">Materiaal</th>
                    <th className="w-24 pb-2 text-right">Dikte [mm]</th>
                    <th className="w-24 pb-2 text-right">
                      R [m{"²"}K/W]
                    </th>
                    <th className="w-20 pb-2" />
                  </tr>
                </thead>
                <tbody>
                  {/* Rsi */}
                  <tr className="text-on-surface-muted">
                    <td />
                    <td className="py-1 text-xs italic">
                      Binnenoppervlakteweerstand (Rsi)
                    </td>
                    <td />
                    <td className="py-1 text-right tabular-nums">
                      {rcResult.rSi.toFixed(2)}
                    </td>
                    <td />
                  </tr>

                  {/* Lagen */}
                  {layers.map((layer, index) => {
                    const material = layer.materialId
                      ? getMaterialById(layer.materialId)
                      : undefined;
                    const layerResult = rcResult.layers[index];
                    const isInhomogeneous = !!layer.stud;
                    const studMaterial = layer.stud
                      ? getMaterialById(layer.stud.materialId)
                      : undefined;

                    return (
                      <tr
                        key={index}
                        className={`border-b border-[var(--oaec-border-subtle)] hover:bg-[var(--oaec-hover)]/50 ${
                          isInhomogeneous ? "bg-[var(--theme-accent-soft)]" : ""
                        }`}
                      >
                        {/* Volgorde knoppen */}
                        <td className="py-1">
                          <div className="flex flex-col gap-0.5">
                            <button
                              onClick={() => handleMoveUp(index)}
                              disabled={index === 0}
                              className="rounded p-0.5 text-on-surface-muted hover:text-on-surface-secondary disabled:opacity-30"
                              title="Omhoog"
                            >
                              <svg
                                className="h-3 w-3"
                                viewBox="0 0 20 20"
                                fill="currentColor"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M14.707 12.707a1 1 0 01-1.414 0L10 9.414l-3.293 3.293a1 1 0 01-1.414-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 010 1.414z"
                                  clipRule="evenodd"
                                />
                              </svg>
                            </button>
                            <button
                              onClick={() => handleMoveDown(index)}
                              disabled={index === layers.length - 1}
                              className="rounded p-0.5 text-on-surface-muted hover:text-on-surface-secondary disabled:opacity-30"
                              title="Omlaag"
                            >
                              <svg
                                className="h-3 w-3"
                                viewBox="0 0 20 20"
                                fill="currentColor"
                              >
                                <path
                                  fillRule="evenodd"
                                  d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                                  clipRule="evenodd"
                                />
                              </svg>
                            </button>
                          </div>
                        </td>

                        {/* Materiaal */}
                        <td className="py-1">
                          <div className="flex items-center gap-1.5">
                            <button
                              ref={(el) => {
                                if (el)
                                  materialBtnRefs.current.set(index, el);
                                else materialBtnRefs.current.delete(index);
                              }}
                              onClick={() => handleOpenPicker(index)}
                              className="flex-1 rounded border border-[var(--oaec-border)] px-2 py-1 text-left text-sm hover:border-[var(--oaec-border)] hover:bg-[var(--oaec-hover)]"
                            >
                              {material ? (
                                <span className="text-on-surface-secondary">
                                  {material.name}
                                  {isInhomogeneous && studMaterial && (
                                    <span className="ml-1 text-xs text-[var(--theme-accent)]">
                                      + {studMaterial.name} {layer.stud!.width}x{layer.thickness} h.o.h.{layer.stud!.spacing}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="text-on-surface-muted">
                                  Kies materiaal...
                                </span>
                              )}
                            </button>
                            {/* Stijl toggle */}
                            <button
                              onClick={() => handleToggleStud(index)}
                              className={`rounded p-1 text-xs ${
                                isInhomogeneous
                                  ? "bg-[var(--theme-hover-strong)] text-[var(--theme-accent)]"
                                  : "text-on-surface-muted hover:bg-[var(--oaec-hover)] hover:text-on-surface-secondary"
                              }`}
                              title={isInhomogeneous ? "Stijlen verwijderen" : "Stijlen toevoegen"}
                            >
                              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M4 6h16M4 12h16M4 18h16" />
                              </svg>
                            </button>
                          </div>
                          {/* Expandable stud editor */}
                          {isInhomogeneous && layer.stud && (
                            <div className="mt-1.5 flex items-center gap-2 rounded bg-[var(--theme-accent-soft)] px-2 py-1.5 text-xs">
                              <button
                                ref={(el) => {
                                  if (el) studMaterialBtnRefs.current.set(index, el);
                                  else studMaterialBtnRefs.current.delete(index);
                                }}
                                onClick={() => handleOpenStudPicker(index)}
                                className="rounded border border-[var(--theme-accent)] px-1.5 py-0.5 text-[var(--theme-accent)] hover:bg-[var(--theme-hover-strong)]"
                              >
                                {studMaterial?.name ?? "Kies stijlmateriaal"}
                              </button>
                              <label className="flex items-center gap-1 text-on-surface-muted">
                                B:
                                <input
                                  type="number"
                                  min="1"
                                  value={layer.stud.width || ""}
                                  onChange={(e) => handleStudWidthChange(index, e.target.value)}
                                  className="w-12 rounded border border-[var(--oaec-border)] bg-transparent px-1 py-0.5 text-right text-xs tabular-nums focus:border-primary focus:outline-none"
                                />
                                mm
                              </label>
                              <label className="flex items-center gap-1 text-on-surface-muted">
                                h.o.h.:
                                <input
                                  type="number"
                                  min="1"
                                  value={layer.stud.spacing || ""}
                                  onChange={(e) => handleStudSpacingChange(index, e.target.value)}
                                  className="w-14 rounded border border-[var(--oaec-border)] bg-transparent px-1 py-0.5 text-right text-xs tabular-nums focus:border-primary focus:outline-none"
                                />
                                mm
                              </label>
                              {layerResult?.studFraction !== undefined && (
                                <span className="ml-auto text-on-surface-muted">
                                  f<sub>stijl</sub> = {(layerResult.studFraction * 100).toFixed(1)}%
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Dikte */}
                        <td className="py-1 text-right">
                          {material?.sdFixed !== null &&
                          material?.sdFixed !== undefined ? (
                            <span
                              className="text-xs tabular-nums text-on-surface-muted"
                              title="Vaste sd-waarde (productspecificatie)"
                            >
                              {"sd=" + material.sdFixed + " m"}
                            </span>
                          ) : (
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={layer.thickness || ""}
                              onChange={(e) =>
                                handleThicknessChange(index, e.target.value)
                              }
                              className="w-20 rounded border border-[var(--oaec-border)] px-2 py-1 text-right text-sm focus:border-primary focus:outline-none"
                              placeholder="0"
                            />
                          )}
                        </td>

                        {/* R-waarde */}
                        <td className="py-1 text-right tabular-nums text-on-surface-secondary">
                          {layerResult?.excluded ? (
                          <span title="Vanaf de sterk geventileerde spouw buiten de berekening">—</span>
                        ) : layerResult ? layerResult.r.toFixed(3) : "\u2014"}
                          {layerResult?.rEffective !== undefined && (
                            <span className="block text-[10px] text-[var(--theme-accent)]" title="Effectieve R (incl. stijlcorrectie)">
                              eff.
                            </span>
                          )}
                        </td>

                        {/* Verwijderen */}
                        <td className="py-1 text-center">
                          <button
                            onClick={() => handleRemoveLayer(index)}
                            className="rounded p-0.5 text-on-surface-muted hover:bg-red-600/15 hover:text-red-400"
                            title="Verwijder laag"
                          >
                            <svg
                              className="h-3.5 w-3.5"
                              viewBox="0 0 20 20"
                              fill="currentColor"
                            >
                              <path
                                fillRule="evenodd"
                                d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                                clipRule="evenodd"
                              />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {/* Rse */}
                  <tr className="text-on-surface-muted">
                    <td />
                    <td className="py-1 text-xs italic">
                      Buitenoppervlakteweerstand (Rse)
                    </td>
                    <td />
                    <td className="py-1 text-right tabular-nums">
                      {rcResult.rSe.toFixed(2)}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>

              {/* Laag toevoegen */}
              <button
                onClick={handleAddLayer}
                className="mt-2 w-full rounded border border-dashed border-[var(--oaec-border)] px-3 py-1.5 text-sm text-on-surface-muted hover:border-[var(--oaec-border)] hover:bg-[var(--oaec-hover)] hover:text-on-surface-secondary"
              >
                + Laag toevoegen
              </button>
            </div>
          </div>

          {/* Bevestigingsmiddelen */}
          <div className="rounded-lg border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)]">
            <div className="flex items-center justify-between border-b border-[var(--oaec-border)] px-4 py-2.5">
              <h3 className="text-sm font-semibold text-on-surface-secondary">
                Bevestigingsmiddelen (ISO 6946 Annex F)
              </h3>
              <label className="flex items-center gap-2 text-xs text-on-surface-muted">
                <input
                  type="checkbox"
                  checked={fastenerEnabled}
                  onChange={(e) => setFastenerEnabled(e.target.checked)}
                  className="rounded border-[var(--oaec-border)]"
                />
                Correctie toepassen
              </label>
            </div>

            {fastenerEnabled && (
              <div className="px-4 py-3">
                <div className="grid grid-cols-4 gap-3">
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Materiaal</span>
                    <select
                      value={fastenerMaterialIndex}
                      onChange={(e) => setFastenerMaterialIndex(Number(e.target.value))}
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm focus:border-primary focus:outline-none"
                    >
                      {FASTENER_MATERIALS.map((m, i) => (
                        <option key={m.label} value={i}>
                          {m.label} ({"\u03BB"}={m.lambdaFastener})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Diameter [mm]</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      value={fastenerDiameter}
                      onChange={(e) => setFastenerDiameter(Number(e.target.value) || 0)}
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Aantal / m²</span>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={fastenerCountPerM2}
                      onChange={(e) => setFastenerCountPerM2(Number(e.target.value) || 0)}
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Doorsnijding [mm]</span>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={fastenerPenetration || ""}
                      onChange={(e) => setFastenerPenetration(Number(e.target.value) || 0)}
                      placeholder="= isolatiedikte"
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                    />
                  </label>
                </div>
                {deltaUf > 0 && (
                  <div className="mt-2 text-xs text-on-surface-muted">
                    {"\u0394"}U<sub>f</sub> = <strong className="text-on-surface">{deltaUf.toFixed(4)}</strong> W/(m²·K)
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dampspanning (Glaser) */}
          <div className="rounded-lg border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)]">
            <div className="flex items-center justify-between border-b border-[var(--oaec-border)] px-4 py-2.5">
              <h3 className="text-sm font-semibold text-on-surface-secondary">
                Dampspanning (Glaser-methode)
                {glaserResult.sectionLabel && (
                  <span className="ml-2 text-xs font-normal text-[var(--theme-accent)]">
                    — {glaserResult.sectionLabel}
                  </span>
                )}
              </h3>
              {glaserResult.hasCondensation ? (
                <span className="flex items-center gap-1.5 rounded-full bg-red-600/20 px-2.5 py-0.5 text-xs font-medium text-red-400">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-600/150" />
                  Condensatierisico
                </span>
              ) : (
                glaserResult.totalThickness > 0 && (
                  <span className="flex items-center gap-1.5 rounded-full bg-green-600/15 px-2.5 py-0.5 text-xs font-medium text-green-400">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-green-600/100" />
                    Geen condensatie
                  </span>
                )
              )}
            </div>

            <div className="px-4 py-3">
              {/* Klimaatcondities */}
              <div className="mb-4 grid grid-cols-4 gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                  <span>
                    Temp. binnen [°C]
                  </span>
                  <input
                    type="number"
                    step="1"
                    value={thetaI}
                    onChange={(e) => setThetaI(Number(e.target.value) || 0)}
                    className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                  <span>
                    RV binnen [%]
                  </span>
                  <input
                    type="number"
                    step="5"
                    min="0"
                    max="100"
                    value={rhI}
                    onChange={(e) => setRhI(Number(e.target.value) || 0)}
                    className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                  <span>
                    Temp. buiten [°C]
                  </span>
                  <input
                    type="number"
                    step="1"
                    value={thetaE}
                    onChange={(e) => setThetaE(Number(e.target.value) || 0)}
                    className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                  <span>
                    RV buiten [%]
                  </span>
                  <input
                    type="number"
                    step="5"
                    min="0"
                    max="100"
                    value={rhE}
                    onChange={(e) => setRhE(Number(e.target.value) || 0)}
                    className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm tabular-nums focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              {/* Diagram */}
              <GlaserDiagram
                result={glaserResult}
                thetaI={thetaI}
                thetaE={thetaE}
              />
            </div>
          </div>

          {/* Jaarlijkse vochtbalans */}
          {moistureResult && (
            <div className="rounded-lg border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)]">
              <div className="flex items-center justify-between border-b border-[var(--oaec-border)] px-4 py-2.5">
                <h3 className="text-sm font-semibold text-on-surface-secondary">
                  Jaarlijkse vochtbalans (NEN-EN-ISO 13788)
                </h3>
                {moistureResult.hasRisk ? (
                  <span className="flex items-center gap-1.5 rounded-full bg-red-600/20 px-2.5 py-0.5 text-xs font-medium text-red-400">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-600/150" />
                    Schimmelrisico
                  </span>
                ) : moistureResult.maxMa > 0.1 ? (
                  <span className="flex items-center gap-1.5 rounded-full oa-badge-warning px-2.5 py-0.5 text-xs font-medium">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--theme-warning)]" />
                    Tijdelijk vocht
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 rounded-full bg-green-600/15 px-2.5 py-0.5 text-xs font-medium text-green-400">
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-green-600/100" />
                    Geen vocht
                  </span>
                )}
              </div>
              <div className="px-4 py-3">
                {/* Klimaatkeuze — één dropdown (voedt uitsluitend de vochtbalans) */}
                <div className="mb-4">
                  <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-muted">
                    <span>Klimaat (jaarbalans)</span>
                    <select
                      value={climateValue}
                      onChange={(e) => setClimateValue(e.target.value)}
                      className="rounded border border-[var(--oaec-border)] px-2 py-1 text-sm focus:border-primary focus:outline-none"
                    >
                      <option value={CLIMATE_FORFAITAIR}>
                        Forfaitair (norm)
                      </option>
                      {climateGroups.map((group) => (
                        <optgroup key={group} label={group}>
                          {climateOptions
                            .filter((o) => o.group === group)
                            .map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                </div>
                {climateUnavailable && (
                  <div className="mb-3 rounded oa-warning-box px-3 py-2 text-xs">
                    Voor deze selectie is nog geen klimaatdata beschikbaar;
                    forfaitaire norm-reeks gebruikt.
                  </div>
                )}
                <MoistureYearTable result={moistureResult} />
              </div>
            </div>
          )}

          {/* Resultaten */}
          <div className="rounded-lg border border-[var(--oaec-border)] bg-[var(--oaec-bg-lighter)] px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-6 text-sm">
                  <span className="text-on-surface-muted">
                    Rc ={" "}
                    <strong className="text-on-surface">
                      {rcResult.rc.toFixed(2)}
                    </strong>{" "}
                    m{"²"}K/W
                  </span>
                  <span className="text-on-surface-muted">
                    R<sub>totaal</sub> ={" "}
                    <strong className="text-on-surface">
                      {rcResult.rTotal.toFixed(2)}
                    </strong>{" "}
                    m{"²"}K/W
                  </span>
                  <span className="text-on-surface-muted">
                    U ={" "}
                    <strong className="text-on-surface">
                      {rcResult.uValue.toFixed(3)}
                    </strong>{" "}
                    W/m{"²"}K
                  </span>
                  {deltaUf > 0 && (
                    <span className="text-on-surface-muted">
                      U<sub>corr</sub> ={" "}
                      <strong className="text-on-surface">
                        {uCorrected.toFixed(3)}
                      </strong>{" "}
                      W/m{"²"}K
                    </span>
                  )}
                </div>

                {/* Inhomogene lagen detail */}
                {hasInhomogeneous && rcResult.rUpper !== undefined && rcResult.rLower !== undefined && (
                  <div className="flex items-center gap-4 text-xs text-on-surface-muted">
                    <span>
                      R{"'"} = <strong>{rcResult.rUpper.toFixed(3)}</strong> m{"²"}K/W
                    </span>
                    <span>
                      R{"\u2033"} = <strong>{rcResult.rLower.toFixed(3)}</strong> m{"²"}K/W
                    </span>
                    <span>
                      R{"'"}/R{"\u2033"} ={" "}
                      <strong className={rcResult.ratio !== undefined && rcResult.ratio < 1.5 ? "text-green-400" : "text-red-400"}>
                        {rcResult.ratio?.toFixed(3)}
                      </strong>
                      {rcResult.ratio !== undefined && (
                        <span className="ml-1">
                          {rcResult.ratio < 1.5 ? "\u2714" : "\u2718 > 1.5"}
                        </span>
                      )}
                    </span>
                    {deltaUf > 0 && (
                      <span>
                        {"\u0394"}U<sub>f</sub> = <strong>{deltaUf.toFixed(4)}</strong>
                      </span>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <span
                    className={`inline-block h-2 w-2 rounded-full ${
                      meetsRequirement ? "bg-green-600/100" : "bg-red-600/150"
                    }`}
                  />
                  <span className="text-xs text-on-surface-muted">
                    Bouwbesluit 2024: Rc {"≥"} {rcMin} m{"²"}K/W
                    {meetsRequirement ? " \u2714" : " \u2718"}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {saved && (
                  <span className="text-xs text-green-400">
                    Opgeslagen!
                  </span>
                )}
                <Button
                  variant="secondary"
                  onClick={handleGenerateReport}
                  disabled={isGenerating || !layers.some((l) => l.materialId)}
                  size="md"
                >
                  {isGenerating ? "Genereren..." : "Genereer rapport"}
                </Button>
                {!editId && !editProjectId && (
                  <Button
                    variant="secondary"
                    onClick={handleSaveToProject}
                    disabled={!canSave}
                    size="md"
                  >
                    Opslaan in project
                  </Button>
                )}
                <Button
                  onClick={handleSave}
                  disabled={!canSave}
                  size="md"
                >
                  {editId || editProjectId ? "Opslaan" : "Opslaan in bibliotheek"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MaterialPicker portal */}
      {pickerIndex !== null && (
        <MaterialPicker
          anchorRect={pickerRect}
          onSelect={handleSelectMaterial}
          onClose={handleClosePicker}
        />
      )}

      {/* Stud MaterialPicker portal */}
      {studPickerIndex !== null && (
        <MaterialPicker
          anchorRect={studPickerRect}
          onSelect={handleSelectStudMaterial}
          onClose={handleCloseStudPicker}
        />
      )}
    </div>
  );
}
