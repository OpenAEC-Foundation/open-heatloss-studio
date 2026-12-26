/** Het rapport op het scherm: de PDF die er het laatst van gemaakt is, en wat erin komt. */
import { create } from "zustand";

import { DEFAULT_REPORT, type ReportOptions } from "../types/inputs";
import { useProjectStore } from "./projectStore";

interface ReportStore {
  /** Blob URL van laatst-gegenereerde PDF, of null als nog niet gegenereerd. */
  pdfBlobUrl: string | null;
  /** Timestamp van laatste generatie (voor cache-busting iframe). */
  generatedAt: number | null;
  setPdf: (pdf: Blob) => void;
}

export const useReportStore = create<ReportStore>()((set, get) => ({
  pdfBlobUrl: null,
  generatedAt: null,
  setPdf: (pdf) => {
    const { pdfBlobUrl } = get();
    if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
    set({ pdfBlobUrl: URL.createObjectURL(pdf), generatedAt: Date.now() });
  },
}));

// A preview belongs to the project and report options it was generated from.
useProjectStore.subscribe((now, before) => {
  const { pdfBlobUrl } = useReportStore.getState();
  if (pdfBlobUrl && (now.project !== before.project || now.result !== before.result ||
      now.resultOutdated || now.report !== before.report || now.norm !== before.norm)) {
    URL.revokeObjectURL(pdfBlobUrl);
    useReportStore.setState({ pdfBlobUrl: null, generatedAt: null });
  }
});

/** Wat de gebruiker koos toen de app het nog zelf bewaarde. Het geldt voor een project waar niets anders in staat. */
const chosenBefore = ((): Partial<ReportOptions> => {
  try {
    const { pageSize, orientation, sections } = JSON.parse(localStorage.getItem("ohs-report-options") ?? "{}").state ?? {};
    const all = { pageSize, orientation, ...sections } as Partial<ReportOptions>;
    return Object.fromEntries(Object.entries(all).filter(([name, value]) => typeof value === typeof DEFAULT_REPORT[name as keyof ReportOptions]));
  } catch {
    return {};
  }
})();

export function useReportOptions(): ReportOptions {
  const report = useProjectStore((s) => s.report);
  return { ...DEFAULT_REPORT, ...chosenBefore, ...report };
}
