/** Het rapport van de warmteverliesberekening, voor elke knop die het maakt. */
import { useState } from "react";

import i18next from "../i18n/instance";
import { execute, finishDrag, NotNow } from "../lib/screenCommands";
import { useProjectStore } from "../store/projectStore";
import { useReportOptions, useReportStore } from "../store/reportStore";
import { useToastStore } from "../store/toastStore";

export function useReport(onPreviewReady?: () => void) {
  const options = useReportOptions();
  const setPdf = useReportStore((s) => s.setPdf);
  const addToast = useToastStore((s) => s.addToast);
  const [isGenerating, setIsGenerating] = useState(false);

  const make = async (work: () => Promise<void>) => {
    try {
      await finishDrag();
      // Let the session apply the last field before checking whether the result is current.
      await execute("document.inspect", { part: "project" });
    } catch (error) {
      addToast(String(error), "error");
      return;
    }
    if (!useProjectStore.getState().result) {
      addToast("Voer eerst een berekening uit voordat je een rapport genereert.", "info");
      return;
    }
    if (useProjectStore.getState().resultOutdated) {
      addToast("Bereken het project opnieuw voordat je een rapport genereert.", "info");
      return;
    }
    setIsGenerating(true);
    try {
      await work();
      addToast(i18next.t("reportGenerated"), "success");
    } catch (err) {
      if (!(err instanceof NotNow)) addToast(`${i18next.t("reportFailed")}: ${err instanceof Error ? err.message : String(err)}`, "error", 5000);
    } finally {
      setIsGenerating(false);
    }
  };

  /** In een bestand dat de gebruiker kiest. */
  const exportReport = () => make(async () => void (await execute("report.export", { ...options })));
  /** Op de Rapport-pagina. */
  const showReport = () => make(async () => {
    const { pdf } = (await execute("report.preview", { ...options })) as { pdf: string };
    setPdf(new Blob([Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0))], { type: "application/pdf" }));
    onPreviewReady?.();
  });
  return { isGenerating, exportReport, showReport };
}
