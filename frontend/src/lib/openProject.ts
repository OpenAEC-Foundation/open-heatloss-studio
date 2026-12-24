/** Opening and saving a project from the screen: the command of the session, and what the screen shows after it. */
import i18next from "../i18n/config";
import { getProject } from "../module/module";
import { ThermalExport } from "../module/older";
import { execute, getState, NotNow } from "../openaec-kit/session";
import { useRecentFilesStore } from "../store/recentFilesStore";
import { useToastStore } from "../store/toastStore";

/** The page that shows most of a project. */
export function openedProjectRoute(): string {
  const { project, model } = getProject();
  if (model.rcDraft) return "/rc";
  if (project.rooms.length || !model.projectConstructions.length) return "/rooms";
  const [only] = model.projectConstructions;
  return model.projectConstructions.length === 1 && only?.layers.length ? "/rc?editProject=" + encodeURIComponent(only.id) : "/constructies";
}

function recent() {
  const { path } = getState();
  if (!path) return;
  const fileName = path.split(/[\\/]/).pop() ?? path;
  useRecentFilesStore.getState().push({ name: getProject().project.info.name || fileName, fileName, path });
}

const toast = (message: string, wrong = false) => useToastStore.getState().addToast(message, wrong ? "error" : "success", wrong ? 8000 : 4000);
const failed = (what: string, error: unknown) => toast(`${i18next.t(what)}: ${error instanceof Error ? error.message : String(error)}`, true);

/** Open a file in a tab of its own; without a path the person chooses it. Gives the page to go to, or null when nothing opened. */
export async function openProject(path?: string): Promise<string | null> {
  try {
    await execute("file.open", path === undefined ? {} : { path });
  } catch (error) {
    if (error instanceof NotNow) return null;
    if (error instanceof ThermalExport) {
      // The wizard takes it from here.
      sessionStorage.setItem("thermalImportJson", error.text);
      return "/import/thermal";
    }
    failed("backstage:importError", error);
    return null;
  }
  recent();
  toast(i18next.t("backstage:opened"));
  return openedProjectRoute();
}

/** Save the project in its file, or where the person says. */
export async function saveProject(saveAs = false): Promise<boolean> {
  try {
    await execute(saveAs ? "file.saveAs" : "file.save");
  } catch (error) {
    if (!(error instanceof NotNow)) failed("backstage:saveError", error);
    return false;
  }
  recent();
  toast(i18next.t("session.saved", { name: getState().path?.split(/[\\/]/).pop() }));
  return true;
}
