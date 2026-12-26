/**
 * Projects on the server. `project_data` is the text of the project as a `.json` file, so it has everything a file has.
 * The status bar shows how saving went ({@link useSaveStatusStore}).
 */
import {
  ConflictError,
  SessionExpiredError,
  createProject as apiCreateProject,
  fetchProject,
  updateProject as apiUpdateProject,
  type ServerProjectData,
  type UpdateProjectResponse,
} from "./backend";
import { stable } from "../module/document";
import { execute, getState, openText, saveElsewhere, snapshot, Told } from "../openaec-kit/session";
import { bindingOf, bindServer, clearServerBindings, useProjectStore } from "../store/projectStore";
import { useSaveStatusStore } from "../store/saveStatusStore";
import type { Project, ProjectResponse } from "../types";

/** The project of the document is another one than was asked. */
const switched = (err: unknown) => err instanceof Told && err.about === "tab";

function showFailure(doc: string | null, err: unknown): void {
  const status = useSaveStatusStore.getState();
  if (err instanceof ConflictError) {
    status.setConflict();
    if (doc) bindServer(doc, { hasConflict: true });
  } else if (err instanceof SessionExpiredError) {
    // Saving is not possible until somebody logs in again, and on a shared computer that can be someone else.
    clearServerBindings();
  } else if (typeof navigator !== "undefined" && !navigator.onLine) {
    status.setOffline();
  } else {
    status.setError(err instanceof Error ? err.message : String(err));
  }
}

// All revisions of a tab, including a move to a server copy, must reach the server in order.
const saving = new Map<string, Promise<unknown>>();

/** Save the document in front to the server with `work`, and show how it goes. */
async function save<T>(work: (data: ServerProjectData, doc: string) => Promise<T>): Promise<T> {
  let saved: string | null = null;
  const mine = () => getState().front === saved;
  useSaveStatusStore.getState().setSaving();
  try {
    const answer = await saveElsewhere("json", async (text, doc, now) => {
      saved = doc;
      const previous = saving.get(doc);
      const next = (async () => {
        if (previous) await previous.catch(() => {});
        const response = await work(JSON.parse(text) as ServerProjectData, doc);
        bindServer(doc, { serverSaved: now });
        return response;
      })();
      saving.set(doc, next);
      try {
        return await next;
      } finally {
        if (saving.get(doc) === next) saving.delete(doc);
      }
    });
    if (mine()) useSaveStatusStore.getState().setSaved();
    return answer;
  } catch (err) {
    if (switched(err)) useSaveStatusStore.getState().resetStatus();
    else if (saved === null || mine() || err instanceof SessionExpiredError) showFailure(saved, err);
    else if (err instanceof ConflictError) bindServer(saved, { hasConflict: true });
    throw err;
  }
}

/**
 * Save the project of the server that is open. Gives null, and does nothing, when `id` is not the project in front any more:
 * automatic saving waits a few seconds, and in that time another tab can have come to the front.
 */
export async function saveExistingServerProject(id: string): Promise<UpdateProjectResponse | null> {
  if (useProjectStore.getState().activeProjectId !== id) return null;
  try {
    return await save(async (project_data, doc) => {
      const { activeProjectId, serverUpdatedAt } = bindingOf(doc);
      if (activeProjectId !== id) throw new Told("Another project is in front now. Nothing was saved.", "tab");
      if (!serverUpdatedAt) throw new ConflictError("De serverversie ontbreekt. Laad het project opnieuw of sla een kopie op.");
      const response = await apiUpdateProject(id, {
        name: ("schema" in project_data ? (project_data.project as Project) : project_data).info.name || undefined,
        project_data,
        expected_updated_at: serverUpdatedAt,
      });
      bindServer(doc, { serverUpdatedAt: response.updated_at });
      return response;
    });
  } catch (err) {
    if (switched(err)) return null;
    throw err;
  }
}

/** Save the project as a new one on the server. */
export async function saveNewServerProject(name: string): Promise<{ id: string; name: string }> {
  return save(async (data, doc) => {
    const response = await apiCreateProject(name, data);
    let revision = response.updated_at;
    if (!revision) {
      // Older servers only return the id and name. The GET may already include somebody else's work.
      const created = await fetchProject(response.id);
      if (!created.updated_at || created.name !== response.name || stable(created.project_data) !== stable(data)) {
        throw new Error("De serverversie van het nieuwe project kon niet worden bevestigd. Open het project opnieuw vanaf de server.");
      }
      revision = created.updated_at;
    }
    bindServer(doc, { activeProjectId: response.id, serverUpdatedAt: revision, hasConflict: false });
    return response;
  });
}

/**
 * Show a project of the server in a tab. The result is in the project; `result_data` is for one that the server calculated or
 * that an older version saved.
 */
export async function showServerProject(id: string, { project_data, result_data, updated_at }: Pick<ProjectResponse, "project_data" | "result_data" | "updated_at">): Promise<void> {
  const data = project_data as unknown as Record<string, unknown>;
  const whole = data?.schema ? data : { schema: "isso51-project-v1", version: "1.0.0", project: data };
  const doc = await openText(JSON.stringify({ ...whole, result: whole.result ?? result_data }), "json", true);
  bindServer(doc, { activeProjectId: id, serverUpdatedAt: updated_at ?? null, hasConflict: false, serverSaved: snapshot().find((d) => d.id === doc)!.saved });
}

const tabOf = (id: string) => getState().documents.findIndex((d) => bindingOf(d.id).activeProjectId === id);

/** Open a project of the server, or bring its tab to the front. */
export async function openServerProject(id: string): Promise<void> {
  const index = tabOf(id);
  if (index >= 0) await execute("document.select", { index });
  else await showServerProject(id, await fetchProject(id));
}

/** Take the project of the server again, without what was changed here. */
export async function reloadServerProject(id: string): Promise<void> {
  const response = await fetchProject(id);
  const before = tabOf(id);
  await showServerProject(id, response);
  if (before < 0) return;
  // Only now that the new one is there. The tab that is left in front is the last one that was: the new one.
  await execute("document.select", { index: before });
  await execute("file.close", { discard: true });
}
