// The PDF reports. The builders in src/lib make the content; Rust makes the PDF (src-tauri/src/reports), and the server does that
// for the browser version.
import i18next from "../i18n/instance";
import { buildLayerName } from "../lib/constructionCatalogue";
import { buildIsso53Report } from "../lib/isso53ReportBuilder";
import { analyseRc, DEFAULT_SHEET } from "../lib/rcAnalysis";
import type { RcDraft } from "../lib/rcDraft";
import { buildRcReportData } from "../lib/rcReportBuilder";
import { buildReportData } from "../lib/reportBuilder";
import { calculateUw, fromUwBreakdown, sourcesFromUwBreakdown, validateUwInput } from "../lib/uwCalculation";
import { buildUwReportData } from "../lib/uwReportBuilder";
import { deriveVentilationDemand } from "../lib/ventilationBalance";
import { buildVentilationReportData } from "../lib/ventilationReportBuilder";
import { host } from "../openaec-kit/host";
import type { ProjectResult } from "../types";
import type { UwBreakdown } from "../types/project";
import { DEFAULT_REPORT, type ReportOptions } from "../types/inputs";
import type { Isso53ProjectResult } from "../types/isso53Result";
import { outdated, type HeatlossDocument } from "./document";

const pdf = (data: Record<string, unknown>) => host.call<string>("report_pdf", data);

/** The PDF in the file. Its folder and whether it may replace one are up to the host. */
async function save(path: unknown, data: Record<string, unknown>): Promise<{ path: string }> {
  const text = atob(await pdf(data));
  return { path: await host.writeBytes(String(path), "pdf", Uint8Array.from(text, (c) => c.charCodeAt(0))) };
}

/** The report of the heat loss. `only` is for this time and does not change the project. */
async function heatLoss(doc: HeatlossDocument, only: Partial<ReportOptions>): Promise<Record<string, unknown>> {
  if (!doc.result) throw new Error("There is no result yet: calculate first (calculation.run).");
  const options = { ...DEFAULT_REPORT, ...doc.report, ...Object.fromEntries(Object.entries(only).filter(([, value]) => value != null)) } as ReportOptions;
  const data = doc.norm === "isso53"
    ? await buildIsso53Report(doc.project, doc.result as Isso53ProjectResult, doc.isso53Building, doc.isso53Rooms, options)
    : await buildReportData(doc.project, doc.result as ProjectResult, doc.model.projectConstructions, options);
  return { ...data, format: options.pageSize, orientation: options.orientation };
}

/** Whoever reads the answer has to know that the project was changed after calculating. */
const warning = (doc: HeatlossDocument) => (outdated(doc) ? { resultOutdated: true } : {});

export async function exportReport(doc: HeatlossDocument, path: unknown, only: Partial<ReportOptions>) {
  return { ...(await save(path, await heatLoss(doc, only))), ...warning(doc) };
}

export async function previewReport(doc: HeatlossDocument, only: Partial<ReportOptions>) {
  return { pdf: await pdf(await heatLoss(doc, only)), ...warning(doc) };
}

export async function ventilationReport({ project, ventilation }: HeatlossDocument, path: unknown) {
  return save(path, buildVentilationReportData({
    info: project.info, rooms: project.rooms, ventilationRooms: deriveVentilationDemand(project, ventilation.rooms),
    terminals: ventilation.terminals, system: ventilation.system, units: ventilation.units, unitAssignments: ventilation.unitAssignments,
  }));
}

export async function constructionReport(doc: HeatlossDocument, path: unknown, id: unknown, given: RcDraft | undefined) {
  const construction = id == null ? undefined : doc.model.projectConstructions.find((c) => c.id === id);
  if (id != null && !construction) throw new Error(`There is no construction ${String(id)}.`);
  const from = construction ?? given ?? doc.model.rcDraft;
  const layers = from?.layers.filter((l) => l.materialId) ?? [];
  if (!from || !layers.length) throw new Error("There are no layers to report about: give a construction or a sheet, or fill the sheet of the Rc calculator.");
  const sheet: RcDraft = construction ? { ...DEFAULT_SHEET, category: from.category, materialType: from.materialType, layers: from.layers } : { ...DEFAULT_SHEET, ...from };
  const { rcResult, deltaUf, climateUnavailable: _, ...rest } = analyseRc(sheet);
  return save(path, await buildRcReportData({ ...sheet, ...rest, name: buildLayerName(layers), rcResult: { ...rcResult, deltaUf } }));
}

export async function windowReport(path: unknown, window: UwBreakdown | null | undefined) {
  if (!window) throw new Error("There is no window to report about: give one, or an element with uw_breakdown.");
  const input = fromUwBreakdown(window);
  const wrong = validateUwInput(input);
  if (wrong.length) throw new Error(wrong.map(({ field, message }) => `${field}: ${message}`).join(" "));
  return save(path, await buildUwReportData({ name: i18next.t("uw.reportName"), input, result: calculateUw(input), sources: sourcesFromUwBreakdown(window) }));
}
