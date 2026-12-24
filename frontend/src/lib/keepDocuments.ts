/**
 * The open documents are kept in the browser (IndexedDB), so a reload or a crash loses nothing. localStorage, where they were
 * before, is too small for a project with a drawing under it.
 */
import { EXAMPLE_ROOMS } from "../components/modeller/exampleData";
import { writeIfcx } from "../module/ifcx";
import { fromBrowser } from "../module/older";
import { execute, getState, restore, snapshot, subscribe, type Snapshot } from "../openaec-kit/session";
import { bindServer } from "../store/projectStore";

type Fields = Record<string, unknown>;
export interface Kept {
  documents: Snapshot;
  /** The id of the one in front. */
  front: string | null;
}

const database = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const asked = indexedDB.open("open-heatloss-studio", 1);
    asked.onupgradeneeded = () => void asked.result.createObjectStore("kept");
    asked.onsuccess = () => resolve(asked.result);
    asked.onerror = () => reject(asked.error);
  });

async function inStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction("kept", mode);
      const asked = work(transaction.objectStore("kept"));
      transaction.oncomplete = () => resolve(asked.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const keepDocuments = {
  load: async (): Promise<Kept | null> =>
    ((await inStore("readonly", (store) => store.get("documents")).catch(() => undefined)) as Kept | undefined) ?? olderDocuments(),
  save: async (kept: Kept) => void (await inStore("readwrite", (store) => store.put(kept, "documents"))),
};

/** Show what was open the last time, and keep what is open from now on. */
export async function resumeDocuments(): Promise<void> {
  const kept = await keepDocuments.load().catch((error) => void console.warn("The open documents were not read:", error));
  // The last one is opened, the others when they come to the front. When it does not open another one goes first: nothing is thrown away.
  for (let n = kept?.documents.length ?? 0; kept && n > 0; n--) {
    try {
      await restore(kept.documents);
      const index = kept.documents.findIndex((d) => d.id === kept.front);
      if (index >= 0) await execute("document.select", { index });
      break;
    } catch (error) {
      console.warn("A kept document did not open:", error);
      if (getState().documents.length) break;
      kept.documents.unshift(kept.documents.pop()!);
    }
  }
  let waiting: ReturnType<typeof setTimeout> | undefined;
  subscribe(() => {
    waiting ??= setTimeout(() => {
      waiting = undefined;
      keepDocuments.save({ documents: snapshot(), front: getState().front }).catch((error) => console.warn("The open documents were not kept:", error));
    }, 300);
  });
}

const stored = (key: string): Fields | undefined => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null")?.state ?? undefined;
  } catch {
    return undefined;
  }
};

/**
 * The tabs that a version before the commands left in localStorage. They have no file: that version kept no text of it, so
 * saving asks for a place, and cannot take anything out of the file they came from. localStorage stays as it is.
 */
export function olderDocuments(): Kept | null {
  const project = stored("isso51-project");
  const drawing = stored("isso51-modeller");
  const tabs = stored("ohs-documents") as { tabs?: { id: string; name: string }[]; activeId?: string; snapshots?: Record<string, { project?: Fields; modeller?: Fields }> } | undefined;
  const documents: Kept["documents"] = [];
  let front: string | null = null;
  const add = (project: Fields | undefined, modeller: Fields | undefined, name: string, shown: boolean) => {
    if (!project?.project) return;
    try {
      const doc = fromBrowser(project, withoutExample(modeller ?? {}));
      const { rooms, info } = doc.project;
      const { model } = doc;
      // The empty tab that is always there.
      if (!rooms.length && !info.name && !model.rooms.length && !model.projectConstructions.length && !model.rcDraft && !model.underlay && !doc.energy && !doc.bengGeometry) return;
      const now = writeIfcx(doc);
      const onServer = typeof project.activeProjectId === "string";
      documents.push({ id: doc.id, name: info.name || name, path: null, opened: null, chosen: true, elsewhere: onServer, now, saved: onServer && project.isDirty === false ? now : "" });
      if (onServer) bindServer(doc.id, { activeProjectId: project.activeProjectId as string, serverUpdatedAt: (project.serverUpdatedAt as string | null) ?? null });
      if (shown) front = doc.id;
    } catch (error) {
      console.warn("A tab of an older version did not open; it is still in localStorage:", error);
    }
  };
  for (const { id, name } of tabs?.tabs ?? []) {
    // The tab in front was last kept when another came to the front; the stores have it as it was at the end.
    if (id === tabs!.activeId) add(project, drawing, name, true);
    else add(tabs!.snapshots?.[id]?.project, tabs!.snapshots?.[id]?.modeller, name, false);
  }
  if (!tabs?.tabs?.length) add(project, drawing, "", true);
  return documents.length ? { documents, front } : null;
}

/** That version gave every new project a few example rooms in the drawing, that nobody drew. */
function withoutExample(modeller: Fields): Fields {
  const same = JSON.stringify(modeller.rooms) === JSON.stringify(EXAMPLE_ROOMS);
  return same ? { ...modeller, rooms: [], windows: [], doors: [] } : modeller;
}
