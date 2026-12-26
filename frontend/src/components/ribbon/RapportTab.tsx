import RibbonButton from "./RibbonButton";
import RibbonGroup from "./RibbonGroup";
import { reportIcon, exportIcon } from "./icons";
import { useReport } from "../../hooks/useReport";
import { useProjectStore } from "../../store/projectStore";

/**
 * Ribbon tab voor de Rapport-page: het rapport op de pagina tonen, of in een bestand zetten. Wat erin komt staat in het
 * opties-paneel van de pagina zelf.
 */
export default function RapportTab() {
  const result = useProjectStore((s) => s.result);
  const { isGenerating, showReport, exportReport } = useReport();
  return (
    <RibbonGroup label="Rapport">
      <RibbonButton icon={reportIcon} label={isGenerating ? "Bezig..." : "Genereren"} disabled={!result || isGenerating} onClick={showReport} />
      <RibbonButton icon={exportIcon} label="Download PDF" disabled={isGenerating} onClick={exportReport} />
    </RibbonGroup>
  );
}
