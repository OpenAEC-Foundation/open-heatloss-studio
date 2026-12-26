import { useTranslation } from "react-i18next";

import RibbonButton from "./RibbonButton";
import RibbonGroup from "./RibbonGroup";
import { reportIcon, exportIcon } from "./icons";
import { useReport } from "../../hooks/useReport";
import { exportProjectJson } from "../../lib/openProject";
import { useProjectStore } from "../../store/projectStore";

export default function ResultatenTab() {
  const { t } = useTranslation("ribbon");
  const result = useProjectStore((s) => s.result);
  const { isGenerating, exportReport } = useReport();

  return (
    <>
      <RibbonGroup label={t("resultaten.report")}>
        <RibbonButton
          icon={reportIcon}
          label={t("resultaten.generateReport")}
          disabled={!result || isGenerating}
          onClick={exportReport}
        />
      </RibbonGroup>
      <RibbonGroup label={t("resultaten.export")}>
        <RibbonButton
          icon={exportIcon}
          label={t("resultaten.exportJson")}
          onClick={() => void exportProjectJson()}
        />
      </RibbonGroup>
    </>
  );
}
