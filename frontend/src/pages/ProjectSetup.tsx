import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { AlgemeenTab } from "../components/projectSetup/AlgemeenTab";
import { ZonesCard } from "../components/projectSetup/ZonesCard";

import { Button } from "../components/ui/Button";
import { PageHeader } from "../components/layout/PageHeader";
import { useAuth } from "../hooks/useAuth";
import { useProjectStore } from "../store/projectStore";
import { openProject, exportProjectJson } from "../lib/openProject";
import { execute, NotNow } from "../lib/screenCommands";
import { useRunCalculation } from "../hooks/useRunCalculation";
import { useToastStore } from "../store/toastStore";

export function ProjectSetup() {
  const navigate = useNavigate();
  const auth = useAuth();
  const {
    project, isCalculating,
    activeProjectId,
  } = useProjectStore();
  const addToast = useToastStore((s) => s.addToast);
  const runCalculation = useRunCalculation();
  const [isSaving, setIsSaving] = useState(false);

  const handleCalculate = useCallback(async () => {
    const ok = await runCalculation();
    if (ok) {
      navigate("/results");
    }
  }, [runCalculation, navigate]);

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    try {
      await execute("server.save");
      addToast("Project opgeslagen", "success", 2000);
    } catch (err) {
      // Bij een conflict opent de ConflictDialog; geen extra toast nodig.
      if (!(err instanceof NotNow)) {
        addToast(err instanceof Error ? err.message : "Opslaan mislukt", "error");
      }
    } finally {
      setIsSaving(false);
    }
  }, [addToast]);

  const handleImport = useCallback(async () => {
    const route = await openProject();
    if (route) navigate(route);
  }, [navigate]);

  const { t } = useTranslation();

  return (
    <div>
      <PageHeader
        title={t("projectSetup.title", "Project")}
        subtitle={t("projectSetup.subtitle", "Gebouw- en installatie-instellingen")}
        actions={
          <div className="flex gap-2">
            <Button variant="ghost" onClick={handleImport}>
              Importeren
            </Button>
            <Button variant="ghost" onClick={() => void exportProjectJson()}>
              Exporteren
            </Button>
            {auth.isLoggedIn && (
              <Button variant="secondary" onClick={handleSave} disabled={isSaving}>
                {isSaving
                  ? "Opslaan..."
                  : activeProjectId
                    ? "Opslaan"
                    : "Opslaan naar server"}
              </Button>
            )}
            <Button onClick={handleCalculate} disabled={isCalculating || project.rooms.length === 0}>
              {isCalculating ? "Berekenen..." : "Berekenen"}
            </Button>
          </div>
        }
      />

      <div className="space-y-6 p-6">
        <AlgemeenTab />
        <ZonesCard />
      </div>
    </div>
  );
}
