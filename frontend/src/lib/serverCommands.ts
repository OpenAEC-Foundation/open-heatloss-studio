/** The projects on the server, as commands: `server.*` in module/commands.json. They need the open app, where somebody is logged in. */
import { NotNow, onCommand as on, Told } from "../openaec-kit/session";
import { clearServerBindings, useProjectStore } from "../store/projectStore";
import { ConflictError, createProject, deleteProject, fetchProject, fetchProjects, isTauri, SessionExpiredError, type ServerProjectData } from "./backend";
import { openServerProject, reloadServerProject, saveExistingServerProject, saveNewServerProject } from "./serverProjects";

/** The app on a computer has no server, and what it answers there looks like a session that ended. */
const onCommand: typeof on = (id, handler) => on(id, (...given) => {
  if (isTauri()) throw new Error("The projects on the server are only in the web version.");
  return handler(...given);
});

const inFront = () => {
  const { activeProjectId } = useProjectStore.getState();
  if (!activeProjectId) throw new Error("The project in front is not one of the server.");
  return activeProjectId;
};

export function startServerCommands(): void {
  onCommand("server.list", async () => {
    try {
      return { projects: await fetchProjects() };
    } catch (error) {
      // Nobody is logged in any more, so no document may save into a project of the one who was.
      if (error instanceof SessionExpiredError) clearServerBindings();
      throw error;
    }
  });
  onCommand("server.open", async ({ id }) => void (await openServerProject(String(id))));
  onCommand("server.save", async ({ name }, by) => {
    const { activeProjectId, project } = useProjectStore.getState();
    if (name || !activeProjectId) return { id: (await saveNewServerProject(String(name || project.info.name || "Naamloos project"))).id };
    try {
      if (!await saveExistingServerProject(activeProjectId)) {
        throw new Told("Another project is in front now. Nothing was saved.", "tab");
      }
    } catch (error) {
      // The dialog about it is open.
      if (error instanceof ConflictError && by === "person") throw new NotNow(error.message);
      throw error;
    }
    return { id: activeProjectId };
  });
  onCommand("server.reload", async () => reloadServerProject(inFront()));
  onCommand("server.duplicate", async ({ id }) => {
    // Its text as it is, in whatever version.
    const { name, project_data } = await fetchProject(String(id));
    return { id: (await createProject(`Kopie van ${name}`, project_data as ServerProjectData)).id };
  });
  onCommand("server.delete", async ({ id }) => deleteProject(String(id)));
}
