/** Everything the app does goes through one session (openaec-kit/session.ts): this starts it, before the first page is shown. */
import i18next from "../i18n/config";
import commands from "../module/commands.json";
import * as module from "../module/module";
import { startAgent } from "../openaec-kit/agent";
import { filesElsewhere } from "../openaec-kit/file";
import { callInBrowser } from "../openaec-kit/host";
import { startSession, type Command } from "../openaec-kit/session";
import { useProjectStore } from "../store/projectStore";
import { startReconstructionCommands } from "../store/reconstructionStore";
import { useToastStore } from "../store/toastStore";
import { isTauri } from "./backend";
import { browserCall } from "./browserCalls";
import { hasInstallerSave, installerFiles } from "./installerSave";
import { resumeDocuments } from "./keepDocuments";
import { moveCalculations, startLibrary } from "./olderStorage";
import { finishEdits, mayClose } from "./screenCommands";
import { startServerCommands } from "./serverCommands";

const KINDS = ["ifcx", "ifcenergy", "json"];

export async function startHeatloss(): Promise<void> {
  callInBrowser(browserCall);
  filesElsewhere(() => (hasInstallerSave() ? installerFiles : undefined));
  await startSession({
    commands: commands as Command[],
    module,
    // The OpenAEC Installer only takes files whose name ends in .ifcenergy.
    get kinds() {
      return hasInstallerSave() ? ["ifcenergy", "json"] : KINDS;
    },
    tabs: true,
    before: finishEdits,
    name: () => module.getProject().project.info.name.trim(),
    mayDrop: async () => window.confirm(i18next.t("unsavedChanges")),
    say: (message, wrong, about) => {
      if (wrong && !about) useProjectStore.getState().setError(message);
      else useToastStore.getState().addToast(about ? i18next.t(`session.${about}`) : message, wrong ? "error" : "info", 8000);
    },
  });
  startServerCommands();
  startReconstructionCommands();
  // Before a project opens: its layers can be of a material of the library.
  const failed = (error: unknown) => useProjectStore.getState().setError(error instanceof Error ? error.message : String(error));
  await startLibrary().catch(failed);
  await resumeDocuments();
  if (await moveCalculations().catch(failed)) useToastStore.getState().addToast(i18next.t("calculationsMoved"), "info", 12000);
  await startAgent();
  if (isTauri()) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().onCloseRequested(async (event) => {
      if (!(await mayClose())) event.preventDefault();
    });
  }
}
