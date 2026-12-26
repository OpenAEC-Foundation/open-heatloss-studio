import { useState, useEffect, useCallback, type ReactNode } from "react";
import { useNavigate, useLocation } from "react-router-dom";

import { isTauri } from "../../lib/backend";
import { openProject, saveProject } from "../../lib/openProject";
import { execute, runCommand } from "../../openaec-kit/session";
import { useProjectStore } from "../../store/projectStore";
import { useToastStore } from "../../store/toastStore";
import i18next from "../../i18n/config";
import { getSetting } from "../../tauriStore";
import TitleBar from "../TitleBar";
import TabBar from "../TabBar";
import Ribbon from "../ribbon/Ribbon";
import StatusBar from "../StatusBar";
import Backstage from "../backstage/Backstage";
import NormSwitchModal from "../backstage/NormSwitchModal";
import SettingsDialog, { applyTheme } from "../settings/SettingsDialog";
import FeedbackDialog from "../feedback/FeedbackDialog";
import { Sidebar } from "./Sidebar";
import { NormSwitchContext } from "./NormSwitchContext";
import { ToastContainer } from "../ui/Toast";
import { ConflictDialog } from "../ui/ConflictDialog";
import { useReport } from "../../hooks/useReport";
import { useAutoSave } from "../../hooks/useAutoSave";
import "../../themes.css";

const FULL_VIEWPORT_ROUTES = new Set(["/rapport", "/modeller", "/ifc"]);

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  useAutoSave();
  const navigate = useNavigate();
  const location = useLocation();
  const { error, clearError } = useProjectStore();
  const addToast = useToastStore((s) => s.addToast);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [backstageOpen, setBackstageOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  /**
   * Fase 4 ISSO 53: open-state voor `NormSwitchModal`. Trigger zit op de
   * `WarmteverliesInstellingen`-pagina (`/warmteverlies/instellingen`) —
   * reken-instellingen horen niet in de Backstage. De doorgifte aan die
   * pagina loopt via `NormSwitchContext`. Mixed-use (woon + utiliteit)
   * blijft niet ondersteund.
   */
  const [normSwitchOpen, setNormSwitchOpen] = useState(false);
  const [theme, setTheme] = useState("kolthof");

  useEffect(() => {
    getSetting("theme", "kolthof").then((saved) => {
      setTheme(saved);
      applyTheme(saved);
    });
    // Show window once content is rendered (avoids white flash on Tauri startup)
    import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().show())
      .catch(() => {});
  }, []);

  // ─── File-association handling ────────────────────────────────────────
  // When Windows opens a `.ifcenergy` file via double-click, Tauri's backend
  // emits an `open-file` event with the absolute path.
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      try {
        const [{ listen }, { invoke }] = await Promise.all([
          import("@tauri-apps/api/event"),
          import("@tauri-apps/api/core"),
        ]);

        const importPath = async (path: string) => {
          const route = await openProject(path);
          if (route) navigate(route);
        };

        // 1. Cold-launch: check if argv carried a path
        try {
          const initial = await invoke<string | null>("launched_with_file");
          if (initial && !cancelled) {
            void importPath(initial);
          }
        } catch {
          // Tauri command missing (dev mode or older build) — ignore
        }

        // 2. Subsequent open-file events (single-instance pickup)
        unlisten = await listen<string>("open-file", (event) => {
          if (cancelled) return;
          if (typeof event.payload === "string" && event.payload.length > 0) {
            void importPath(event.payload);
          }
        });
      } catch {
        // Event API failed to load — silently skip
      }
    })();

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [navigate]);

  // Bestand, werkbalk en sneltoetsen gebruiken dezelfde lokale opslag.
  // Alleen de expliciete serveroptie in het menu schrijft naar de server.
  const performSave = useCallback(async (saveAs = false) => {
    if (await saveProject(saveAs)) setBackstageOpen(false);
  }, []);

  const { showReport, isGenerating } = useReport(() => navigate("/rapport"));
  const printPreview = () => {
    if (isGenerating) return;
    void showReport();
  };

  // --- Global keyboard shortcuts ---
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void performSave(e.shiftKey);
        return;
      }

      if (ctrl && !e.shiftKey && e.key === "p") {
        e.preventDefault();
        printPreview();
        return;
      }

      // Skip other shortcuts while typing in an input/textarea
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;


      if (ctrl && !e.shiftKey && e.key === "n") {
        e.preventDefault();
        void execute("file.new").then(() => {
          navigate("/project");
          addToast(i18next.t("newProject"), "info");
        });
        return;
      }

      if (ctrl && !e.shiftKey && e.key === "o") {
        e.preventDefault();
        setBackstageOpen(true);
        return;
      }

      // Undo/Redo
      if (ctrl && !e.shiftKey && e.key === "z") {
        e.preventDefault();
        runCommand("edit.undo");
        return;
      }

      if (ctrl && (e.key === "y" || (e.shiftKey && e.key === "Z"))) {
        e.preventDefault();
        runCommand("edit.redo");
        return;
      }
    },
    [navigate, addToast, performSave, printPreview],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  const mainOverflow = FULL_VIEWPORT_ROUTES.has(location.pathname)
    ? "overflow-hidden"
    : "overflow-auto";

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <TitleBar
        onSettingsClick={() => setSettingsOpen(true)}
        onFeedbackClick={() => setFeedbackOpen(true)}
        onSave={performSave}
        onPrintPreview={printPreview}
      />
      <Ribbon onFileTabClick={() => setBackstageOpen(true)} />
      <TabBar />

      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className={`min-w-0 flex-1 ${mainOverflow} bg-surface text-on-surface`}>
          {error && (
            <div className="flex items-center gap-2 bg-red-600/15 border-b border-red-600/30 px-4 py-2.5 text-sm text-red-400">
              <span className="flex-1">{error}</span>
              <button
                onClick={clearError}
                className="shrink-0 rounded p-0.5 hover:bg-red-600/20"
                aria-label="Sluiten"
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                  <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                </svg>
              </button>
            </div>
          )}
          <NormSwitchContext.Provider
            value={{ openNormSwitch: () => setNormSwitchOpen(true) }}
          >
            {children}
          </NormSwitchContext.Provider>
        </main>
      </div>

      <StatusBar />

      <Backstage
        open={backstageOpen}
        onSaveLocal={performSave}
        onClose={() => setBackstageOpen(false)}
        onOpenSettings={() => setSettingsOpen(true)}
        onNavigate={navigate}
      />
      <NormSwitchModal
        open={normSwitchOpen}
        onClose={() => setNormSwitchOpen(false)}
      />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onThemeChange={setTheme}
      />
      <FeedbackDialog
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
      />
      <ToastContainer />
      <ConflictDialog />
    </div>
  );
}
