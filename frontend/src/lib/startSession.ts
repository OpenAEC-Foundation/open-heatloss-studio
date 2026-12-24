/** Everything the app does goes through one session (openaec-kit/session.ts): this starts it, before the first page is shown. */
import i18next from "../i18n/config";
import commands from "../module/commands.json";
import * as module from "../module/module";
import { startAgent } from "../openaec-kit/agent";
import { filesElsewhere } from "../openaec-kit/file";
import { callInBrowser } from "../openaec-kit/host";
import { startSession, type Command } from "../openaec-kit/session";
import { useProjectStore } from "../store/projectStore";
import { useToastStore } from "../store/toastStore";
import { browserCall } from "./browserCalls";
import { hasInstallerSave, installerFiles } from "./installerSave";
import { keepDocuments } from "./keepDocuments";
import { SEPARATE } from "../module/schemas";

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
    separate: SEPARATE,
    tabs: true,
    keep: keepDocuments,
    name: () => module.getProject().project.info.name.trim(),
    mayDrop: async () => window.confirm(i18next.t("unsavedChanges")),
    say: (message, wrong, about) => {
      if (wrong && !about) useProjectStore.getState().setError(message);
      else useToastStore.getState().addToast(about ? i18next.t(`session.${about}`) : message, wrong ? "error" : "info", 8000);
    },
  });
  await startAgent();
}
