/**
 * "IFC-reconstructie (bèta)" — fase 2b.
 *
 * Draait de fase-2a reconstructie-pipeline (`lib/ifcReconstruction/pipeline.ts`,
 * via de worker-client) op een lokaal gekozen .ifc-bestand (runtime-only,
 * niets wordt geüpload/opgeslagen), toont het resultaat als 3D-vlakken +
 * oppervlaktenlijst, en biedt een optionele vergelijking met een
 * pyrevit-warmteverlies-project-JSON van hetzelfde gebouw ("de bestaande
 * methode").
 *
 * Bewust NAAST de bestaande flows (rooms/results/modeller): niets hier
 * schrijft naar de project-store. Zie orchestrator-sessie "fase 2b" voor de
 * scope-afspraak.
 */
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { PageHeader } from "../components/layout/PageHeader";
import { Card } from "../components/ui/Card";
import { ReconstructionViewer3D } from "../components/ifcReconstruction/ReconstructionViewer3D";
import { SurfaceTable } from "../components/ifcReconstruction/SurfaceTable";
import { ComparisonTable } from "../components/ifcReconstruction/ComparisonTable";
import { flattenFaces, serializeFacesToClipboardText } from "../lib/ifcReconstruction/report";
import { chooseFile } from "../openaec-kit/file";
import { execute, NotNow, runCommand } from "../openaec-kit/session";
import { useReconstructionStore } from "../store/reconstructionStore";
import { useToastStore } from "../store/toastStore";

const fileName = (path: string) => path.split(/[\\/]/).pop();

const inputClass =
  "rounded-md border border-[var(--oaec-border)] bg-[var(--oaec-bg-input)] px-2 py-1 text-sm text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";

const buttonClass =
  "rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-accent hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

const secondaryButtonClass =
  "rounded-md border border-[var(--oaec-border)] px-3 py-1.5 text-sm font-medium text-on-surface-secondary hover:bg-[var(--oaec-hover)] disabled:cursor-not-allowed disabled:opacity-50";

export function IfcReconstruction() {
  const { t } = useTranslation();
  const addToast = useToastStore((s) => s.addToast);

  const [maaiveldInput, setMaaiveldInput] = useState("");
  /** The files that were chosen; the browser version only knows their name. */
  const [ifcPath, setIfcPath] = useState<string | null>(null);
  const [pyrevitPath, setPyrevitPath] = useState<string | null>(null);
  const { running, progress, error, result, comparison } = useReconstructionStore();

  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [qcOnly, setQcOnly] = useState(false);

  const handleRun = useCallback(async () => {
    setSelectedRowKey(null);
    const maaiveldMM = maaiveldInput.trim() === "" ? undefined : Number(maaiveldInput.replace(",", "."));
    try {
      await execute("reconstruction.run", { path: ifcPath, ...(Number.isFinite(maaiveldMM) && { maaiveldMM }) });
      addToast(t("ifcReconstruction.toast.done"), "success");
    } catch (err) {
      if (err instanceof NotNow) return;
      addToast(`${t("ifcReconstruction.toast.failed")}: ${err instanceof Error ? err.message : String(err)}`, "error", 6000);
    }
  }, [ifcPath, maaiveldInput, addToast, t]);

  const handleCompare = useCallback(async () => {
    try {
      await execute("reconstruction.compare", { path: pyrevitPath });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      addToast(`${t("ifcReconstruction.toast.compareFailed")}: ${message}`, "error", 6000);
    }
  }, [pyrevitPath, addToast, t]);

  const flatRows = useMemo(() => (result ? flattenFaces(result) : []), [result]);

  const handleExportCsv = useCallback(async () => {
    const path = await chooseFile("save", ["csv"], "ifc-reconstructie-oppervlakten");
    if (path) runCommand("reconstruction.export", { path, overwrite: true });
  }, []);

  const handleCopyClipboard = useCallback(async () => {
    if (flatRows.length === 0) return;
    try {
      await navigator.clipboard.writeText(serializeFacesToClipboardText(flatRows));
      addToast(t("ifcReconstruction.toast.copied"), "success");
    } catch {
      addToast(t("ifcReconstruction.toast.copyFailed"), "error");
    }
  }, [flatRows, addToast, t]);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        title={t("ifcReconstruction.title")}
        subtitle={t("ifcReconstruction.betaSubtitle")}
      />

      <div className="flex-1 overflow-auto p-6 space-y-4">
        {/* Beta banner */}
        <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <span className="rounded bg-amber-500 px-1.5 py-0.5 font-bold uppercase tracking-wide text-white">
            {t("ifcReconstruction.betaBadge")}
          </span>
          <span>{t("ifcReconstruction.betaNote")}</span>
        </div>

        {/* Input */}
        <Card title={t("ifcReconstruction.inputTitle")}>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-on-surface-muted">{t("ifcReconstruction.ifcFile")}</span>
              <button type="button" className={`${inputClass} max-w-72 truncate text-left`} title={ifcPath ?? undefined} onClick={async () => setIfcPath((await chooseFile("open", ["ifc"], "")) ?? ifcPath)}>
                {ifcPath ? fileName(ifcPath) : t("ifcReconstruction.choose")}
              </button>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-on-surface-muted">{t("ifcReconstruction.maaiveldOverride")}</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="mm"
                value={maaiveldInput}
                onChange={(e) => setMaaiveldInput(e.target.value)}
                className={`${inputClass} w-28`}
              />
            </div>
            <button className={buttonClass} disabled={!ifcPath || !!running} onClick={handleRun}>
              {running ? t("ifcReconstruction.running") : t("ifcReconstruction.start")}
            </button>
            {running && (
              <button className={secondaryButtonClass} onClick={() => runCommand("reconstruction.stop")}>
                {t("ifcReconstruction.stop")}
              </button>
            )}
          </div>

          {running && progress && (
            <div className="mt-3">
              <div className="mb-1 flex justify-between text-xs text-on-surface-muted">
                <span>{progress.message ?? progress.phase}</span>
                <span>{progress.percent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded bg-surface-alt">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <div className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
        </Card>

        {result && (
          <>
            {/* 3D + list */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card title={t("ifcReconstruction.view3dTitle")}>
                <div className="h-[480px]">
                  <ReconstructionViewer3D
                    result={result}
                    selectedRowKey={selectedRowKey}
                    onSelectRowKey={setSelectedRowKey}
                  />
                </div>
              </Card>

              <Card title={t("ifcReconstruction.listTitle")}>
                <div className="flex items-center justify-between gap-2 border-b border-[var(--oaec-border-subtle)] px-3 py-2">
                  <label className="flex items-center gap-1.5 text-xs text-on-surface-secondary">
                    <input type="checkbox" checked={qcOnly} onChange={(e) => setQcOnly(e.target.checked)} />
                    {t("ifcReconstruction.qcOnlyFilter")}
                  </label>
                  <div className="flex gap-2">
                    <button className={secondaryButtonClass} onClick={handleCopyClipboard}>
                      {t("ifcReconstruction.copyClipboard")}
                    </button>
                    <button className={secondaryButtonClass} onClick={handleExportCsv}>
                      {t("ifcReconstruction.exportCsv")}
                    </button>
                  </div>
                </div>
                <div className="h-[440px] overflow-auto">
                  <SurfaceTable
                    result={result}
                    selectedRowKey={selectedRowKey}
                    onSelectRowKey={setSelectedRowKey}
                    qcOnly={qcOnly}
                  />
                </div>
              </Card>
            </div>

            {/* Comparison */}
            <Card title={t("ifcReconstruction.compare.title")}>
              <p className="mb-3 text-xs text-on-surface-muted">{t("ifcReconstruction.compare.description")}</p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-on-surface-muted">{t("ifcReconstruction.compare.pyrevitFile")}</span>
                  <button type="button" className={`${inputClass} max-w-72 truncate text-left`} title={pyrevitPath ?? undefined} onClick={async () => setPyrevitPath((await chooseFile("open", ["json"], "")) ?? pyrevitPath)}>
                    {pyrevitPath ? fileName(pyrevitPath) : t("ifcReconstruction.choose")}
                  </button>
                </div>
                <button className={buttonClass} disabled={!pyrevitPath} onClick={handleCompare}>
                  {t("ifcReconstruction.compare.run")}
                </button>
              </div>

              {comparison && (
                <div className="mt-4">
                  <ComparisonTable comparison={comparison} />
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
