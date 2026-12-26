/**
 * The open documents are kept in the browser (IndexedDB), so a reload or a crash can restore the last snapshot. localStorage, where they were
 * before, is too small for a project with a drawing under it.
 */
import { EXAMPLE_ROOMS } from "../components/modeller/exampleData";
import { writeIfcx } from "../module/ifcx";
import { fromBrowser } from "../module/older";
import { getState, restore, snapshot, subscribe, type Snapshot } from "../openaec-kit/session";
import { emptyDocument, stable } from "../module/document";
import { bindingOf, logoutMarker, restoreBindings, useProjectStore, type ServerBinding } from "../store/projectStore";

type Fields = Record<string, unknown>;
export interface Kept {
  documents: Snapshot;
  bindings?: Record<string, ServerBinding>;
  logout?: string | null;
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
    ((await inStore("readonly", (store) => store.get("documents"))) as Kept | undefined) ?? olderDocuments(),
  save: async (kept: Kept) => void (await inStore("readwrite", (store) => store.put(kept, "documents"))),
};

let waiting: ReturnType<typeof setTimeout> | undefined;
let writing = Promise.resolve();
let protectedBackup = false;

/** One transaction for the text, its server revision and the active tab. */
export function keepNow(): Promise<void> {
  clearTimeout(waiting);
  waiting = undefined;
  if (protectedBackup) return Promise.reject(new Error("De vorige herstelkopie is nog niet geopend en blijft bewaard."));
  const documents = snapshot();
  const bindings = Object.fromEntries(documents.map(({ id }) => [id, bindingOf(id)] as const).filter(([, binding]) => binding.activeProjectId));
  const kept = { documents, bindings, logout: logoutMarker(), front: getState().front };
  const saved = writing.then(() => keepDocuments.save(kept));
  writing = saved.catch(() => {});
  return saved;
}

function scheduleSave() {
  if (protectedBackup) return;
  waiting ??= setTimeout(() => {
    keepNow().catch((error) => console.warn("The open documents were not kept:", error));
  }, 300);
}

/** Show what was open the last time, and keep what is open from now on. */
export async function resumeDocuments(): Promise<void> {
  protectedBackup = true;
  const kept = await keepDocuments.load().catch((error) => {
    console.warn("The open documents were not read:", error);
    return undefined;
  });
  if (kept !== undefined && !kept?.documents.length) protectedBackup = false;
  if (kept?.documents.length) {
    // Older backups only recorded the active id. If that tab is unreadable, try the
    // others without changing their order or losing the unreadable snapshot.
    const { documents } = kept;
    const active = documents.find(t => t.front) ?? documents.find(t => t.id === kept.front);
    const others = documents.filter(t => t !== active).reverse();
    for (const candidate of active ? [active, ...others] : others) {
      try {
        await restore(documents.map(t => ({ ...t, front: t === candidate })));
      } catch (error) {
        console.warn("A kept document did not open:", error);
        continue;
      }
      protectedBackup = false;
      restoreBindings(kept.logout === logoutMarker() ? kept.bindings ?? {} : {});
      break;
    }
  }
  if (protectedBackup) {
    protectedBackup = !window.confirm("De vorige projecten konden niet worden hersteld. De herstelkopie weggooien? Bij annuleren blijft die bewaard. Sla nieuw werk dan zelf op in een bestand.");
  }
  subscribe(scheduleSave);
  useProjectStore.subscribe((now, before) => {
    if (now.activeProjectId !== before.activeProjectId || now.serverUpdatedAt !== before.serverUpdatedAt ||
        now.serverSaved !== before.serverSaved || now.hasConflict !== before.hasConflict) scheduleSave();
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
  const bindings: Record<string, ServerBinding> = {};
  const logout = logoutMarker();
  const blank = fromBrowser({ project: emptyDocument("").project }, {});
  let front: string | null = null;
  const add = (project: Fields | undefined, modeller: Fields | undefined, name: string, shown: boolean) => {
    if (!project?.project) return;
    try {
      const doc = fromBrowser(project, withoutExample(modeller ?? {}));
      const onServer = typeof project.activeProjectId === "string" && !logout;
      if (!onServer && stable(doc) === stable({ ...blank, id: doc.id })) return;
      const now = writeIfcx(doc);
      const saved = onServer && project.isDirty === false ? now : "";
      documents.push({ id: doc.id, name: doc.project.info.name || name, path: null, opened: null, chosen: true, elsewhere: onServer, now, saved });
      if (onServer) bindings[doc.id] = { activeProjectId: project.activeProjectId as string, serverUpdatedAt: (project.serverUpdatedAt as string | null) ?? null, serverSaved: saved, hasConflict: false };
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
  return documents.length ? { documents, front, bindings, logout } : null;
}

/** An unchanged example came with every new project. */
function withoutExample(modeller: Fields): Fields {
  if (stable(modeller.rooms) !== stable(EXAMPLE_ROOMS)) return modeller;
  // Any openings, wall assignments or other work on the example need the rooms too.
  const model = fromBrowser({ project: emptyDocument("").project }, modeller).model;
  return stable({ ...model, rooms: [] }) === stable(emptyDocument("").model) ? { ...modeller, rooms: [] } : modeller;
}
